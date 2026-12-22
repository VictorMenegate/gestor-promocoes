import { useEffect, useRef, useState } from 'react'
import { distancia, semana, somar } from '../../core/datas.ts'
import { CartaoConflito, faixa, oferta, plural, TIPOS, type Canal, type Conflito, type Nomes, type Resumo } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { Abas, Botao, Estado, Topo, Vazio } from '../kit/ui.tsx'
import { Formulario } from './Formulario.tsx'

interface Dados { hoje: string; de: string; ate: string; canais: Canal[]; promocoes: Resumo[]; nomes: Nomes; produtos: Record<number, string>; conflitos: Conflito[] }
const DIAS = 42

/** Encaixa cada etiqueta na primeira fileira livre, reservando espaço para o texto das curtas. */
function fileiras(promos: Resumo[], de: string) {
  const fins: number[] = []
  return [...promos].sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id - b.id).map((p) => {
    const i = Math.max(0, distancia(de, p.inicio))
    const f = Math.min(DIAS, distancia(de, p.fimReal) + 1)
    const texto = Math.ceil((p.nome.length + oferta(p).length) * 0.33 + 1.6)
    const fora = f - i < texto
    let n = fins.findIndex((x) => x <= i)
    if (n < 0) n = fins.length
    fins[n] = Math.max(f, i + (fora ? f - i + texto : 0)) + 0.4
    return { p, i, f, n, fora }
  })
}

export function Linha() {
  const [de, setDe] = useState<string | null>(null)
  const [novo, setNovo] = useState(false)
  const [foco, setFoco] = useState<string | null>(null)
  const [aba, setAba] = useState<Conflito['tipo']>('piso')
  const r = useDados<Dados>(`/api/linha?dias=${DIAS}${de ? `&de=${de}` : ''}`)
  // Mudar de janela não pode apagar a agenda enquanto a nova chega.
  const [ultimo, setUltimo] = useState<Dados>()
  useEffect(() => { if (r.dados) setUltimo(r.dados) }, [r.dados])
  const d = r.dados ?? ultimo
  const rolo = useRef<HTMLDivElement>(null)
  const pronto = !!d
  useEffect(() => { if (rolo.current && !de) { const l = rolo.current; l.scrollLeft = (l.scrollWidth * 12.5) / DIAS } }, [pronto, de])

  const conta = (t: Conflito['tipo']) => d?.conflitos.filter((c) => c.tipo === t).length ?? 0
  const escolhido = d?.conflitos.find((c) => c.chave === foco)
  const lista = d?.conflitos.filter((c) => c.tipo === aba) ?? []
  const noAr = d?.promocoes.filter((p) => p.situacao === 'ativa').length ?? 0
  const escolher = (c: Conflito) => {
    const mesmo = foco === c.chave
    setFoco(mesmo ? null : c.chave)
    if (!mesmo && d && (c.de < d.de || c.de > d.ate)) setDe(somar(c.de, -7))
  }
  return (
    <>
      <Topo titulo="Agenda" sub={d && <>{noAr} no ar, {conta('piso') ? <b className="tom-ruim">{plural(conta('piso'), 'combinação', 'combinações')} abaixo do piso</b> : 'todas acima do piso'}</>}>
        <Botao aria-label="Duas semanas antes" onClick={() => d && setDe(somar(d.de, -14))}>‹</Botao>
        <Botao onClick={() => setDe(null)}>Hoje</Botao>
        <Botao aria-label="Duas semanas depois" onClick={() => d && setDe(somar(d.de, 14))}>›</Botao>
        <Botao tipo="primario" onClick={() => setNovo(true)}>Nova promoção</Botao>
      </Topo>
      <Estado carregando={!d} erro={r.erro}>{d && <>
        <section className={`agenda ${escolhido ? 'com-foco' : ''}`}>
          <div className="agenda-rolo" ref={rolo} tabIndex={0} aria-label="Linha do tempo das promoções"><div className="agenda-plano">
            <Regua de={d.de} hoje={d.hoje} />
            {d.canais.map((c) => {
              const barras = fileiras(d.promocoes.filter((p) => p.canalId === c.id), d.de)
              const alto = Math.max(1, ...barras.map((b) => b.n + 1))
              const doCanal = d.conflitos.filter((x) => x.canalId === c.id && x.tipo !== 'acumulo')
              return (
                <div className="pista" key={c.id}>
                  <h2><span>{c.nome}</span></h2>
                  <div className="pista-corpo" style={{ height: alto * 40 + 4 }}>
                    {!barras.length && <span className="mudo pista-vazia">Sem promoção no período</span>}
                    {barras.map(({ p, i, f, n, fora }) => {
                      // O traço mais grave fica por cima.
                      const marcas = doCanal.filter((x) => x.promocoes.includes(p.id) && x.de <= somar(d.de, f - 1) && x.ate >= somar(d.de, i)).sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'piso' ? 1 : -1))
                      const apagada = escolhido && !escolhido.promocoes.includes(p.id)
                      return (
                        <div key={p.id} className={`faixa-promo ${apagada ? 'apagada' : ''}`} style={{ left: `${(i / DIAS) * 100}%`, width: `${((f - i) / DIAS) * 100}%`, top: n * 40 + 4 }}>
                          <a href={`#/promocoes/${p.id}`} className={`etq etq-${p.tipo} s-${p.situacao} ${p.inicio < d.de ? 'corta-e' : ''} ${p.fimReal > d.ate ? 'corta-d' : ''} ${fora ? 'fora' : ''}`}
                            title={`${p.nome}, ${faixa(p.inicio, p.fimReal)}, ${plural(p.itensDentro || p.itens, 'item', 'itens')}`}>
                            {marcas.map((x) => {
                              const a = Math.max(i, distancia(d.de, x.de))
                              const b = Math.min(f, distancia(d.de, x.ate) + 1)
                              return <i key={x.chave} className={`marca-${x.tipo}`} style={{ left: `${((a - i) / (f - i)) * 100}%`, width: `${((b - a) / (f - i)) * 100}%` }} />
                            })}
                            <span><b>{oferta(p)}</b> {p.nome}</span>
                          </a>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div></div>
          <footer className="legenda">
            {Object.entries(TIPOS).map(([t, nome]) => <span key={t}><i className={`amostra etq-${t}`} />{nome}</span>)}
            <span><i className="amostra s-rascunho" />Rascunho</span>
            <span><i className="amostra marca-piso" />Abaixo do piso</span><span><i className="amostra marca-disputa" />Disputa</span>
          </footer>
        </section>
        <section className="grade">
          <Abas<Conflito['tipo']> atual={aba} aoTrocar={(t) => { setAba(t); setFoco(null) }} itens={[
            { id: 'piso', rotulo: 'Abaixo do piso', conta: conta('piso') }, { id: 'disputa', rotulo: 'Disputa', conta: conta('disputa') }, { id: 'acumulo', rotulo: 'Somam e passam', conta: conta('acumulo') },
          ]} />
          {lista.length ? <div className="grade g2">{lista.map((c) => {
            const canal = d.canais.find((x) => x.id === c.canalId)!
            return <CartaoConflito key={c.chave} c={c} nomes={d.nomes} produtos={d.produtos} piso={canal.pisoBp} canal={canal.nome} ativo={foco === c.chave} aoEscolher={() => escolher(c)} aoMudar={() => { setFoco(null); void r.recarregar() }} />
          })}</div> : <Vazio>Nenhum conflito</Vazio>}
        </section>
      </>}</Estado>
      {novo && <Formulario aoFechar={() => setNovo(false)} />}
    </>
  )
}

function Regua(p: { de: string; hoje: string }) {
  const n = distancia(p.de, p.hoje)
  const dias = Array.from({ length: DIAS }, (_, i) => somar(p.de, i))
  return (
    <div className="regua">
      {dias.map((x, i) => {
        const s = semana(x)
        return (
          <span key={x} className={s === 0 || s === 6 ? 'fds' : s === 1 ? 'seg' : ''} style={{ left: `${(i / DIAS) * 100}%`, width: `${100 / DIAS}%` }}>
            {s === 1 && i < DIAS - 1 && Math.abs(i - n) > 2 && <em>{x.slice(8)}/{x.slice(5, 7)}</em>}
          </span>
        )
      })}
      {n >= 0 && n < DIAS && <strong style={{ left: `${((n + 0.5) / DIAS) * 100}%` }}><em>hoje</em></strong>}
    </div>
  )
}
