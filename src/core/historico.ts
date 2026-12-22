import { periodo } from './agenda.ts'
import { etiqueta } from './cotacao.ts'
import { dias, somar } from './datas.ts'
import { ofertaDe, type Dia, type PrecoBase, type Promocao } from './tipos.ts'

export const JANELA_DE = 30

export function baseNoDia(historico: PrecoBase[], dia: Dia): number | null {
  let achado: PrecoBase | undefined
  for (const h of historico) if (h.desde <= dia && (!achado || h.desde > achado.desde)) achado = h
  return achado?.preco ?? null
}

/** Preço de etiqueta praticado num dia, reconstruído da agenda. Dia futuro sai como previsão. `promos` são as do canal do histórico. */
export function etiquetaNoDia(historico: PrecoBase[], promos: Promocao[], produtoId: number, dia: Dia): number | null {
  const base = baseNoDia(historico, dia)
  if (base === null) return null
  const ofertas = promos.flatMap((p) => {
    if (p.estado === 'rascunho') return []
    const i = p.itens.find((x) => x.produtoId === produtoId)
    const per = i && periodo(p, i)
    return i && per && per.de <= dia && dia <= per.ate ? [ofertaDe(p, i)] : []
  })
  return etiqueta(base, ofertas)
}

export interface PrecoDe { preco: number; dia: Dia; diasComPreco: number }
/** Menor etiqueta nos 30 dias antes do início. O próprio período da promoção não entra. */
export function precoDe(historico: PrecoBase[], promos: Promocao[], produtoId: number, inicio: Dia): PrecoDe | null {
  let menor: PrecoDe | null = null
  let n = 0
  for (const dia of dias(somar(inicio, -JANELA_DE), somar(inicio, -1))) {
    const preco = etiquetaNoDia(historico, promos, produtoId, dia)
    if (preco === null) continue
    n++
    if (!menor || preco <= menor.preco) menor = { preco, dia, diasComPreco: 0 }
  }
  return menor && { ...menor, diasComPreco: n }
}
/** Desconto que se pode anunciar; nulo quando o preço não é menor que o "de". */
export const descontoReal = (de: number | null, por: number) => (de === null || por >= de ? null : Math.floor(((de - por) * 10_000) / de))
