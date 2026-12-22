import { z } from 'zod'
import { motivoFim, situacao } from '../core/agenda.ts'
import { cupomRepetido, trechos } from '../core/conflitos.ts'
import { piorCaso } from '../core/cotacao.ts'
import { distancia, menorDia, somar } from '../core/datas.ts'
import { baseNoDia, descontoReal, precoDe } from '../core/historico.ts'
import { avaliarItem } from '../core/participacao.ts'
import { medir, type VendaDia } from '../core/resultado.ts'
import { ofertaDe, type Dia, type Participante, type Promocao } from '../core/tipos.ts'
import { Dias, Dinheiro, idDe, type Meio } from './entrada.ts'
import type { Db } from './db.ts'
import { ErroDeRegra } from './erros.ts'
import { lerCanais, lerCanal, lerConflitos, lerHistorico, lerProduto, lerProdutos, lerPromocao, lerPromocoes, semFurarPiso } from './repo.ts'

const comuns = {
  nome: z.string().trim().min(1, 'informe o nome').max(60),
  inicio: Dias, fim: Dias,
  acumula: z.boolean(),
  reserva: z.number().int().min(0).max(1_000_000).nullable(),
}
const Desconto = z.number().int().min(1).max(9000)
const Corpo = z.discriminatedUnion('tipo', [
  z.object({ tipo: z.literal('percentual'), canalId: z.number().int(), ...comuns, descontoBp: Desconto }),
  z.object({ tipo: z.literal('fixo'), canalId: z.number().int(), ...comuns }),
  z.object({ tipo: z.literal('leve_pague'), canalId: z.number().int(), ...comuns, leve: z.number().int().min(2).max(50), pague: z.number().int().min(1).max(49) }),
  z.object({
    tipo: z.literal('cupom'), canalId: z.number().int(), ...comuns, descontoBp: Desconto,
    codigo: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/, 'use de 3 a 20 letras ou números'), minimo: z.number().int().min(0),
  }),
]).superRefine((p, c) => {
  if (p.fim < p.inicio) c.addIssue({ code: 'custom', path: ['fim'], message: 'vem antes do início' })
  if (distancia(p.inicio, p.fim) > 365) c.addIssue({ code: 'custom', path: ['fim'], message: 'mais de um ano de duração' })
  if (p.tipo === 'leve_pague' && p.leve <= p.pague) c.addIssue({ code: 'custom', path: ['pague'], message: 'precisa ser menor que o leve' })
})
const Itens = z.object({
  itens: z.array(z.object({ produtoId: z.number().int(), preco: Dinheiro.nullable().default(null), cota: z.number().int().positive().max(1_000_000).nullable().default(null) })).min(1).max(500),
})

export const resumir = (p: Promocao, hoje: Dia) => {
  const { itens, ...r } = p
  return { ...r, situacao: situacao(p, hoje), motivoFim: motivoFim(p, hoje), fimReal: menorDia(p.fim, p.encerradaEm), itens: itens.length, itensDentro: itens.filter((i) => i.saiuEm === null).length }
}

function resultado(db: Db, p: Promocao, outras: Promocao[], hoje: Dia) {
  if (p.estado === 'rascunho' || hoje <= p.inicio || !p.itens.length) return null
  const vendas = db.all<VendaDia>('SELECT produto_id AS produtoId, dia, qtd, receita, lucro FROM venda WHERE canal_id = ? AND dia BETWEEN ? AND ?', p.canalId, somar(p.inicio, -60), p.fim)
  const hist = lerHistorico(db, p.canalId)
  return medir(p, outras, vendas, hoje, (id) => hist.get(id)?.[0]?.desde ?? null)
}

/** Confere o que um item precisa para estar publicado, com o motivo da recusa. */
export function exigirItens(db: Db, p: Promocao, hoje: Dia) {
  if (!p.itens.length) throw new ErroDeRegra('Coloque ao menos um item', 409)
  const canal = lerCanal(db, p.canalId)
  const hist = lerHistorico(db, p.canalId)
  for (const i of p.itens.filter((x) => x.saiuEm === null)) {
    const prod = lerProduto(db, i.produtoId)
    const a = avaliarItem(ofertaDe(p, i), baseNoDia(hist.get(i.produtoId) ?? [], hoje), prod.custo, canal)
    if (a.recusa) throw new ErroDeRegra(`${prod.nome}: ${a.recusa.toLowerCase()}`, 409)
  }
  const igual = cupomRepetido(p, lerPromocoes(db, p.canalId))
  if (igual) throw new ErroDeRegra(`O código ${p.codigo} já vale em “${igual.nome}” nesses dias`, 409)
}

export function rotasPromocoes({ db, app, hoje }: Meio) {
  const exigir = (p: Promocao, permitidas: string[], acao: string) => {
    const s = situacao(p, hoje())
    if (!permitidas.includes(s)) throw new ErroDeRegra(`Promoção ${s} não pode ser ${acao}`, 409)
  }

  app.get('/api/avisos', (c) => c.json({
    furos: lerConflitos(db, hoje()).filter((x) => x.tipo === 'piso').length,
    convites: db.get<{ n: number }>('SELECT count(*) AS n FROM convite WHERE respondido_em IS NULL AND prazo >= ?', hoje())!.n,
  }))

  app.get('/api/linha', (c) => {
    const q = z.object({ de: Dias.optional(), dias: z.coerce.number().int().min(7).max(120).default(42) }).parse(c.req.query())
    const d = hoje()
    const de = q.de ?? somar(d, -14)
    const ate = somar(de, q.dias - 1)
    const promos = lerPromocoes(db)
    return c.json({
      hoje: d, de, ate, canais: lerCanais(db),
      promocoes: promos.map((p) => resumir(p, d)).filter((p) => p.inicio <= ate && p.fimReal >= de),
      nomes: Object.fromEntries(promos.map((p) => [p.id, { nome: p.nome, situacao: situacao(p, d) }])),
      produtos: Object.fromEntries(lerProdutos(db).map((p) => [p.id, p.nome])),
      conflitos: lerConflitos(db, d),
    })
  })

  app.get('/api/promocoes', (c) => {
    const d = hoje()
    const promos = lerPromocoes(db)
    const canais = new Map(lerCanais(db).map((x) => [x.id, x.nome]))
    return c.json(promos.map((p) => {
      const r = resultado(db, p, promos, d)
      return { ...resumir(p, d), canal: canais.get(p.canalId), resultado: r && r.esperado.qtd > 0 ? { real: r.real, esperado: r.esperado } : null }
    }).reverse())
  })

  app.get('/api/promocoes/:id', (c) => {
    const d = hoje()
    const p = lerPromocao(db, idDe(c.req.param('id')))
    const canal = lerCanal(db, p.canalId)
    const promos = lerPromocoes(db)
    const hist = lerHistorico(db, p.canalId)
    const dentro = new Map(p.itens.map((i) => [i.produtoId, i]))
    const doCanal = promos.filter((o) => o.canalId === p.canalId)
    const noAr = doCanal.filter((o) => o.id !== p.id && o.estado === 'publicada')
    const vazio = (produtoId: number): Participante => ({ produtoId, preco: null, cota: null, vendidas: 0, entrouEm: null, saiuEm: null, motivoSaida: null })
    return c.json({
      ...resumir(p, d), canal, hoje: d,
      nomes: Object.fromEntries(promos.map((o) => [o.id, { nome: o.nome, situacao: situacao(o, d) }])),
      conflitos: lerConflitos(db, d).filter((x) => x.promocoes.includes(p.id)),
      resultado: resultado(db, p, promos, d),
      catalogo: lerProdutos(db).flatMap((prod) => {
        const base = baseNoDia(hist.get(prod.id) ?? [], d)
        if (base === null) return []
        const participa = dentro.get(prod.id) ?? null
        const oferta = ofertaDe(p, participa ?? vazio(prod.id))
        const avaliacao = avaliarItem(oferta, base, prod.custo, canal)
        const de = precoDe(hist.get(prod.id) ?? [], doCanal, prod.id, p.inicio)
        // Junto com o que já está publicado, em qualquer trecho da agenda.
        const juntos = participa && participa.saiuEm === null
          ? trechos([p, ...noAr], prod.id, d).filter((t) => t.ofertas.length > 1 && t.ofertas.some((o) => o.id === p.id)).map((t) => piorCaso(base, prod.custo, canal, t.ofertas))
          : []
        const pior = juntos.sort((a, b) => a.conta.margemBp - b.conta.margemBp)[0]
        const mexeNaEtiqueta = p.tipo === 'percentual' || p.tipo === 'fixo'
        return [{
          ...prod, base, participa, avaliacao, de,
          descontoReal: mexeNaEtiqueta && !avaliacao.recusa ? descontoReal(de?.preco ?? null, avaliacao.unitario) : null,
          junto: pior ? { unitario: Math.round(pior.vence.total / pior.qtd), margemBp: pior.conta.margemBp, respeita: pior.respeita, promocoes: pior.vence.ofertas } : null,
        }]
      }),
    })
  })

  const gravar = (id: number | null, b: z.infer<typeof Corpo>) => {
    const v = [
      b.nome, b.canalId, b.tipo, 'descontoBp' in b ? b.descontoBp : 0, b.tipo === 'leve_pague' ? b.leve : 1, b.tipo === 'leve_pague' ? b.pague : 1,
      b.tipo === 'cupom' ? b.codigo : null, b.tipo === 'cupom' ? b.minimo : 0, b.acumula ? 1 : 0, b.inicio, b.fim, b.reserva,
    ]
    if (id === null) return db.run('INSERT INTO promocao (nome, canal_id, tipo, desconto_bp, leve, pague, codigo, minimo, acumula, inicio, fim, reserva) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', ...v).id
    db.run('UPDATE promocao SET nome=?, canal_id=?, tipo=?, desconto_bp=?, leve=?, pague=?, codigo=?, minimo=?, acumula=?, inicio=?, fim=?, reserva=? WHERE id=?', ...v, id)
    return id
  }

  app.post('/api/promocoes', async (c) => {
    const b = Corpo.parse(await c.req.json())
    lerCanal(db, b.canalId)
    if (b.inicio < hoje()) throw new ErroDeRegra('O início já passou')
    return c.json({ id: gravar(null, b) }, 201)
  })

  app.put('/api/promocoes/:id', async (c) => {
    const id = idDe(c.req.param('id'))
    const b = Corpo.parse(await c.req.json())
    const p = lerPromocao(db, id)
    exigir(p, ['rascunho', 'agendada'], 'editada')
    if (p.conviteId) throw new ErroDeRegra('Campanha do canal: as condições são dele', 409)
    lerCanal(db, b.canalId)
    if (b.inicio < hoje()) throw new ErroDeRegra('O início já passou')
    if (p.itens.length && (b.canalId !== p.canalId || b.tipo !== p.tipo)) throw new ErroDeRegra('Tire os itens antes de trocar o canal ou o tipo', 409)
    if (p.estado === 'rascunho') gravar(id, b)
    else semFurarPiso(db, p.canalId, hoje(), () => { gravar(id, b); exigirItens(db, lerPromocao(db, id), hoje()) })
    return c.json({ id })
  })

  /** No ar, só o fim muda: mexer no resto reescreveria o preço que já foi praticado. */
  app.put('/api/promocoes/:id/fim', async (c) => {
    const { fim } = z.object({ fim: Dias }).parse(await c.req.json())
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['ativa'], 'prorrogada')
    if (p.conviteId) throw new ErroDeRegra('Campanha do canal: as condições são dele', 409)
    if (fim < hoje()) throw new ErroDeRegra('O fim não pode ficar no passado')
    if (distancia(p.inicio, fim) > 365) throw new ErroDeRegra('Mais de um ano de duração')
    semFurarPiso(db, p.canalId, hoje(), () => {
      db.run('UPDATE promocao SET fim = ? WHERE id = ?', fim, p.id)
      const igual = cupomRepetido({ ...p, fim }, lerPromocoes(db, p.canalId))
      if (igual) throw new ErroDeRegra(`O código ${p.codigo} já vale em “${igual.nome}” nesses dias`, 409)
    })
    return c.json({ id: p.id })
  })

  app.put('/api/promocoes/:id/acumulo', async (c) => {
    const { acumula } = z.object({ acumula: z.boolean() }).parse(await c.req.json())
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['rascunho', 'agendada'], 'editada')
    const mudar = () => db.run('UPDATE promocao SET acumula = ? WHERE id = ?', acumula ? 1 : 0, p.id)
    if (p.estado === 'rascunho') mudar()
    else semFurarPiso(db, p.canalId, hoje(), mudar)
    return c.json({ id: p.id })
  })

  /** Entrada em lote: entra quem passa, e cada recusado volta com o motivo e o preço mínimo. */
  app.post('/api/promocoes/:id/itens', async (c) => {
    const { itens } = Itens.parse(await c.req.json())
    if (new Set(itens.map((i) => i.produtoId)).size !== itens.length) throw new ErroDeRegra('Item repetido no lote', 400)
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['rascunho', 'agendada', 'ativa'], 'alterada')
    if (p.conviteId) throw new ErroDeRegra('Campanha do canal: os itens vêm do convite', 409)
    const d = hoje()
    const ativa = situacao(p, d) === 'ativa'
    const canal = lerCanal(db, p.canalId)
    const hist = lerHistorico(db, p.canalId)
    const recusados: { produtoId: number; nome: string; motivo: string; minimo: number | null }[] = []
    const aplicar = () => {
      let aceitos = 0
      for (const i of itens) {
        const prod = lerProduto(db, i.produtoId)
        const ja = p.itens.find((x) => x.produtoId === i.produtoId)
        const preco = p.tipo === 'fixo' ? i.preco : null
        const a = avaliarItem({ ...ofertaDe(p, { produtoId: i.produtoId, preco, cota: null, vendidas: 0, entrouEm: null, saiuEm: null, motivoSaida: null }) }, baseNoDia(hist.get(i.produtoId) ?? [], d), prod.custo, canal)
        const motivo = ja?.saiuEm ? 'Já saiu desta promoção'
          : ativa && ja && ja.preco !== preco ? 'O preço não muda com a promoção no ar'
          : i.cota !== null && ja && i.cota <= ja.vendidas ? 'Limite menor que o já vendido'
          : prod.estoque <= (p.reserva ?? 0) ? 'Sem estoque para a promoção'
          : a.recusa
        if (motivo) { recusados.push({ produtoId: prod.id, nome: prod.nome, motivo, minimo: a.minimo }); continue }
        db.run(`INSERT INTO participante (promocao_id, produto_id, preco, cota, entrou_em) VALUES (?,?,?,?,?)
          ON CONFLICT (promocao_id, produto_id) DO UPDATE SET preco = excluded.preco, cota = excluded.cota`, p.id, prod.id, preco, i.cota, ativa ? d : null)
        aceitos++
      }
      return aceitos
    }
    const aceitos = p.estado === 'publicada' ? semFurarPiso(db, p.canalId, d, aplicar) : db.tx(aplicar)
    return c.json({ aceitos, recusados })
  })

  app.post('/api/promocoes/:id/itens/tirar', async (c) => {
    const { produtos } = z.object({ produtos: z.array(z.number().int()).min(1).max(500) }).parse(await c.req.json())
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['rascunho', 'agendada', 'ativa'], 'alterada')
    const d = hoje()
    const dentro = p.itens.filter((i) => i.saiuEm === null)
    const saem = dentro.filter((i) => produtos.includes(i.produtoId))
    if (!saem.length) throw new ErroDeRegra('Esses itens não estão na promoção', 404)
    if (p.estado === 'publicada' && saem.length === dentro.length) throw new ErroDeRegra(`É o que resta em “${p.nome}”: encerre ou volte para rascunho`, 409)
    // Tirar uma oferta melhor pode expor outra combinação, por isso a troca também é conferida.
    const tirar = () => {
      for (const i of saem) {
        if (situacao(p, d) === 'ativa') db.run("UPDATE participante SET saiu_em = ?, motivo_saida = 'manual' WHERE promocao_id = ? AND produto_id = ?", d, p.id, i.produtoId)
        else db.run('DELETE FROM participante WHERE promocao_id = ? AND produto_id = ?', p.id, i.produtoId)
      }
    }
    if (p.estado === 'publicada') semFurarPiso(db, p.canalId, d, tirar)
    else db.tx(tirar)
    return c.json({ tirados: saem.length })
  })

  app.post('/api/promocoes/:id/publicar', (c) => {
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['rascunho'], 'publicada')
    if (p.inicio < hoje()) throw new ErroDeRegra('O início já passou: mude a data', 409)
    semFurarPiso(db, p.canalId, hoje(), () => {
      exigirItens(db, p, hoje())
      db.run("UPDATE promocao SET estado = 'publicada' WHERE id = ?", p.id)
    })
    return c.json({ id: p.id })
  })

  app.post('/api/promocoes/:id/despublicar', (c) => {
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['agendada'], 'despublicada')
    if (p.conviteId) throw new ErroDeRegra('Campanha do canal: a adesão já foi enviada', 409)
    semFurarPiso(db, p.canalId, hoje(), () => db.run("UPDATE promocao SET estado = 'rascunho' WHERE id = ?", p.id))
    return c.json({ id: p.id })
  })

  app.post('/api/promocoes/:id/encerrar', (c) => {
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['ativa'], 'encerrada')
    db.run("UPDATE promocao SET estado = 'encerrada', encerrada_em = ?, motivo_fim = 'manual' WHERE id = ?", hoje(), p.id)
    return c.json({ id: p.id })
  })

  /** Cópia em rascunho, com a mesma duração, a partir de amanhã. */
  app.post('/api/promocoes/:id/duplicar', (c) => {
    const p = lerPromocao(db, idDe(c.req.param('id')))
    const inicio = somar(hoje(), 1)
    const id = db.tx(() => {
      const novo = db.run(`INSERT INTO promocao (nome, canal_id, tipo, desconto_bp, leve, pague, codigo, minimo, acumula, inicio, fim, reserva)
        SELECT ?, canal_id, tipo, desconto_bp, leve, pague, codigo, minimo, acumula, ?, ?, reserva FROM promocao WHERE id = ?`,
        `${p.nome.slice(0, 50)} (cópia)`, inicio, somar(inicio, distancia(p.inicio, p.fim)), p.id).id
      db.run('INSERT INTO participante (promocao_id, produto_id, preco, cota) SELECT ?, produto_id, preco, cota FROM participante WHERE promocao_id = ?', novo, p.id)
      return novo
    })
    return c.json({ id }, 201)
  })

  app.delete('/api/promocoes/:id', (c) => {
    const p = lerPromocao(db, idDe(c.req.param('id')))
    exigir(p, ['rascunho'], 'excluída')
    db.run('DELETE FROM promocao WHERE id = ?', p.id)
    return c.body(null, 204)
  })
}
