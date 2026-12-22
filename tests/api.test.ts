import { beforeEach, describe, expect, test } from 'vitest'
import { somar } from '../src/core/datas.ts'
import { createApp } from '../src/server/app.ts'
import { abrirNode } from '../src/server/db-node.ts'
import type { Db } from '../src/server/db.ts'
import { criarTabelas, semear } from '../src/server/schema.ts'

const HOJE = '2026-06-15'
let agora: Date
let db: Db
let app: ReturnType<typeof createApp>
const irPara = (dia: string) => { agora = new Date(`${dia}T15:00:00Z`) }
beforeEach(() => {
  irPara(HOJE)
  db = abrirNode()
  criarTabelas(db)
  semear(db, agora)
  app = createApp(db, () => agora)
})
async function pedir(metodo: string, url: string, corpo?: unknown): Promise<{ status: number; j: any }> {
  const r = await app.request(url, { method: metodo, ...(corpo === undefined ? {} : { body: JSON.stringify(corpo), headers: { 'content-type': 'application/json' } }) })
  return { status: r.status, j: r.status === 204 ? null : await r.json() }
}
const id = (sku: string) => db.get<{ id: number }>('SELECT id FROM produto WHERE sku = ?', sku)!.id
const promoId = (nome: string) => db.get<{ id: number }>('SELECT id FROM promocao WHERE nome = ?', nome)!.id
const corpo = (v: object = {}) => ({ nome: 'Teste', canalId: 3, tipo: 'percentual', descontoBp: 1000, inicio: somar(HOJE, 1), fim: somar(HOJE, 5), acumula: false, reserva: null, ...v })
async function criar(v: object, itens: object[]) {
  const { j } = await pedir('POST', '/api/promocoes', corpo(v))
  const r = await pedir('POST', `/api/promocoes/${j.id}/itens`, { itens })
  return { id: j.id as number, ...r }
}

describe('semente', () => {
  test('o único furo no que está publicado vem do custo que subiu', async () => {
    const { j } = await pedir('GET', '/api/linha')
    const furos = j.conflitos.filter((c: any) => c.tipo === 'piso' && c.promocoes.every((p: number) => j.nomes[p].situacao !== 'rascunho'))
    expect(furos).toHaveLength(1)
    expect(furos[0].itens.map((i: any) => i.produtoId)).toEqual([id('GR-SAZ-1K')])
    expect(new Set(j.conflitos.map((c: any) => c.tipo)).size).toBe(3)
  })
  test('é determinística e não se repete', () => {
    const outro = abrirNode()
    criarTabelas(outro)
    semear(outro, agora)
    semear(outro, agora)
    const soma = (d: Db) => d.get('SELECT count(*) AS n, sum(receita) AS r FROM venda')
    expect(soma(outro)).toEqual(soma(db))
  })
})

describe('promoções', () => {
  test('cria, inclui em lote, publica e aparece na agenda', async () => {
    const p = await criar({}, [{ produtoId: id('MO-MAN-01') }, { produtoId: id('PR-CHA-01'), cota: 10 }])
    expect(p.j).toEqual({ aceitos: 2, recusados: [] })
    expect((await pedir('POST', `/api/promocoes/${p.id}/publicar`)).status).toBe(200)
    const { j } = await pedir('GET', '/api/linha')
    expect(j.promocoes.find((x: any) => x.id === p.id)).toMatchObject({ situacao: 'agendada', itens: 2 })
  })
  test('o lote aceita quem passa e devolve os recusados com o mínimo', async () => {
    const p = await criar({ tipo: 'fixo' }, [{ produtoId: id('MO-MAN-01'), preco: 25_000 }, { produtoId: id('MO-ELE-01'), preco: 20_000 }, { produtoId: id('AC-ESC-01'), preco: 999_999 }])
    expect(p.j.aceitos).toBe(1)
    expect(p.j.recusados.map((r: any) => r.motivo)).toEqual(['Abaixo do piso', 'Não é menor que o preço atual'])
    expect(p.j.recusados[0].minimo).toBeGreaterThan(24_800)
  })
  test('não publica a que fura o piso somada a outra, e nada muda', async () => {
    const r = await pedir('POST', `/api/promocoes/${promoId('Queima de safra')}/publicar`)
    expect(r.status).toBe(409)
    expect(r.j.erro).toMatch(/“Queima de safra”.*abaixo do piso/)
    expect((await pedir('GET', `/api/promocoes/${promoId('Queima de safra')}`)).j.situacao).toBe('rascunho')
  })
  test('sem acumular, a mesma promoção pode ser publicada', async () => {
    const q = promoId('Queima de safra')
    expect((await pedir('PUT', `/api/promocoes/${q}/acumulo`, { acumula: false })).status).toBe(200)
    expect((await pedir('POST', `/api/promocoes/${q}/publicar`)).status).toBe(200)
  })
  test('sem itens não publica', async () => {
    const { j } = await pedir('POST', '/api/promocoes', corpo())
    expect((await pedir('POST', `/api/promocoes/${j.id}/publicar`)).status).toBe(409)
  })
  test('rascunho com início vencido não publica', async () => {
    const p = await criar({}, [{ produtoId: id('MO-MAN-01') }])
    irPara(somar(HOJE, 2))
    expect((await pedir('POST', `/api/promocoes/${p.id}/publicar`)).j.erro).toMatch(/já passou/)
  })
  test('editar uma agendada para furar o piso desfaz tudo', async () => {
    const v = promoId('Café da manhã')
    const { j } = await pedir('GET', `/api/promocoes/${v}`)
    const r = await pedir('PUT', `/api/promocoes/${v}`, { nome: j.nome, canalId: j.canalId, tipo: j.tipo, inicio: j.inicio, fim: j.fim, acumula: false, reserva: null, descontoBp: 6000 })
    expect(r.status).toBe(409)
    expect((await pedir('GET', `/api/promocoes/${v}`)).j.descontoBp).toBe(1200)
  })
  test('no ar, condições e preço travam; o fim muda', async () => {
    const r = promoId('Relâmpago de moedores')
    expect((await pedir('PUT', `/api/promocoes/${r}`, corpo({ tipo: 'fixo', canalId: 2 }))).status).toBe(409)
    expect((await pedir('PUT', `/api/promocoes/${r}/acumulo`, { acumula: true })).status).toBe(409)
    expect((await pedir('POST', `/api/promocoes/${r}/itens`, { itens: [{ produtoId: id('MO-MAN-01'), preco: 22_000 }] })).j.recusados[0].motivo).toMatch(/não muda/)
    expect((await pedir('PUT', `/api/promocoes/${r}/fim`, { fim: somar(HOJE, 9) })).status).toBe(200)
    expect((await pedir('PUT', `/api/promocoes/${r}/fim`, { fim: somar(HOJE, -1) })).status).toBe(422)
  })
  test('mudar o fim não pode criar combinação abaixo do piso', async () => {
    const q = promoId('Queima de safra')
    // Depois do leve e pague ela passa; prorrogar o leve e pague volta a juntar as duas.
    const { j } = await pedir('GET', `/api/promocoes/${q}`)
    const v = { nome: j.nome, canalId: 1, tipo: 'percentual', descontoBp: 2000, acumula: true, reserva: null, inicio: somar(HOJE, 11), fim: somar(HOJE, 21) }
    expect((await pedir('PUT', `/api/promocoes/${q}`, v)).status).toBe(200)
    expect((await pedir('POST', `/api/promocoes/${q}/publicar`)).status).toBe(200)
    const d = promoId('Despensa cheia')
    expect((await pedir('PUT', `/api/promocoes/${d}/fim`, { fim: somar(HOJE, 12) })).status).toBe(409)
    expect((await pedir('GET', `/api/promocoes/${d}`)).j.fim).toBe(somar(HOJE, 10))
  })
  test('tirar o item resolve o conflito e ele não volta', async () => {
    const d = promoId('Despensa cheia')
    const item = id('GR-SAZ-1K')
    expect((await pedir('POST', `/api/promocoes/${d}/itens/tirar`, { produtos: [item] })).status).toBe(200)
    const { j } = await pedir('GET', '/api/linha')
    expect(j.conflitos.some((c: any) => c.tipo === 'piso' && c.promocoes.join() === [d, promoId('Boas-vindas')].join())).toBe(false)
    expect((await pedir('POST', `/api/promocoes/${d}/itens`, { itens: [{ produtoId: item }] })).j.recusados[0].motivo).toBe('Já saiu desta promoção')
  })
  test('código de cupom não se repete no mesmo período', async () => {
    const p = await criar({ canalId: 1, tipo: 'cupom', codigo: 'cafe10', descontoBp: 500, minimo: 0 }, [{ produtoId: id('MO-MAN-01') }])
    expect((await pedir('POST', `/api/promocoes/${p.id}/publicar`)).j.erro).toMatch(/CAFE10/)
  })
  test('encerra, não reabre, e a cópia nasce rascunho com a mesma duração', async () => {
    const c = promoId('Casa do barista')
    expect((await pedir('POST', `/api/promocoes/${c}/encerrar`)).status).toBe(200)
    expect((await pedir('POST', `/api/promocoes/${c}/encerrar`)).status).toBe(409)
    const { j } = await pedir('POST', `/api/promocoes/${c}/duplicar`)
    expect((await pedir('GET', `/api/promocoes/${j.id}`)).j).toMatchObject({ situacao: 'rascunho', inicio: somar(HOJE, 1), fim: somar(HOJE, 18), itens: 5 })
  })
  test('só rascunho é excluído', async () => {
    expect((await pedir('DELETE', `/api/promocoes/${promoId('Verão gelado')}`)).status).toBe(409)
    const v = promoId('Verão gelado')
    await pedir('POST', `/api/promocoes/${v}/despublicar`)
    expect((await pedir('DELETE', `/api/promocoes/${v}`)).status).toBe(204)
    expect((await pedir('GET', `/api/promocoes/${v}`)).status).toBe(404)
  })
  test('valida a entrada', async () => {
    for (const v of [{ nome: ' ' }, { descontoBp: 0 }, { inicio: '2026-02-30' }, { fim: HOJE }, { tipo: 'leve_pague', leve: 2, pague: 2 }, { tipo: 'cupom', codigo: 'a b', minimo: 0 }]) {
      expect((await pedir('POST', '/api/promocoes', corpo(v))).status, JSON.stringify(v)).toBe(400)
    }
    expect((await pedir('POST', '/api/promocoes', corpo({ canalId: 99 }))).status).toBe(404)
    expect((await pedir('GET', '/api/promocoes/abc')).status).toBe(400)
    expect((await app.request('/api/promocoes', { method: 'POST', body: '{' })).status).toBe(400)
  })
  test('o “de” ignora o preço inflado poucos dias antes', async () => {
    const { j } = await pedir('GET', `/api/promocoes/${promoId('Casa do barista')}`)
    const i = j.catalogo.find((x: any) => x.sku === 'PR-ITA-06')
    expect(i.de.preco).toBeLessThan(i.base)
    expect(i.descontoReal).toBeLessThan(1000)
  })
})

test('promoção de um canal não entra no “de” de outro', async () => {
  // A chaleira esteve 22% mais barata na Vitrine; no Mercadão nunca baixou.
  const { j } = await pedir('GET', `/api/promocoes/${promoId('Casa do barista')}`)
  const i = j.catalogo.find((x: any) => x.sku === 'PR-CHA-01')
  expect(i.de.preco).toBe(i.base)
})

describe('venda e estoque', () => {
  test('o limite por item encerra a participação e, com o último, a promoção', async () => {
    const p = await criar({ inicio: HOJE }, [{ produtoId: id('MO-MAN-01'), cota: 3 }])
    await pedir('POST', `/api/promocoes/${p.id}/publicar`)
    const compra = { canalId: 3, produtoId: id('MO-MAN-01'), qtd: 2 }
    expect((await pedir('POST', '/api/vendas', compra)).j.saiuDe).toEqual([])
    expect((await pedir('POST', '/api/vendas', compra)).j.erro).toMatch(/só tem mais 1/)
    expect((await pedir('POST', '/api/vendas', { ...compra, qtd: 1 })).j.saiuDe).toEqual(['Teste'])
    expect((await pedir('GET', `/api/promocoes/${p.id}`)).j).toMatchObject({ situacao: 'encerrada', motivoFim: 'estoque' })
    expect((await pedir('POST', '/api/cotacao', compra)).j.vence.ofertas).toEqual([])
  })
  test('estoque é um só: vender num canal tira a promoção de outro', async () => {
    const m = id('MO-ELE-02')
    const r = await pedir('POST', '/api/vendas', { canalId: 1, produtoId: m, qtd: 7 })
    expect(r.j.saiuDe).toContain('Relâmpago de moedores')
    expect((await pedir('GET', `/api/promocoes/${promoId('Relâmpago de moedores')}`)).j.situacao).toBe('ativa')
  })
  test('venda recusada não mexe em nada', async () => {
    const antes = db.get('SELECT count(*) AS n FROM venda')
    expect((await pedir('POST', '/api/vendas', { canalId: 1, produtoId: id('MO-ELE-02'), qtd: 500 })).status).toBe(409)
    expect(db.get('SELECT count(*) AS n FROM venda')).toEqual(antes)
    expect(db.get('SELECT estoque FROM produto WHERE sku = ?', 'MO-ELE-02')).toEqual({ estoque: 12 })
  })
  test('cotação soma leve e pague com cupom e explica o cupom que não entrou', async () => {
    const c = { canalId: 1, produtoId: id('GR-SAZ-250'), qtd: 4 }
    const com = (await pedir('POST', '/api/cotacao', { ...c, cupom: 'cafe10' })).j
    expect(com.vence).toMatchObject({ pagas: 3, total: Math.round(com.base * 3 * 0.9) })
    expect((await pedir('POST', '/api/cotacao', { ...c, qtd: 1, cupom: 'CAFE10' })).j.avisoCupom).toMatch(/mínimo/)
    expect((await pedir('POST', '/api/cotacao', { ...c, cupom: 'NADA' })).j.avisoCupom).toMatch(/não vale/)
  })
  test('zerar o estoque no cadastro também tira das promoções', async () => {
    await pedir('PUT', `/api/produtos/${id('GR-ESP-500')}`, { custo: 3120, estoque: 0 })
    const { j } = await pedir('GET', `/api/promocoes/${promoId('Despensa cheia')}`)
    expect(j.catalogo.find((i: any) => i.sku === 'GR-ESP-500').participa).toMatchObject({ saiuEm: HOJE, motivoSaida: 'estoque' })
  })
})

describe('convites', () => {
  const convite = () => db.get<{ id: number }>("SELECT id FROM convite WHERE nome = 'Festival da xícara cheia'")!.id
  test('aceita, recusa e envia: os aceitos viram promoção', async () => {
    const c = convite()
    const { j } = await pedir('GET', `/api/convites/${c}`)
    const bons = j.itens.filter((i: any) => !i.avaliacao.recusa)
    const ruins = j.itens.filter((i: any) => i.avaliacao.recusa)
    expect(bons.length).toBeGreaterThan(0)
    expect(ruins.length).toBeGreaterThan(0)
    await pedir('PUT', `/api/convites/${c}/itens`, { itens: bons.map((i: any) => ({ produtoId: i.produtoId, decisao: 'aceito', preco: i.teto })) })
    expect((await pedir('POST', `/api/convites/${c}/enviar`)).j.erro).toMatch(/Falta/)
    await pedir('PUT', `/api/convites/${c}/itens`, { itens: ruins.map((i: any) => ({ produtoId: i.produtoId, decisao: 'recusado' })) })
    const r = await pedir('POST', `/api/convites/${c}/enviar`)
    expect((await pedir('GET', `/api/promocoes/${r.j.promocaoId}`)).j).toMatchObject({ tipo: 'fixo', bonusBp: 300, situacao: 'agendada', itens: bons.length, conviteId: c })
    expect((await pedir('POST', `/api/convites/${c}/enviar`)).status).toBe(409)
    expect((await pedir('POST', `/api/promocoes/${r.j.promocaoId}/despublicar`)).status).toBe(409)
  })
  test('não aceita abaixo do piso nem acima do teto, e o lote volta inteiro', async () => {
    const c = convite()
    const { j } = await pedir('GET', `/api/convites/${c}`)
    const ruim = j.itens.find((i: any) => i.avaliacao.recusa === 'Abaixo do piso')
    const bom = j.itens.find((i: any) => !i.avaliacao.recusa)
    const r = await pedir('PUT', `/api/convites/${c}/itens`, { itens: [{ produtoId: bom.produtoId, decisao: 'aceito', preco: bom.teto }, { produtoId: ruim.produtoId, decisao: 'aceito', preco: ruim.teto }] })
    expect(r.status).toBe(422)
    expect((await pedir('PUT', `/api/convites/${c}/itens`, { itens: [{ produtoId: bom.produtoId, decisao: 'aceito', preco: bom.teto + 1 }] })).j.erro).toMatch(/teto/)
    expect((await pedir('GET', `/api/convites/${c}`)).j.itens.every((i: any) => i.decisao === 'pendente')).toBe(true)
  })
  test('depois do prazo não responde', async () => {
    irPara(somar(HOJE, 3))
    expect((await pedir('POST', `/api/convites/${convite()}/enviar`)).j.erro).toMatch(/prazo/)
  })
  test('recusar tudo encerra sem criar promoção', async () => {
    const c = convite()
    const { j } = await pedir('GET', `/api/convites/${c}`)
    await pedir('PUT', `/api/convites/${c}/itens`, { itens: j.itens.map((i: any) => ({ produtoId: i.produtoId, decisao: 'recusado' })) })
    expect((await pedir('POST', `/api/convites/${c}/enviar`)).j).toEqual({ promocaoId: null })
  })
})

describe('preços e canais', () => {
  test('mudar o preço cria degrau hoje e mantém o passado', async () => {
    const url = `/api/precos/4/${id('MO-ELE-01')}`
    const antes = (await pedir('GET', url)).j
    await pedir('PUT', url, { preco: antes.base + 1000 })
    const j = (await pedir('GET', url)).j
    expect(j.base).toBe(antes.base + 1000)
    expect(j.serie.at(-2).base).toBe(antes.base)
    expect(j.de.preco).toBe(antes.de.preco)
    await pedir('PUT', url, { preco: antes.base })
    expect((await pedir('GET', url)).j.mudancas).toHaveLength(2)
  })
  test('subir o piso do canal faz aparecer novos furos', async () => {
    const antes = (await pedir('GET', '/api/avisos')).j.furos
    const r = await pedir('PUT', '/api/canais/3', { comissaoBp: 1800, impostoBp: 600, tarifa: 0, pisoBp: 3500 })
    expect(r.j.furos).toBeGreaterThan(antes)
    expect((await pedir('PUT', '/api/canais/3', { comissaoBp: 5000, impostoBp: 2000, tarifa: 0, pisoBp: 3000 })).status).toBe(400)
  })
  test('o resultado só aparece depois do primeiro dia', async () => {
    const lista = (await pedir('GET', '/api/promocoes')).j
    const da = (nome: string) => lista.find((p: any) => p.nome === nome).resultado
    expect(da('Semana do grão').real.qtd).toBeGreaterThan(da('Semana do grão').esperado.qtd)
    expect(da('Verão gelado')).toBeNull()
  })
})
