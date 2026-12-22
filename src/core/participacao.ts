import { cotar } from './cotacao.ts'
import { conta, precoMinimo, respeitaPiso } from './margem.ts'
import type { Oferta, Taxas } from './tipos.ts'

export interface Avaliacao { unitario: number; lucro: number; margemBp: number; minimo: number | null; recusa: string | null }

/** A oferta sozinha num item. Quem recusa aqui não entra na promoção. */
export function avaliarItem(oferta: Oferta, base: number | null, custoUn: number, t: Taxas): Avaliacao {
  const minimo = precoMinimo(custoUn, t, oferta.bonusBp)
  const recusar = (recusa: string): Avaliacao => ({ unitario: base ?? 0, lucro: 0, margemBp: 0, minimo, recusa })
  if (base === null) return recusar('Sem preço neste canal')
  if (oferta.tipo === 'fixo') {
    if (oferta.preco === null) return recusar('Falta o preço')
    if (oferta.preco >= base) return { ...calcular(), recusa: 'Não é menor que o preço atual' }
  }
  function calcular() {
    const qtd = oferta.tipo === 'leve_pague' ? oferta.leve : 1
    const { vence } = cotar(base!, qtd, [oferta], oferta.codigo, true)
    const total = oferta.tipo === 'fixo' ? oferta.preco! : vence.total
    const c = conta(total, qtd, custoUn, t, oferta.bonusBp)
    return { unitario: Math.round(total / qtd), lucro: Math.round(c.lucro / qtd), margemBp: c.margemBp, minimo, recusa: respeitaPiso(total, qtd, custoUn, t, oferta.bonusBp) ? null : 'Abaixo do piso' }
  }
  return calcular()
}

export interface ItemConvite { produtoId: number; teto: number }
/** Preço para aceitar um convite: o teto do canal, se couber no piso e for mesmo um desconto. */
export function avaliarConvite(item: ItemConvite, preco: number, bonusBp: number, base: number | null, custoUn: number, t: Taxas): Avaliacao {
  const a = avaliarItem({ id: 0, tipo: 'fixo', descontoBp: 0, preco, leve: 1, pague: 1, codigo: null, minimo: 0, acumula: false, bonusBp }, base, custoUn, t)
  return a.recusa === null && preco > item.teto ? { ...a, recusa: 'Acima do teto do canal' } : a
}
