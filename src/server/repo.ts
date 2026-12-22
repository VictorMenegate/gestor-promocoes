import { esgotou, situacao } from '../core/agenda.ts'
import { acharConflitos, conflitosComRascunhos, type Conflito, type Contexto } from '../core/conflitos.ts'
import { baseNoDia } from '../core/historico.ts'
import type { Canal, Dia, Participante, PrecoBase, Produto, Promocao } from '../core/tipos.ts'
import type { Db } from './db.ts'
import { ErroDeRegra } from './erros.ts'

const CANAL = 'SELECT id, nome, comissao_bp AS comissaoBp, imposto_bp AS impostoBp, tarifa, piso_bp AS pisoBp FROM canal'
export const lerCanais = (db: Db) => db.all<Canal>(`${CANAL} ORDER BY id`)
export function lerCanal(db: Db, id: number): Canal {
  const c = db.get<Canal>(`${CANAL} WHERE id = ?`, id)
  if (!c) throw new ErroDeRegra('Canal não encontrado', 404)
  return c
}
export const lerProdutos = (db: Db) => db.all<Produto>('SELECT id, sku, nome, categoria, custo, estoque FROM produto ORDER BY categoria, nome')
export function lerProduto(db: Db, id: number): Produto {
  const p = db.get<Produto>('SELECT id, sku, nome, categoria, custo, estoque FROM produto WHERE id = ?', id)
  if (!p) throw new ErroDeRegra('Produto não encontrado', 404)
  return p
}

type LinhaPromo = Omit<Promocao, 'acumula' | 'itens'> & { acumula: number }
const PROMO = `SELECT id, nome, canal_id AS canalId, tipo, desconto_bp AS descontoBp, leve, pague, codigo, minimo, acumula,
  bonus_bp AS bonusBp, inicio, fim, estado, encerrada_em AS encerradaEm, motivo_fim AS motivoFim, reserva, convite_id AS conviteId FROM promocao`

export function lerPromocoes(db: Db, canalId?: number): Promocao[] {
  const linhas = canalId === undefined ? db.all<LinhaPromo>(`${PROMO} ORDER BY id`) : db.all<LinhaPromo>(`${PROMO} WHERE canal_id = ? ORDER BY id`, canalId)
  const itens = new Map<number, Participante[]>()
  for (const { promocaoId, ...i } of db.all<Participante & { promocaoId: number }>(`SELECT promocao_id AS promocaoId, produto_id AS produtoId, preco, cota, vendidas,
    entrou_em AS entrouEm, saiu_em AS saiuEm, motivo_saida AS motivoSaida FROM participante ORDER BY promocao_id, produto_id`)) {
    itens.set(promocaoId, [...(itens.get(promocaoId) ?? []), i])
  }
  return linhas.map((l) => ({ ...l, acumula: l.acumula === 1, itens: itens.get(l.id) ?? [] }))
}
export function lerPromocao(db: Db, id: number): Promocao {
  const p = lerPromocoes(db).find((x) => x.id === id)
  if (!p) throw new ErroDeRegra('Promoção não encontrada', 404)
  return p
}

/** Histórico de preço base de um canal, por produto. */
export function lerHistorico(db: Db, canalId: number): Map<number, PrecoBase[]> {
  const m = new Map<number, PrecoBase[]>()
  for (const h of db.all<PrecoBase & { produtoId: number }>('SELECT produto_id AS produtoId, desde, preco FROM preco_base WHERE canal_id = ? ORDER BY desde', canalId)) {
    const l = m.get(h.produtoId) ?? []
    l.push({ desde: h.desde, preco: h.preco })
    m.set(h.produtoId, l)
  }
  return m
}

function contexto(db: Db, canal: Canal, hoje: Dia): Contexto {
  const custos = new Map(lerProdutos(db).map((p) => [p.id, p.custo]))
  const hist = lerHistorico(db, canal.id)
  return { canal, custo: (id) => custos.get(id)!, base: (id) => baseNoDia(hist.get(id) ?? [], hoje) }
}
export const lerConflitos = (db: Db, hoje: Dia): Conflito[] => {
  const promos = lerPromocoes(db)
  return lerCanais(db).flatMap((c) => conflitosComRascunhos(promos, contexto(db, c, hoje), hoje))
}
/** Combinações abaixo do piso no canal, contando só o que está publicado. */
const furos = (db: Db, canalId: number, hoje: Dia) => new Map(
  acharConflitos(lerPromocoes(db, canalId).filter((p) => p.estado === 'publicada'), contexto(db, lerCanal(db, canalId), hoje), hoje)
    .filter((c) => c.tipo === 'piso').flatMap((c) => c.itens.map((i) => [`${c.chave}:${i.produtoId}`, { promocoes: c.promocoes, ...i }] as const)),
)

/** Faz a mudança e desfaz tudo se ela criar uma combinação abaixo do piso que não existia. */
export function semFurarPiso<T>(db: Db, canalId: number, hoje: Dia, mudar: () => T): T {
  return db.tx(() => {
    const antes = furos(db, canalId, hoje)
    const r = mudar()
    const novos = [...furos(db, canalId, hoje)].filter(([k, f]) => { const a = antes.get(k); return !a || f.margemBp < a.margemBp }).map(([, f]) => f)
    if (novos.length) {
      const pior = novos.sort((a, b) => a.margemBp - b.margemBp)[0]!
      const nomes = lerPromocoes(db, canalId).filter((p) => pior.promocoes.includes(p.id)).map((p) => `“${p.nome}”`).join(' com ')
      const itens = new Set(novos.map((n) => n.produtoId)).size
      const mais = itens > 1 ? ` e mais ${itens - 1}` : ''
      throw new ErroDeRegra(`${nomes}: ${lerProduto(db, pior.produtoId).nome}${mais} abaixo do piso (${(pior.margemBp / 100).toFixed(1).replace('.', ',')}%)`, 409)
    }
    return r
  })
}

/** Tira das promoções no ar o que esgotou, e encerra a promoção que ficou sem itens. */
export function encerrarPorEstoque(db: Db, hoje: Dia) {
  const ativas = lerPromocoes(db).filter((p) => situacao(p, hoje) === 'ativa')
  if (!ativas.length) return
  const estoque = new Map(lerProdutos(db).map((p) => [p.id, p.estoque]))
  db.tx(() => {
    for (const p of ativas) {
      const dentro = p.itens.filter((i) => i.saiuEm === null)
      const saem = dentro.filter((i) => esgotou(p, i, estoque.get(i.produtoId)!))
      for (const i of saem) db.run("UPDATE participante SET saiu_em = ?, motivo_saida = 'estoque' WHERE promocao_id = ? AND produto_id = ?", hoje, p.id, i.produtoId)
      if (saem.length && saem.length === dentro.length) db.run("UPDATE promocao SET estado = 'encerrada', encerrada_em = ?, motivo_fim = 'estoque' WHERE id = ?", hoje, p.id)
    }
  })
}
