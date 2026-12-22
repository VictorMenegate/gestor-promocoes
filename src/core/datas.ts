import type { Dia } from './tipos.ts'

const MS = 86_400_000
const emMs = (d: Dia) => Date.parse(`${d}T00:00:00Z`)

/** A loja vira o dia no horário de São Paulo, não no do servidor. */
export function diaDe(agora: Date): Dia {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(agora)
  const v = (t: string) => p.find((x) => x.type === t)!.value
  return `${v('year')}-${v('month')}-${v('day')}`
}
export const somar = (d: Dia, n: number): Dia => new Date(emMs(d) + n * MS).toISOString().slice(0, 10)
/** Quantos dias de `a` até `b`. */
export const distancia = (a: Dia, b: Dia) => Math.round((emMs(b) - emMs(a)) / MS)
/** 0 é domingo. */
export const semana = (d: Dia) => new Date(emMs(d)).getUTCDay()
export const dias = (de: Dia, ate: Dia): Dia[] => Array.from({ length: Math.max(0, distancia(de, ate) + 1) }, (_, i) => somar(de, i))
export const diaValido = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(emMs(d)) && somar(d, 0) === d
export const menorDia = (...d: (Dia | null)[]): Dia => d.filter((x): x is Dia => x !== null).sort()[0]!
export const maiorDia = (...d: (Dia | null)[]): Dia => d.filter((x): x is Dia => x !== null).sort().at(-1)!
