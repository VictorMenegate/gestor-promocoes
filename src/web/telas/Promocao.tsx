import { useState } from 'react'
import type { Avaliacao } from '../../core/participacao.ts'
import type { PrecoDe } from '../../core/historico.ts'
import type { Resultado } from '../../core/resultado.ts'
import type { Participante, Produto } from '../../core/tipos.ts'
import { bp, CartaoConflito, diaCurto, enxuto, faixa, gravar, Margem, oferta, plural, SeloSituacao, type Canal, type Conflito, type Nomes, type Resumo } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { dinheiro, numero, pct } from '../kit/formato.ts'
import { Linhas } from '../kit/graficos.tsx'
import { ir } from '../kit/rota.ts'
import { Botao, Campo, Cartao, Dialogo, Estado, Numeros, Selo, Tabela, Topo } from '../kit/ui.tsx'
import { Formulario } from './Formulario.tsx'
import { Lote } from './Lote.tsx'
import { comSinal } from './Promocoes.tsx'

export interface Item extends Produto {
  base: number; participa: Participante | null; avaliacao: Avaliacao; de: PrecoDe | null; descontoReal: number | null
  junto: { unitario: number; margemBp: number; respeita: boolean; promocoes: number[] } | null
}
export interface Detalhe extends Resumo { canal: Canal; hoje: string; nomes: Nomes; conflitos: Conflito[]; resultado: Resultado | null; catalogo: Item[] }

export function Promocao({ id }: { id: string }) {
  const r = useDados<Detalhe>(`/api/promocoes/${id}`)
  const [janela, setJanela] = useState<'editar' | 'lote' | 'fim' | 'encerrar' | 'excluir' | null>(null)
  const [fim, setFim] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const d = r.dados
  if (!d) return <Estado {...r}>{null}</Estado>
  const agir = async (acao: string, metodo: string, ok: string, corpo?: unknown, depois?: (x: { id: number }) => void) => {
    setOcupado(true)
    const x = await gravar<{ id: number }>(`/api/promocoes/${id}${acao}`, metodo, corpo, ok)
    setOcupado(false)
    if (!x) return
    setJanela(null)
    if (depois) depois(x.r)
    else void r.recarregar()
  }
  const { situacao: s } = d
  const campanha = d.conviteId !== null
  const dentro = d.catalogo.filter((i) => i.participa)
  const mexe = s !== 'encerrada' && !campanha
  const etiqueta = d.tipo === 'percentual' || d.tipo === 'fixo'
  const produtos = Object.fromEntries(d.catalogo.map((i) => [i.id, i.nome]))
  const res = d.resultado
  // O que soma e passa já aparece na coluna do pior caso.
  const alertas = d.conflitos.filter((c) => c.tipo !== 'acumulo')
  const comCota = dentro.some((i) => i.participa!.cota !== null)
  return (
    <>
      <Topo titulo={d.nome} sub={<span className="linha-flex"><span className={`chapa etq-${d.tipo}`}>{oferta(d)}</span><SeloSituacao s={s} motivo={d.motivoFim} />{d.canal.nome}, {faixa(d.inicio, d.fimReal)}{d.acumula ? ', acumula' : ', não acumula'}{d.minimo > 0 && `, compras de ${dinheiro(d.minimo)}`}{campanha && `, campanha do canal com −${enxuto(d.bonusBp)} de comissão`}</span>}>
        {s === 'rascunho' && <Botao tipo="perigo" disabled={ocupado} onClick={() => setJanela('excluir')}>Excluir</Botao>}
        <Botao disabled={ocupado} onClick={() => agir('/duplicar', 'POST', 'Cópia em rascunho', undefined, (x) => ir(`/promocoes/${x.id}`))}>Duplicar</Botao>
        {s === 'agendada' && !campanha && <Botao disabled={ocupado} onClick={() => agir('/despublicar', 'POST', 'De volta a rascunho')}>Despublicar</Botao>}
        {(s === 'rascunho' || s === 'agendada') && !campanha && <Botao onClick={() => setJanela('editar')}>Editar</Botao>}
        {s === 'ativa' && !campanha && <Botao onClick={() => { setFim(d.fim); setJanela('fim') }}>Mudar o fim</Botao>}
        {s === 'ativa' && <Botao tipo="perigo" onClick={() => setJanela('encerrar')}>Encerrar</Botao>}
        {s === 'rascunho' && <Botao tipo="primario" disabled={ocupado} onClick={() => agir('/publicar', 'POST', 'Promoção publicada')}>Publicar</Botao>}
      </Topo>

      {alertas.length > 0 && <div className="grade g2">{alertas.map((c) => <CartaoConflito key={c.chave} c={c} nomes={d.nomes} produtos={produtos} piso={d.canal.pisoBp} aoMudar={() => void r.recarregar()} />)}</div>}

      {res && res.itens.length > 0 && <Desempenho r={res} catalogo={d.catalogo} />}

      <Cartao titulo={plural(dentro.length, 'item', 'itens')} acao={mexe && <Botao pequeno onClick={() => setJanela('lote')}>Incluir itens</Botao>}>
        <Tabela linhas={dentro} chave={(i) => i.id} vazio="Inclua os itens que participam" colunas={[
          { titulo: 'Item', ver: (i) => <span className={i.participa!.saiuEm ? 'mudo' : ''}>{i.nome}<small>{i.sku}, {numero(i.estoque)} em estoque</small></span> },
          { titulo: 'Preço', num: true, ver: (i) => dinheiro(i.base) },
          { titulo: d.tipo === 'leve_pague' ? 'Por unidade' : 'Na promoção', num: true, ver: (i) => <b>{dinheiro(i.avaliacao.unitario)}</b> },
          { titulo: 'Margem', ver: (i) => <Margem valor={i.avaliacao.margemBp} piso={d.canal.pisoBp} /> },
          ...(dentro.some((i) => i.junto) ? [{ titulo: 'Pior caso somado', ver: (i: Item) => i.junto && <span title={i.junto.promocoes.map((x) => d.nomes[x]?.nome).join(' + ')}><Margem valor={i.junto.margemBp} piso={d.canal.pisoBp} /></span> }] : []),
          ...(etiqueta ? [{ titulo: '“De” em 30 dias', ver: (i: Item) => <Anuncio i={i} /> }] : []),
          ...(comCota || s !== 'rascunho' && s !== 'agendada' ? [{ titulo: 'Vendidas', num: true, ver: (i: Item) => <>{numero(i.participa!.vendidas)}{i.participa!.cota !== null && ` de ${numero(i.participa!.cota)}`}</> }] : []),
          { titulo: '', ver: (i) => i.participa!.saiuEm ? <Selo>{i.participa!.motivoSaida === 'estoque' ? 'Esgotou' : 'Saiu'} {diaCurto(i.participa!.saiuEm)}</Selo>
            : s !== 'encerrada' && <Botao pequeno tipo="fantasma" disabled={ocupado} onClick={() => agir('/itens/tirar', 'POST', 'Item fora da promoção', { produtos: [i.id] })}>Tirar</Botao> },
        ]} />
      </Cartao>

      {janela === 'editar' && <Formulario promo={d} aoFechar={() => setJanela(null)} aoGravar={() => void r.recarregar()} />}
      {janela === 'lote' && <Lote d={d} aoFechar={() => setJanela(null)} aoGravar={() => { setJanela(null); void r.recarregar() }} />}
      {janela === 'fim' && <Dialogo titulo="Mudar o fim" aoFechar={() => setJanela(null)} pe={<><Botao onClick={() => setJanela(null)}>Cancelar</Botao><Botao tipo="primario" disabled={ocupado} onClick={() => agir('/fim', 'PUT', 'Fim alterado', { fim })}>Salvar</Botao></>}>
        <Campo rotulo="Último dia">{(x) => <input id={x} type="date" min={d.hoje} value={fim} onChange={(e) => setFim(e.target.value)} />}</Campo>
      </Dialogo>}
      {janela === 'encerrar' && <Dialogo titulo="Encerrar agora?" aoFechar={() => setJanela(null)} pe={<><Botao onClick={() => setJanela(null)}>Cancelar</Botao><Botao tipo="primario" disabled={ocupado} onClick={() => agir('/encerrar', 'POST', 'Promoção encerrada')}>Encerrar</Botao></>}><p>O preço volta ao normal e a promoção não reabre.</p></Dialogo>}
      {janela === 'excluir' && <Dialogo titulo="Excluir o rascunho?" aoFechar={() => setJanela(null)} pe={<><Botao onClick={() => setJanela(null)}>Cancelar</Botao><Botao tipo="primario" disabled={ocupado} onClick={() => agir('', 'DELETE', 'Rascunho excluído', undefined, () => ir('/promocoes'))}>Excluir</Botao></>}><p>{d.nome}, com {plural(dentro.length, 'item', 'itens')}.</p></Dialogo>}
    </>
  )
}

/** O desconto que se pode anunciar, contra o que a conta sobre o preço cheio diria. */
export function Anuncio({ i }: { i: Pick<Item, 'de' | 'descontoReal' | 'base'> & { avaliacao: Avaliacao } }) {
  if (!i.de) return <span className="mudo">Sem histórico</span>
  const aparente = Math.floor(((i.base - i.avaliacao.unitario) * 10_000) / i.base)
  if (i.descontoReal === null) return <span className="tom-aviso">Sem “de”<small>já custou {dinheiro(i.de.preco)} em {diaCurto(i.de.dia)}</small></span>
  return <span className="num">{dinheiro(i.de.preco)} <b>−{bp(i.descontoReal, 0)}</b>{i.de.preco < i.base && <small>e não −{bp(aparente, 0)}</small>}</span>
}

function Desempenho({ r, catalogo }: { r: Resultado; catalogo: Item[] }) {
  const razao = r.esperado.qtd > 0 ? r.real.qtd / r.esperado.qtd : null
  const lucro = r.real.lucro - r.esperado.lucro
  const semBase = r.semBase > 0 && `${plural(r.semBase, 'item', 'itens')} sem histórico, fora da conta`
  if (razao === null) return <Cartao titulo="Resultado"><p className="mudo">Sem dias anteriores suficientes para comparar.</p></Cartao>
  return (
    <>
      <Numeros itens={[
        { rotulo: 'Unidades', valor: numero(r.real.qtd), nota: `${numero(r.esperado.qtd)} esperadas (${razao.toFixed(1).replace('.', ',')}×)` },
        { rotulo: 'Receita', valor: dinheiro(r.real.receita), nota: `${dinheiro(r.esperado.receita)} esperados` },
        { rotulo: 'Lucro', valor: dinheiro(r.real.lucro), nota: `${dinheiro(r.esperado.lucro)} esperados` },
        { rotulo: 'Lucro a mais', valor: <span className={lucro < 0 ? 'tom-ruim' : 'tom-bom'}>{comSinal(lucro)}</span>, nota: r.esperado.lucro > 0 ? `${lucro < 0 ? '−' : '+'}${pct(Math.abs(lucro) / r.esperado.lucro, 0)} sobre o esperado` : undefined },
      ]} />
      <div className="grade g2">
        <Cartao titulo="Unidades por dia" acao={semBase ? <span className="mudo">{semBase}</span> : undefined}>
          <Linhas rotulos={r.serie.map((x) => diaCurto(x.dia))} formato={numero} series={[{ nome: 'Vendido', valores: r.serie.map((x) => x.real) }, { nome: 'Esperado', valores: r.serie.map((x) => x.esperado), tracejada: true, cor: 'var(--mudo)' }]} />
        </Cartao>
        <Cartao titulo="Por item"><Tabela linhas={[...r.itens].sort((a, b) => dif(a) - dif(b))} chave={(i) => i.produtoId} colunas={[
          { titulo: 'Item', ver: (i) => catalogo.find((c) => c.id === i.produtoId)?.nome },
          { titulo: 'Vendido', num: true, ver: (i) => numero(i.real.qtd) },
          { titulo: 'Esperado', num: true, ver: (i) => (i.esperado ? numero(i.esperado.qtd) : <span className="mudo">Sem base</span>) },
          { titulo: 'Lucro a mais', num: true, ver: (i) => i.esperado && <span className={dif(i) < 0 ? 'tom-ruim' : 'tom-bom'}>{comSinal(dif(i))}</span> },
        ]} /></Cartao>
      </div>
    </>
  )
}
const dif = (i: Resultado['itens'][number]) => (i.esperado ? i.real.lucro - i.esperado.lucro : 0)
