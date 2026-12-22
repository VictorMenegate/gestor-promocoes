import { z } from 'zod'
import { situacao, valeAgora } from '../core/agenda.ts'
import { cotar } from '../core/cotacao.ts'
import { dias, somar } from '../core/datas.ts'
import { baseNoDia, descontoReal, etiquetaNoDia, precoDe } from '../core/historico.ts'
import { conta } from '../core/margem.ts'
import { ofertaDe } from '../core/tipos.ts'
import { Dinheiro, idDe, type Meio } from './entrada.ts'
import { ErroDeRegra } from './erros.ts'
import { encerrarPorEstoque, lerCanais, lerCanal, lerConflitos, lerHistorico, lerProduto, lerProdutos, lerPromocoes } from './repo.ts'

const Compra = z.object({
  canalId: z.number().int(), produtoId: z.number().int(), qtd: z.number().int().min(1).max(999),
  cupom: z.string().trim().toUpperCase().max(20).nullable().default(null),
})

export function rotasCatalogo({ db, app, hoje }: Meio) {
  const furos = () => lerConflitos(db, hoje()).filter((c) => c.tipo === 'piso').length

  app.get('/api/canais', (c) => c.json(lerCanais(db)))
  app.put('/api/canais/:id', async (c) => {
    const bp = z.number().int().min(0).max(9000)
    const b = z.object({ comissaoBp: bp, impostoBp: bp, tarifa: z.number().int().min(0).max(1_000_000), pisoBp: bp })
      .refine((x) => x.comissaoBp + x.impostoBp + x.pisoBp < 10_000, 'Comissão, imposto e piso somam 100% ou mais').parse(await c.req.json())
    const canal = lerCanal(db, idDe(c.req.param('id')))
    db.run('UPDATE canal SET comissao_bp = ?, imposto_bp = ?, tarifa = ?, piso_bp = ? WHERE id = ?', b.comissaoBp, b.impostoBp, b.tarifa, b.pisoBp, canal.id)
    return c.json({ furos: furos() })
  })

  app.put('/api/produtos/:id', async (c) => {
    const b = z.object({ custo: Dinheiro, estoque: z.number().int().min(0).max(1_000_000) }).parse(await c.req.json())
    const p = lerProduto(db, idDe(c.req.param('id')))
    db.tx(() => {
      db.run('UPDATE produto SET custo = ?, estoque = ? WHERE id = ?', b.custo, b.estoque, p.id)
      encerrarPorEstoque(db, hoje())
    })
    return c.json({ furos: furos() })
  })

  app.get('/api/precos/:canal', (c) => {
    const canal = lerCanal(db, idDe(c.req.param('canal')))
    const d = hoje()
    const promos = lerPromocoes(db, canal.id)
    const hist = lerHistorico(db, canal.id)
    return c.json(lerProdutos(db).flatMap((p) => {
      const h = hist.get(p.id) ?? []
      const base = baseNoDia(h, d)
      if (base === null) return []
      const agora = cotar(base, 1, promos.flatMap((o) => { const i = o.itens.find((x) => x.produtoId === p.id); return i && valeAgora(o, i, d) && o.tipo !== 'cupom' ? [ofertaDe(o, i)] : [] }), null)
      const v = agora.vence
      return [{
        ...p, base, etiqueta: v.etiqueta, margemBp: conta(v.total, 1, p.custo, canal, v.bonusBp).margemBp, pisoBp: canal.pisoBp,
        promocao: promos.find((o) => v.ofertas.includes(o.id))?.nome ?? null, de: precoDe(h, promos, p.id, d)?.preco ?? null,
      }]
    }))
  })

  app.get('/api/precos/:canal/:produto', (c) => {
    const canal = lerCanal(db, idDe(c.req.param('canal')))
    const produto = lerProduto(db, idDe(c.req.param('produto')))
    const d = hoje()
    const promos = lerPromocoes(db, canal.id)
    const h = lerHistorico(db, canal.id).get(produto.id) ?? []
    const base = baseNoDia(h, d)
    if (base === null) throw new ErroDeRegra('Produto sem preço neste canal', 404)
    return c.json({
      canal, produto, hoje: d, base, de: precoDe(h, promos, produto.id, d),
      serie: dias(somar(d, -89), d).map((dia) => ({ dia, base: baseNoDia(h, dia), etiqueta: etiquetaNoDia(h, promos, produto.id, dia) })),
      mudancas: [...h].reverse(),
      promocoes: promos.filter((p) => p.estado !== 'rascunho' && p.itens.some((i) => i.produtoId === produto.id)).reverse()
        .map((p) => ({ id: p.id, nome: p.nome, inicio: p.inicio, fim: p.encerradaEm ?? p.fim, situacao: situacao(p, d) })),
    })
  })

  app.put('/api/precos/:canal/:produto', async (c) => {
    const { preco } = z.object({ preco: Dinheiro }).parse(await c.req.json())
    const canal = lerCanal(db, idDe(c.req.param('canal')))
    const produto = lerProduto(db, idDe(c.req.param('produto')))
    db.run('INSERT INTO preco_base (canal_id, produto_id, desde, preco) VALUES (?,?,?,?) ON CONFLICT DO UPDATE SET preco = excluded.preco', canal.id, produto.id, hoje(), preco)
    return c.json({ furos: furos() })
  })

  const calcular = (b: z.infer<typeof Compra>) => {
    const d = hoje()
    const canal = lerCanal(db, b.canalId)
    const produto = lerProduto(db, b.produtoId)
    const h = lerHistorico(db, canal.id).get(produto.id) ?? []
    const base = baseNoDia(h, d)
    if (base === null) throw new ErroDeRegra('Produto sem preço neste canal', 404)
    const promos = lerPromocoes(db, canal.id)
    const cupom = b.cupom || null
    const valendo = promos.flatMap((p) => { const i = p.itens.find((x) => x.produtoId === produto.id); return i && valeAgora(p, i, d) ? [{ p, i }] : [] })
    const { vence, opcoes } = cotar(base, b.qtd, valendo.map(({ p, i }) => ofertaDe(p, i)), cupom)
    const doCupom = valendo.find(({ p }) => p.tipo === 'cupom' && p.codigo === cupom)
    const avisoCupom = !cupom || vence.ofertas.includes(doCupom?.p.id ?? -1) ? null
      : !doCupom ? 'Cupom não vale para este item hoje'
      : opcoes.some((o) => o.ofertas.includes(doCupom.p.id)) ? 'Há oferta melhor sem o cupom' : 'Compra abaixo do mínimo do cupom'
    const daEtiqueta = valendo.find(({ p }) => vence.ofertas.includes(p.id) && (p.tipo === 'percentual' || p.tipo === 'fixo'))
    const de = daEtiqueta ? precoDe(h, promos, produto.id, daEtiqueta.p.inicio)?.preco ?? null : null
    const nome = (id: number) => promos.find((p) => p.id === id)!.nome
    return {
      canal, produto, base, qtd: b.qtd, cupom, avisoCupom, valendo,
      vence, de: descontoReal(de, vence.etiqueta) === null ? null : de, descontoReal: descontoReal(de, vence.etiqueta),
      opcoes: opcoes.map((o) => ({ ...o, nomes: o.ofertas.map(nome), conta: conta(o.total, b.qtd, produto.custo, canal, o.bonusBp) })),
    }
  }

  app.post('/api/cotacao', async (c) => {
    const { valendo, ...r } = calcular(Compra.parse(await c.req.json()))
    return c.json({ ...r, cupons: valendo.flatMap(({ p }) => (p.codigo ? [p.codigo] : [])) })
  })

  app.post('/api/vendas', async (c) => {
    const b = Compra.parse(await c.req.json())
    const d = hoje()
    const r = db.tx(() => {
      const q = calcular(b)
      if (q.produto.estoque < b.qtd) throw new ErroDeRegra(`Restam ${q.produto.estoque} em estoque`, 409)
      for (const { p, i } of q.valendo) {
        if (!q.vence.ofertas.includes(p.id)) continue
        if (i.cota !== null && i.vendidas + b.qtd > i.cota) throw new ErroDeRegra(`“${p.nome}” só tem mais ${i.cota - i.vendidas} unidades`, 409)
        db.run('UPDATE participante SET vendidas = vendidas + ? WHERE promocao_id = ? AND produto_id = ?', b.qtd, p.id, q.produto.id)
      }
      const lucro = conta(q.vence.total, b.qtd, q.produto.custo, q.canal, q.vence.bonusBp).lucro
      db.run('UPDATE produto SET estoque = estoque - ? WHERE id = ?', b.qtd, q.produto.id)
      const { id } = db.run('INSERT INTO venda (canal_id, produto_id, dia, qtd, receita, lucro) VALUES (?,?,?,?,?,?)', q.canal.id, q.produto.id, d, b.qtd, q.vence.total, lucro)
      const antes = lerPromocoes(db).flatMap((p) => p.itens.filter((i) => i.saiuEm === null && i.produtoId === q.produto.id).map(() => p))
      encerrarPorEstoque(db, d)
      const depois = new Map(lerPromocoes(db).map((p) => [p.id, p]))
      const saiuDe = antes.filter((p) => depois.get(p.id)!.itens.find((i) => i.produtoId === q.produto.id)!.saiuEm !== null).map((p) => p.nome)
      return { id, total: q.vence.total, saiuDe }
    })
    return c.json(r, 201)
  })
}
