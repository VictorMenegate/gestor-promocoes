import { conta, respeitaPiso, type Conta } from './margem.ts'
import type { Oferta, Taxas } from './tipos.ts'

export interface Combinacao {
  ofertas: number[]
  /** Preço de etiqueta de uma unidade, antes de leve e pague e do cupom. */
  etiqueta: number
  pagas: number
  total: number
  bonusBp: number
}
export interface Cotacao { vence: Combinacao; opcoes: Combinacao[] }

const abater = (v: number, bp: number) => Math.round((v * (10_000 - bp)) / 10_000)
const mudaEtiqueta = (o: Oferta) => o.tipo === 'percentual' || o.tipo === 'fixo'

/** Junta as ofertas numa ordem só: preço fixo, percentuais, leve e pague, cupom. */
function montar(base: number, qtd: number, ofertas: Oferta[], semMinimo: boolean): Combinacao {
  const usadas: Oferta[] = []
  let etiqueta = base
  for (const o of ofertas) {
    if (o.tipo === 'fixo' && o.preco !== null && o.preco < etiqueta) {
      etiqueta = o.preco
      const antes = usadas.findIndex((u) => u.tipo === 'fixo')
      if (antes >= 0) usadas.splice(antes, 1)
      usadas.push(o)
    }
  }
  for (const o of ofertas) if (o.tipo === 'percentual') { etiqueta = abater(etiqueta, o.descontoBp); usadas.push(o) }
  let pagas = qtd
  let leva: Oferta | undefined
  for (const o of ofertas) {
    if (o.tipo !== 'leve_pague') continue
    const p = qtd - Math.floor(qtd / o.leve) * (o.leve - o.pague)
    if (p < pagas) { pagas = p; leva = o }
  }
  if (leva) usadas.push(leva)
  let total = etiqueta * pagas
  // Um código por compra: dois cupons nunca se somam.
  const cupom = ofertas.filter((o) => o.tipo === 'cupom' && (semMinimo || total >= o.minimo)).sort((a, b) => b.descontoBp - a.descontoBp)[0]
  if (cupom) { total = abater(total, cupom.descontoBp); usadas.push(cupom) }
  return { ofertas: usadas.map((o) => o.id), etiqueta, pagas, total, bonusBp: Math.max(0, ...usadas.map((o) => o.bonusBp)) }
}

/**
 * Regra de acúmulo: as que acumulam valem juntas, cada exclusiva vale sozinha,
 * e o cliente leva a combinação de menor total.
 */
export function cotar(base: number, qtd: number, ofertas: Oferta[], cupom: string | null, semMinimo = false): Cotacao {
  const validas = ofertas.filter((o) => o.tipo !== 'cupom' || (cupom !== null && o.codigo === cupom))
  const grupos = [[], validas.filter((o) => o.acumula), ...validas.filter((o) => !o.acumula).map((o) => [o])]
  const vistas = new Set<string>()
  const opcoes = grupos.map((g) => montar(base, qtd, g, semMinimo)).filter((c) => {
    const k = [...c.ofertas].sort((a, b) => a - b).join()
    return vistas.has(k) ? false : (vistas.add(k), true)
  })
  opcoes.sort((a, b) => a.total - b.total || a.ofertas.length - b.ofertas.length)
  return { vence: opcoes[0]!, opcoes }
}

/** Etiqueta exposta a todo mundo: cupom e leve e pague não mexem nela. */
export const etiqueta = (base: number, ofertas: Oferta[]) => cotar(base, 1, ofertas.filter(mudaEtiqueta), null).vence.etiqueta

export interface PiorCaso { qtd: number; cupom: string | null; vence: Combinacao; conta: Conta; respeita: boolean }

/** Toda compra que muda a conta: cada cupom (ou nenhum) com cada quantidade que fecha um leve e pague. */
export function casos(base: number, custoUn: number, t: Taxas, ofertas: Oferta[]): PiorCaso[] {
  const cupons = [null, ...new Set(ofertas.flatMap((o) => (o.tipo === 'cupom' && o.codigo ? [o.codigo] : [])))]
  const qtds = [...new Set([1, ...ofertas.flatMap((o) => (o.tipo === 'leve_pague' ? [o.leve] : []))])]
  return cupons.flatMap((cupom) => qtds.map((qtd) => {
    // O mínimo do cupom vale para o carrinho, que pode ter outros produtos: aqui conta como atingido.
    const { vence } = cotar(base, qtd, ofertas, cupom, true)
    return {
      qtd, cupom, vence, conta: conta(vence.total, qtd, custoUn, t, vence.bonusBp),
      respeita: respeitaPiso(vence.total, qtd, custoUn, t, vence.bonusBp),
    }
  }))
}
/** A compra legítima que menos rende. */
export const piorCaso = (base: number, custoUn: number, t: Taxas, ofertas: Oferta[]): PiorCaso =>
  casos(base, custoUn, t, ofertas).reduce((a, b) => (Number(b.respeita) - Number(a.respeita) || b.conta.margemBp - a.conta.margemBp) < 0 ? b : a)
