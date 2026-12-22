import { periodo } from './agenda.ts'
import { dias, menorDia, semana, somar } from './datas.ts'
import type { Dia, Promocao } from './tipos.ts'

export interface VendaDia { produtoId: number; dia: Dia; qtd: number; receita: number; lucro: number }
export interface Medida { qtd: number; receita: number; lucro: number }
export interface ResultadoItem { produtoId: number; real: Medida; esperado: Medida | null; diasDeBase: number }
export interface Resultado {
  itens: ResultadoItem[]
  /** Só os itens que têm linha de base entram na comparação. */
  real: Medida
  esperado: Medida
  semBase: number
  serie: { dia: Dia; real: number; esperado: number }[]
}

const ALCANCE = 56
const DIAS_LIMPOS = 28
const MINIMO_LIMPO = 7
const zero = (): Medida => ({ qtd: 0, receita: 0, lucro: 0 })
const somarEm = (a: Medida, b: Medida, f = 1) => { a.qtd += b.qtd * f; a.receita += b.receita * f; a.lucro += b.lucro * f }

/**
 * Compara o período com o que o mesmo item vendia no mesmo dia da semana, usando até 28 dias
 * sem outra promoção de preço, achados nos 56 anteriores. Conta só dias fechados (até ontem).
 */
export function medir(p: Promocao, outras: Promocao[], vendas: VendaDia[], hoje: Dia, primeiroDia: (produtoId: number) => Dia | null): Resultado {
  const porDia = new Map<string, Medida>()
  for (const v of vendas) {
    const k = `${v.produtoId}|${v.dia}`
    const m = porDia.get(k) ?? zero()
    somarEm(m, v)
    porDia.set(k, m)
  }
  const real = zero()
  const esperado = zero()
  const serie = new Map<Dia, { real: number; esperado: number }>()
  const itens: ResultadoItem[] = []
  for (const i of p.itens) {
    const per = periodo(p, i)
    const ate = per && menorDia(per.ate, somar(hoje, -1))
    if (!per || !ate || per.de > ate) continue
    const nascimento = primeiroDia(i.produtoId)
    const ocupados = outras.filter((o) => o.id !== p.id && o.canalId === p.canalId && o.tipo !== 'cupom' && o.estado !== 'rascunho')
      .flatMap((o) => { const x = o.itens.find((y) => y.produtoId === i.produtoId); const q = x && periodo(o, x); return q ? [q] : [] })
    const limpos = dias(somar(p.inicio, -ALCANCE), somar(p.inicio, -1))
      .filter((d) => nascimento !== null && d >= nascimento && !ocupados.some((o) => o.de <= d && d <= o.ate)).slice(-DIAS_LIMPOS)
    const media = (ds: Dia[]) => { const m = zero(); for (const d of ds) somarEm(m, porDia.get(`${i.produtoId}|${d}`) ?? zero(), 1 / ds.length); return m }
    const temBase = limpos.length >= MINIMO_LIMPO
    const geral = temBase ? media(limpos) : null
    const porSemana = Array.from({ length: 7 }, (_, s) => { const ds = limpos.filter((d) => semana(d) === s); return ds.length ? media(ds) : geral })
    const r = zero()
    const e = zero()
    for (const d of dias(per.de, ate)) {
      const v = porDia.get(`${i.produtoId}|${d}`) ?? zero()
      somarEm(r, v)
      if (!temBase) continue
      const b = porSemana[semana(d)]!
      somarEm(e, b)
      const s = serie.get(d) ?? { real: 0, esperado: 0 }
      s.real += v.qtd
      s.esperado += b.qtd
      serie.set(d, s)
    }
    itens.push({ produtoId: i.produtoId, real: r, esperado: temBase ? e : null, diasDeBase: limpos.length })
    if (temBase) { somarEm(real, r); somarEm(esperado, e) }
  }
  const arredondar = (m: Medida): Medida => ({ qtd: Math.round(m.qtd * 10) / 10, receita: Math.round(m.receita), lucro: Math.round(m.lucro) })
  return {
    itens: itens.map((x) => ({ ...x, esperado: x.esperado && arredondar(x.esperado) })),
    real, esperado: arredondar(esperado), semBase: itens.filter((x) => !x.esperado).length,
    serie: [...serie].sort(([a], [b]) => a.localeCompare(b)).map(([dia, s]) => ({ dia, real: s.real, esperado: Math.round(s.esperado * 10) / 10 })),
  }
}
