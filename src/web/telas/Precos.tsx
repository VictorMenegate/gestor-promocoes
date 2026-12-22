import { useState } from 'react'
import { JANELA_DE, type PrecoDe } from '../../core/historico.ts'
import type { PrecoBase, Produto, Situacao } from '../../core/tipos.ts'
import { Abas, Botao, Campo, Cartao, Estado, Numeros, Tabela, Topo, avisar } from '../kit/ui.tsx'
import { diaCurto, faixa, gravar, Margem, plural, SeloSituacao, type Canal } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { centavos, data, dinheiro, numero } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'

interface Linha extends Produto { base: number; etiqueta: number; margemBp: number; pisoBp: number; promocao: string | null; de: number | null }

export function Precos({ canal }: { canal: number }) {
  const canais = useDados<Canal[]>('/api/canais')
  const r = useDados<Linha[]>(`/api/precos/${canal}`)
  return (
    <>
      <Topo titulo="Preços" />
      <Abas atual={String(canal)} aoTrocar={(id) => ir(`/precos/${id}`)} itens={(canais.dados ?? []).map((c) => ({ id: String(c.id), rotulo: c.nome }))} />
      <Estado {...r}><Cartao><Tabela linhas={r.dados ?? []} chave={(p) => p.id} aoAbrir={(p) => ir(`/precos/${canal}/${p.id}`)} colunas={[
        { titulo: 'Produto', ver: (p) => <>{p.nome}<small>{p.sku}</small></> },
        { titulo: 'Preço cheio', num: true, ver: (p) => dinheiro(p.base) },
        { titulo: 'Etiqueta hoje', num: true, ver: (p) => <><b>{dinheiro(p.etiqueta)}</b>{p.promocao && <small>{p.promocao}</small>}</> },
        { titulo: 'Menor em 30 dias', num: true, ver: (p) => (p.de === null ? '' : <span className={p.de < p.base ? 'tom-aviso' : ''}>{dinheiro(p.de)}</span>) },
        { titulo: 'Margem hoje', ver: (p) => <Margem valor={p.margemBp} piso={p.pisoBp} /> },
        { titulo: 'Estoque', num: true, ver: (p) => numero(p.estoque) },
      ]} /></Cartao></Estado>
    </>
  )
}

interface Ponto { dia: string; base: number | null; etiqueta: number | null }
interface Detalhe {
  canal: Canal; produto: Produto; hoje: string; base: number; de: PrecoDe | null; serie: Ponto[]; mudancas: PrecoBase[]
  promocoes: { id: number; nome: string; inicio: string; fim: string; situacao: Situacao }[]
}
const reais = (c: number) => (c / 100).toFixed(2).replace('.', ',')

export function Preco(p: { canal: string; produto: string }) {
  const r = useDados<Detalhe>(`/api/precos/${p.canal}/${p.produto}`)
  const d = r.dados
  if (!d) return <Estado {...r}>{null}</Estado>
  const hoje = d.serie.at(-1)!
  return (
    <>
      <Topo titulo={d.produto.nome} sub={`${d.canal.nome}, ${d.produto.sku}`}><Botao onClick={() => ir(`/precos/${p.canal}`)}>Todos os preços</Botao></Topo>
      <Numeros itens={[
        { rotulo: 'Etiqueta hoje', valor: dinheiro(hoje.etiqueta ?? d.base), nota: hoje.etiqueta !== d.base ? `cheio ${dinheiro(d.base)}` : 'preço cheio' },
        { rotulo: 'Menor em 30 dias', valor: d.de ? dinheiro(d.de.preco) : 'Sem histórico', nota: d.de && `em ${diaCurto(d.de.dia)}${d.de.diasComPreco < JANELA_DE ? `, só ${plural(d.de.diasComPreco, 'dia', 'dias')} de histórico` : ''}` },
        { rotulo: 'Estoque', valor: numero(d.produto.estoque) },
      ]} />
      <Cartao titulo="Preço praticado"><Escada serie={d.serie} de={d.de} /></Cartao>
      <div className="grade g2">
        <Ajuste key={`${d.base}:${d.produto.custo}:${d.produto.estoque}`} d={d} aoGravar={() => void r.recarregar()} />
        <Cartao titulo="Reajustes"><Tabela linhas={d.mudancas} chave={(m) => m.desde} colunas={[
          { titulo: 'Desde', ver: (m) => data(m.desde) }, { titulo: 'Preço cheio', num: true, ver: (m) => dinheiro(m.preco) },
        ]} /></Cartao>
        <Cartao titulo="Promoções"><Tabela linhas={d.promocoes} chave={(x) => x.id} aoAbrir={(x) => ir(`/promocoes/${x.id}`)} vazio="Nunca participou" colunas={[
          { titulo: 'Promoção', ver: (x) => x.nome }, { titulo: 'Período', ver: (x) => faixa(x.inicio, x.fim) }, { titulo: '', ver: (x) => <SeloSituacao s={x.situacao} /> },
        ]} /></Cartao>
      </div>
    </>
  )
}

function Ajuste({ d, aoGravar }: { d: Detalhe; aoGravar: () => void }) {
  const [f, setF] = useState({ preco: reais(d.base), custo: reais(d.produto.custo), estoque: String(d.produto.estoque) })
  const [ocupado, setOcupado] = useState(false)
  const salvar = async () => {
    const preco = centavos(f.preco)
    const custo = centavos(f.custo)
    if (!preco || !custo || preco < 0 || custo < 0 || !/^\d+$/.test(f.estoque.trim())) return avisar('Confira os valores', 'ruim')
    const estoque = Number(f.estoque)
    setOcupado(true)
    const aviso = (x: { furos: number }) => (x.furos ? `Salvo. ${plural(x.furos, 'combinação', 'combinações')} abaixo do piso` : 'Salvo')
    let ok = true
    if (preco !== d.base) ok = !!(await gravar(`/api/precos/${d.canal.id}/${d.produto.id}`, 'PUT', { preco }, aviso))
    if (ok && (custo !== d.produto.custo || estoque !== d.produto.estoque)) ok = !!(await gravar(`/api/produtos/${d.produto.id}`, 'PUT', { custo, estoque }, aviso))
    setOcupado(false)
    if (ok) aoGravar()
  }
  const igual = f.preco === reais(d.base) && f.custo === reais(d.produto.custo) && f.estoque === String(d.produto.estoque)
  return (
    <Cartao titulo="Ajustar" acao={<Botao pequeno tipo="primario" disabled={igual || ocupado} onClick={salvar}>Salvar</Botao>}>
      <div className="grade">
        <Campo rotulo={`Preço cheio em ${d.canal.nome}`}>{(id) => <input id={id} inputMode="decimal" value={f.preco} onChange={(e) => setF({ ...f, preco: e.target.value })} />}</Campo>
        <Campo rotulo="Custo">{(id) => <input id={id} inputMode="decimal" value={f.custo} onChange={(e) => setF({ ...f, custo: e.target.value })} />}</Campo>
        <Campo rotulo="Estoque">{(id) => <input id={id} inputMode="numeric" value={f.estoque} onChange={(e) => setF({ ...f, estoque: e.target.value })} />}</Campo>
      </div>
    </Cartao>
  )
}

/** Degraus, não curva: o preço vale o dia inteiro e muda de uma vez. */
function Escada({ serie, de }: { serie: Ponto[]; de: PrecoDe | null }) {
  const [i, setI] = useState<number | null>(null)
  const L = 900
  const A = 230
  const valores = serie.flatMap((s) => [s.base, s.etiqueta]).filter((v): v is number => v !== null)
  const max = Math.max(...valores) * 1.04
  const min = Math.min(...valores) * 0.9
  const passo = L / serie.length
  const y = (v: number) => 10 + (A - 34) * (1 - (v - min) / (max - min))
  const degraus = (campo: 'base' | 'etiqueta') => {
    let c = ''
    serie.forEach((s, n) => { const v = s[campo]; if (v !== null) c += `${c ? 'L' : 'M'}${n * passo},${y(v)}L${(n + 1) * passo},${y(v)}` })
    return c
  }
  const janela = (serie.length - 1 - JANELA_DE) * passo
  const s = i === null ? null : serie[i]
  return (
    <figure className="grafico escada">
      <figcaption>
        <span><i style={{ background: 'var(--marca)' }} />Etiqueta{s?.etiqueta != null && <b>{dinheiro(s.etiqueta)}</b>}</span>
        <span><i style={{ background: 'var(--mudo)' }} />Preço cheio{s?.base != null && <b>{dinheiro(s.base)}</b>}</span>
        <span><i className="janela" />30 dias do “de”</span>{s && <em>{data(s.dia)}</em>}
      </figcaption>
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label="Etiqueta e preço cheio nos últimos 90 dias" onPointerLeave={() => setI(null)}
        onPointerMove={(e) => { const c = e.currentTarget.getBoundingClientRect(); setI(Math.max(0, Math.min(serie.length - 1, Math.floor(((e.clientX - c.left) / c.width) * serie.length)))) }}>
        <rect className="janela" x={janela} width={JANELA_DE * passo} y="0" height={A - 24} />
        <path className="linha cheio" d={degraus('base')} /><path className="linha" stroke="var(--marca)" d={degraus('etiqueta')} />
        {de && <><line className="piso-de" x1={janela} x2={janela + JANELA_DE * passo} y1={y(de.preco)} y2={y(de.preco)} /><text className="forte" x={janela + 6} y={y(de.preco) + 5} dominantBaseline="hanging">de {dinheiro(de.preco)}</text></>}
        {i !== null && <line className="mira" x1={(i + 0.5) * passo} x2={(i + 0.5) * passo} y1="0" y2={A - 24} />}
        {serie.map((x, n) => n % 15 === 0 && <text key={x.dia} x={n * passo} y={A - 6}>{diaCurto(x.dia)}</text>)}
      </svg>
    </figure>
  )
}
