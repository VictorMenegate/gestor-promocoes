export type Tipo = 'percentual' | 'fixo' | 'leve_pague' | 'cupom'
export type Estado = 'rascunho' | 'publicada' | 'encerrada'
export type Situacao = 'rascunho' | 'agendada' | 'ativa' | 'encerrada'
export type Motivo = 'data' | 'estoque' | 'manual'
/** Dia civil, AAAA-MM-DD. Compara como texto. */
export type Dia = string

/** O que o canal cobra. Percentuais em pontos-base (1% = 100). */
export interface Taxas { comissaoBp: number; impostoBp: number; tarifa: number; pisoBp: number }
export interface Canal extends Taxas { id: number; nome: string }
export interface Produto { id: number; sku: string; nome: string; categoria: string; custo: number; estoque: number }

/** O que define o desconto, sem agenda nem itens. */
export interface Oferta {
  id: number
  tipo: Tipo
  descontoBp: number
  /** Só no preço fixo, que é por item. */
  preco: number | null
  leve: number
  pague: number
  codigo: string | null
  minimo: number
  acumula: boolean
  /** Pontos de comissão que o canal abate em campanha dele. */
  bonusBp: number
}
export interface Participante {
  produtoId: number
  preco: number | null
  cota: number | null
  vendidas: number
  /** Nulo quando o item entrou antes do início. */
  entrouEm: Dia | null
  saiuEm: Dia | null
  motivoSaida: 'estoque' | 'manual' | null
}
export interface Promocao extends Omit<Oferta, 'preco'> {
  nome: string
  canalId: number
  inicio: Dia
  fim: Dia
  estado: Estado
  encerradaEm: Dia | null
  motivoFim: Motivo | null
  /** O item sai quando o estoque chega a este número. */
  reserva: number | null
  conviteId: number | null
  itens: Participante[]
}
export interface PrecoBase { desde: Dia; preco: number }

export const ofertaDe = (p: Promocao, i: Participante): Oferta => ({
  id: p.id, tipo: p.tipo, descontoBp: p.descontoBp, preco: i.preco, leve: p.leve, pague: p.pague,
  codigo: p.codigo, minimo: p.minimo, acumula: p.acumula, bonusBp: p.bonusBp,
})
