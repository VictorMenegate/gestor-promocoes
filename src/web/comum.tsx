import { useState, type ReactNode } from 'react'
import type { Conflito } from '../core/conflitos.ts'
import type { Canal, Motivo, Promocao, Situacao } from '../core/tipos.ts'
import { api } from './kit/api.ts'
import { dinheiro, pct } from './kit/formato.ts'
import { avisar, Botao, Dialogo, Selo, Tabela, tentar, type Tom } from './kit/ui.tsx'

export type Resumo = Omit<Promocao, 'itens'> & { situacao: Situacao; motivoFim: Motivo | null; fimReal: string; itens: number; itensDentro: number }
export type Nomes = Record<number, { nome: string; situacao: Situacao }>
export type { Canal, Conflito }

const ouvintes = new Set<() => void>()
export const ouvirMudanca = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f) } }
/** Grava, avisa quem mostra contagem e devolve a resposta; nulo se a API recusou. */
export async function gravar<T>(url: string, metodo: string, corpo?: unknown, ok?: string | ((r: T) => string)): Promise<{ r: T } | null> {
  let saida: { r: T } | null = null
  const deu = await tentar(async () => { saida = { r: await api<T>(url, metodo, corpo) } })
  if (!deu) return null
  if (ok) avisar(typeof ok === 'string' ? ok : ok(saida!.r))
  for (const f of ouvintes) f()
  return saida
}

export const bp = (v: number, casas = 1) => pct(v / 10_000, casas).replace('-', '−')
export const enxuto = (v: number) => bp(v, v % 100 ? 1 : 0)
export const diaCurto = (iso: string) => iso.slice(5).split('-').reverse().join('/')
export const faixa = (a: string, b: string) => (a === b ? diaCurto(a) : `${diaCurto(a)} a ${diaCurto(b)}`)
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

export const TIPOS = { percentual: 'Percentual', fixo: 'Preço fixo', leve_pague: 'Leve e pague', cupom: 'Cupom' } as const
export function oferta(p: Pick<Promocao, 'tipo' | 'descontoBp' | 'leve' | 'pague' | 'codigo'>) {
  if (p.tipo === 'percentual') return `−${enxuto(p.descontoBp)}`
  if (p.tipo === 'fixo') return 'R$'
  if (p.tipo === 'leve_pague') return `${p.leve} por ${p.pague}`
  return `${p.codigo} −${enxuto(p.descontoBp)}`
}
const TOM: Record<Situacao, Tom> = { rascunho: 'neutro', agendada: 'destaque', ativa: 'bom', encerrada: 'neutro' }
const NOME: Record<Situacao, string> = { rascunho: 'Rascunho', agendada: 'Agendada', ativa: 'No ar', encerrada: 'Encerrada' }
export const SeloSituacao = (p: { s: Situacao; motivo?: Motivo | null }) => (
  <Selo tom={TOM[p.s]}>{NOME[p.s]}{p.motivo === 'estoque' ? ' por estoque' : p.motivo === 'manual' ? ' antes do fim' : ''}</Selo>
)

/** Margem numa régua de 0 a 50%, com o piso do canal marcado. */
export function Margem(p: { valor: number; piso: number }) {
  const ruim = p.valor < p.piso
  return (
    <div className={`margem ${ruim ? 'fura' : ''}`}>
      <b>{bp(p.valor)}</b>
      <span aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, p.valor / 50))}%` }} /><u style={{ left: `${Math.min(100, p.piso / 50)}%` }} /></span>
    </div>
  )
}

export function Segmentos<T extends string | number>(p: { rotulo: string; itens: { id: T; rotulo: string }[]; atual: T; aoTrocar: (v: T) => void; travado?: boolean }) {
  return <div className="segmentos" role="group" aria-label={p.rotulo}>{p.itens.map((i) => <button type="button" key={i.id} disabled={p.travado} aria-pressed={i.id === p.atual} onClick={() => p.aoTrocar(i.id)}>{i.rotulo}</button>)}</div>
}

const TITULO = { piso: 'Abaixo do piso', disputa: 'Disputa', acumulo: 'Somam' } as const
const TOM_CONFLITO: Record<Conflito['tipo'], Tom> = { piso: 'ruim', disputa: 'aviso', acumulo: 'neutro' }
interface PropsConflito { c: Conflito; nomes: Nomes; produtos: Record<number, string>; piso: number; canal?: string; aoMudar: () => void }

export function CartaoConflito(p: PropsConflito & { ativo?: boolean; aoEscolher?: () => void }) {
  const [abrir, setAbrir] = useState(false)
  const pior = p.c.itens[0]!
  const nome = (id: number) => p.nomes[id]?.nome ?? ''
  const resto = p.c.itens.length - 1
  let frase: ReactNode
  if (p.c.tipo === 'disputa') {
    const vence = pior.vencem.map(nome).join(' com ')
    frase = <>Não se somam. Em {p.produtos[pior.produtoId]}, ganha <b>{vence}</b>.</>
  } else {
    frase = <>{p.produtos[pior.produtoId]} fica com <b className={p.c.tipo === 'piso' ? 'tom-ruim' : ''}>{bp(pior.margemBp)}</b> de margem{p.c.tipo === 'piso' && <>, piso {enxuto(p.piso)}</>}{resto > 0 && <>, e mais {plural(resto, 'item', 'itens')}</>}.</>
  }
  return (
    <article className={`conflito conflito-${p.c.tipo} ${p.ativo ? 'ativo' : ''}`} onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button,dialog')) p.aoEscolher?.() }}>
      <header><Selo tom={TOM_CONFLITO[p.c.tipo]}>{TITULO[p.c.tipo]}</Selo><span className="mudo">{p.canal && <>{p.canal}, </>}{faixa(p.c.de, p.c.ate)}</span></header>
      <h3>{p.c.promocoes.map((id, n) => <span key={id}>{n > 0 && ' + '}<a href={`#/promocoes/${id}`}>{nome(id)}</a></span>)}</h3>
      <p>{frase}</p>
      <div className="linha-flex">
        {p.aoEscolher && <Botao pequeno tipo="fantasma" aria-pressed={p.ativo} onClick={p.aoEscolher}>{p.ativo ? 'Mostrar todas' : 'Ver na agenda'}</Botao>}
        <Botao pequeno onClick={() => setAbrir(true)}>{p.c.tipo === 'acumulo' ? 'Detalhes' : 'Resolver'}</Botao>
      </div>
      {abrir && <Resolver {...p} aoFechar={() => setAbrir(false)} />}
    </article>
  )
}

function Resolver(p: PropsConflito & { aoFechar: () => void }) {
  const [ocupado, setOcupado] = useState(false)
  const fazer = async (url: string, metodo: string, corpo: unknown, ok: string) => {
    setOcupado(true)
    const r = await gravar(url, metodo, corpo, ok)
    setOcupado(false)
    if (r) { p.aoFechar(); p.aoMudar() }
  }
  const nome = (id: number) => p.nomes[id]!.nome
  return (
    <Dialogo titulo={p.c.promocoes.map(nome).join(' + ')} aoFechar={p.aoFechar} largo>
      <div className="rolagem quadro"><Tabela linhas={p.c.itens} chave={(i) => i.produtoId} colunas={[
        { titulo: 'Item', ver: (i) => <>{p.produtos[i.produtoId]}<small>{[i.qtd > 1 && `levando ${i.qtd}`, i.cupom && `com ${i.cupom}`].filter(Boolean).join(', ')}</small></> },
        { titulo: 'Vale', ver: (i) => i.vencem.map(nome).join(' + ') || 'Preço cheio' },
        { titulo: 'Por unidade', num: true, ver: (i) => dinheiro(i.unitario) },
        { titulo: 'Margem', ver: (i) => <Margem valor={i.margemBp} piso={p.piso} /> },
      ]} /></div>
      <ul className="saidas">{p.c.promocoes.map((id) => {
        const s = p.nomes[id]!.situacao
        const n = p.c.itens.length
        return (
          <li key={id}><span><b>{nome(id)}</b> <SeloSituacao s={s} /></span>
            <span className="linha-flex">
              {p.c.tipo !== 'disputa' && p.c.promocoes.length > 1 && (s === 'rascunho' || s === 'agendada') && <Botao pequeno disabled={ocupado} onClick={() => fazer(`/api/promocoes/${id}/acumulo`, 'PUT', { acumula: false }, 'Não acumula mais')}>Não acumular</Botao>}
              <Botao pequeno disabled={ocupado} onClick={() => fazer(`/api/promocoes/${id}/itens/tirar`, 'POST', { produtos: p.c.itens.map((i) => i.produtoId) }, 'Itens fora da promoção')}>Tirar {plural(n, 'item', 'itens')}</Botao>
            </span>
          </li>
        )
      })}</ul>
    </Dialogo>
  )
}
