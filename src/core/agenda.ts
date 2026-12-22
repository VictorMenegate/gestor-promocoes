import { maiorDia, menorDia } from './datas.ts'
import type { Dia, Motivo, Participante, Promocao, Situacao } from './tipos.ts'

export function situacao(p: Pick<Promocao, 'estado' | 'inicio' | 'fim'>, hoje: Dia): Situacao {
  if (p.estado === 'rascunho') return 'rascunho'
  if (p.estado === 'encerrada' || hoje > p.fim) return 'encerrada'
  return hoje < p.inicio ? 'agendada' : 'ativa'
}
export const motivoFim = (p: Promocao, hoje: Dia): Motivo | null => p.motivoFim ?? (situacao(p, hoje) === 'encerrada' ? 'data' : null)

/** Dias em que o item esteve na promoção. O dia da saída conta: o preço foi praticado nele. */
export function periodo(p: Promocao, i: Participante): { de: Dia; ate: Dia } | null {
  const de = maiorDia(p.inicio, i.entrouEm)
  const ate = menorDia(p.fim, p.encerradaEm, i.saiuEm)
  return de > ate ? null : { de, ate }
}
/** Vale para uma venda feita agora: quem saiu hoje já não vale. */
export const valeAgora = (p: Promocao, i: Participante, hoje: Dia) => situacao(p, hoje) === 'ativa' && i.saiuEm === null

export function esgotou(p: Pick<Promocao, 'reserva'>, i: Pick<Participante, 'cota' | 'vendidas'>, estoque: number) {
  return estoque <= (p.reserva ?? 0) || (i.cota !== null && i.vendidas >= i.cota)
}
