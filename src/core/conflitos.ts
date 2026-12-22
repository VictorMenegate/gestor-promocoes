import { periodo } from './agenda.ts'
import { casos, type PiorCaso } from './cotacao.ts'
import { menorDia, somar } from './datas.ts'
import { ofertaDe, type Canal, type Dia, type Oferta, type Promocao } from './tipos.ts'

/** piso: rende menos que o mínimo. disputa: só uma vale por vez. acumulo: somam e ainda passam. */
export type TipoConflito = 'piso' | 'disputa' | 'acumulo'
export interface ItemEmConflito { produtoId: number; unitario: number; margemBp: number; qtd: number; cupom: string | null; vencem: number[] }
export interface Conflito { chave: string; tipo: TipoConflito; canalId: number; promocoes: number[]; de: Dia; ate: Dia; itens: ItemEmConflito[] }
export interface Contexto {
  canal: Canal
  custo: (produtoId: number) => number
  base: (produtoId: number) => number | null
}

interface Trecho { de: Dia; ate: Dia; ofertas: Oferta[] }

/** Corta a agenda de um item nos dias em que o conjunto de promoções muda. */
export function trechos(promos: Promocao[], produtoId: number, desde: Dia): Trecho[] {
  const faixas = promos.flatMap((p) => {
    const i = p.itens.find((x) => x.produtoId === produtoId)
    const per = i && i.saiuEm === null && p.estado !== 'encerrada' ? periodo(p, i) : null
    return i && per && per.ate >= desde ? [{ de: per.de < desde ? desde : per.de, ate: per.ate, oferta: ofertaDe(p, i) }] : []
  })
  const cortes = [...new Set(faixas.flatMap((f) => [f.de, somar(f.ate, 1)]))].sort()
  return cortes.slice(0, -1).flatMap((de, n) => {
    const ofertas = faixas.filter((f) => f.de <= de && f.ate >= de).map((f) => f.oferta)
    return ofertas.length ? [{ de, ate: somar(cortes[n + 1]!, -1), ofertas }] : []
  })
}

const PESO: Record<TipoConflito, number> = { piso: 0, disputa: 1, acumulo: 2 }

/** Conflitos de hoje em diante num canal, juntando itens com o mesmo motivo e as mesmas promoções. */
export function acharConflitos(promos: Promocao[], ctx: Contexto, hoje: Dia): Conflito[] {
  const doCanal = promos.filter((p) => p.canalId === ctx.canal.id)
  const achados = new Map<string, Conflito>()
  const registrar = (tipo: TipoConflito, promocoes: number[], produtoId: number, t: Trecho, caso: PiorCaso) => {
    const ids = [...promocoes].sort((a, b) => a - b)
    const chave = `${ctx.canal.id}:${tipo}:${ids.join('+')}`
    const item: ItemEmConflito = {
      produtoId, unitario: Math.round(caso.vence.total / caso.qtd), margemBp: caso.conta.margemBp,
      qtd: caso.qtd, cupom: caso.cupom, vencem: caso.vence.ofertas,
    }
    const c = achados.get(chave)
    if (!c) { achados.set(chave, { chave, tipo, canalId: ctx.canal.id, promocoes: ids, de: t.de, ate: t.ate, itens: [item] }); return }
    c.de = menorDia(c.de, t.de)
    if (t.ate > c.ate) c.ate = t.ate
    const n = c.itens.findIndex((i) => i.produtoId === produtoId)
    if (n < 0) c.itens.push(item)
    else if (item.margemBp < c.itens[n]!.margemBp) c.itens[n] = item
  }
  for (const produtoId of new Set(doCanal.flatMap((p) => p.itens.map((i) => i.produtoId)))) {
    const base = ctx.base(produtoId)
    if (base === null) continue
    for (const t of trechos(doCanal, produtoId, hoje)) {
      const todos = casos(base, ctx.custo(produtoId), ctx.canal, t.ofertas).sort((a, b) => a.conta.margemBp - b.conta.margemBp)
      const furos = todos.filter((c) => !c.respeita)
      const todas = t.ofertas.map((o) => o.id)
      // Cada combinação que fura o piso é um problema próprio: resolver a pior não resolve as outras.
      for (const f of furos) registrar('piso', f.vence.ofertas.length ? f.vence.ofertas : todas, produtoId, t, f)
      if (!furos.length && todas.length > 1) registrar(t.ofertas.every((o) => o.acumula) ? 'acumulo' : 'disputa', todas, produtoId, t, todos[0]!)
    }
  }
  for (const c of achados.values()) c.itens.sort((a, b) => a.margemBp - b.margemBp)
  return [...achados.values()].sort((a, b) => PESO[a.tipo] - PESO[b.tipo] || a.de.localeCompare(b.de) || a.chave.localeCompare(b.chave))
}

/** Os publicados entre si, mais cada rascunho como se já estivesse no ar. Rascunho não briga com rascunho. */
export function conflitosComRascunhos(promos: Promocao[], ctx: Contexto, hoje: Dia): Conflito[] {
  const publicadas = promos.filter((p) => p.estado === 'publicada')
  const rascunhos = promos.filter((p) => p.estado === 'rascunho')
  return [
    ...acharConflitos(publicadas, ctx, hoje),
    ...rascunhos.flatMap((r) => acharConflitos([...publicadas, r], ctx, hoje).filter((c) => c.promocoes.includes(r.id))),
  ].sort((a, b) => PESO[a.tipo] - PESO[b.tipo] || a.de.localeCompare(b.de))
}

/** Mesmo código em dias que se cruzam no mesmo canal: o carrinho não saberia qual aplicar. */
export const cupomRepetido = (p: Promocao, outras: Promocao[]) => p.tipo !== 'cupom' ? undefined : outras.find((o) =>
  o.id !== p.id && o.tipo === 'cupom' && o.estado === 'publicada' && o.canalId === p.canalId && o.codigo === p.codigo && o.inicio <= p.fim && p.inicio <= o.fim)
