import { useState } from 'react'
import type { Medida } from '../../core/resultado.ts'
import type { Situacao } from '../../core/tipos.ts'
import { faixa, oferta, SeloSituacao, type Resumo } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { dinheiro, numero } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { Abas, Botao, Cartao, Estado, Tabela, Topo } from '../kit/ui.tsx'
import { Formulario } from './Formulario.tsx'

type Linha = Resumo & { canal: string; resultado: { real: Medida; esperado: Medida } | null }
type Aba = 'todas' | Situacao
export const comSinal = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${dinheiro(Math.abs(v))}`

export function Promocoes() {
  const r = useDados<Linha[]>('/api/promocoes')
  const [aba, setAba] = useState<Aba>('todas')
  const [novo, setNovo] = useState(false)
  const todas = r.dados ?? []
  const n = (s: Situacao) => todas.filter((p) => p.situacao === s).length
  return (
    <>
      <Topo titulo="Promoções"><Botao tipo="primario" onClick={() => setNovo(true)}>Nova promoção</Botao></Topo>
      <Abas<Aba> atual={aba} aoTrocar={setAba} itens={[
        { id: 'todas', rotulo: 'Todas', conta: todas.length }, { id: 'ativa', rotulo: 'No ar', conta: n('ativa') }, { id: 'agendada', rotulo: 'Agendadas', conta: n('agendada') },
        { id: 'rascunho', rotulo: 'Rascunhos', conta: n('rascunho') }, { id: 'encerrada', rotulo: 'Encerradas', conta: n('encerrada') },
      ]} />
      <Estado {...r}><Cartao><Tabela linhas={todas.filter((p) => aba === 'todas' || p.situacao === aba)} chave={(p) => p.id} aoAbrir={(p) => ir(`/promocoes/${p.id}`)} colunas={[
        { titulo: 'Promoção', ver: (p) => <>{p.nome}<small>{p.canal}</small></> },
        { titulo: 'Oferta', ver: (p) => <span className={`chapa etq-${p.tipo}`}>{oferta(p)}</span> },
        { titulo: 'Período', ver: (p) => <span className="num">{faixa(p.inicio, p.fimReal)}</span> },
        { titulo: 'Situação', ver: (p) => <SeloSituacao s={p.situacao} motivo={p.motivoFim} /> },
        { titulo: 'Itens', num: true, ver: (p) => p.itens },
        { titulo: 'Vendas × esperado', num: true, ver: (p) => p.resultado ? <>{numero(p.resultado.real.qtd)}<small>{numero(p.resultado.esperado.qtd)} un. esperadas</small></> : <span className="mudo">Sem dados</span> },
        { titulo: 'Lucro a mais', num: true, ver: (p) => { const d = p.resultado && p.resultado.real.lucro - p.resultado.esperado.lucro; return d === null ? '' : <b className={d < 0 ? 'tom-ruim' : 'tom-bom'}>{comSinal(d)}</b> } },
      ]} /></Cartao></Estado>
      {novo && <Formulario aoFechar={() => setNovo(false)} />}
    </>
  )
}
