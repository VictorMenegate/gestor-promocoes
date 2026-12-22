import type { Taxas } from './tipos.ts'

export interface Conta { receita: number; comissao: number; imposto: number; tarifa: number; custo: number; lucro: number; margemBp: number }

/** Taxa variável líquida: o bônus abate comissão, nunca vira receita. */
const variavel = (t: Taxas, bonusBp: number) => Math.max(0, t.comissaoBp - bonusBp) + t.impostoBp

export function conta(receita: number, unidades: number, custoUn: number, t: Taxas, bonusBp = 0): Conta {
  const comissao = Math.round((receita * Math.max(0, t.comissaoBp - bonusBp)) / 10_000)
  const imposto = Math.round((receita * t.impostoBp) / 10_000)
  const tarifa = t.tarifa * unidades
  const custo = custoUn * unidades
  const lucro = receita - comissao - imposto - tarifa - custo
  return { receita, comissao, imposto, tarifa, custo, lucro, margemBp: receita > 0 ? Math.round((lucro * 10_000) / receita) : -10_000 }
}

/** Decide sem arredondar parcela nenhuma: 14,996% não vira 15%. */
export const respeitaPiso = (receita: number, unidades: number, custoUn: number, t: Taxas, bonusBp = 0) =>
  receita > 0 && receita * (10_000 - variavel(t, bonusBp) - t.pisoBp) >= 10_000 * unidades * (custoUn + t.tarifa)

/** Menor preço unitário que respeita o piso; nulo quando as taxas comem o preço inteiro. */
export function precoMinimo(custoUn: number, t: Taxas, bonusBp = 0): number | null {
  const resto = 10_000 - variavel(t, bonusBp) - t.pisoBp
  return resto <= 0 ? null : Math.max(1, Math.ceil((10_000 * (custoUn + t.tarifa)) / resto))
}
