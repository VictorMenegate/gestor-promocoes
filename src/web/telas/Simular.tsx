import { useEffect, useState } from 'react'
import type { Combinacao } from '../../core/cotacao.ts'
import type { Conta } from '../../core/margem.ts'
import type { Produto } from '../../core/tipos.ts'
import { bp, gravar, Margem, plural, Segmentos, type Canal } from '../comum.tsx'
import { useDados, api } from '../kit/api.ts'
import { dinheiro } from '../kit/formato.ts'
import { Botao, Campo, Cartao, Estado, Selo, Tabela, Topo } from '../kit/ui.tsx'

interface Cotacao {
  canal: Canal; produto: Produto; base: number; qtd: number; cupom: string | null; avisoCupom: string | null; cupons: string[]
  vence: Combinacao; de: number | null; descontoReal: number | null; opcoes: (Combinacao & { nomes: string[]; conta: Conta })[]
}

export function Simular() {
  const canais = useDados<Canal[]>('/api/canais')
  const [canal, setCanal] = useState(1)
  const produtos = useDados<Produto[]>(`/api/precos/${canal}`)
  const [produto, setProduto] = useState<number | null>(null)
  const [qtd, setQtd] = useState(4)
  const [cupom, setCupom] = useState('CAFE10')
  const [q, setQ] = useState<Cotacao>()
  const [erro, setErro] = useState<string>()
  const [vez, setVez] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const id = produto ?? produtos.dados?.find((p) => p.categoria === 'Grãos')?.id ?? null
  const corpo = { canalId: canal, produtoId: id, qtd, cupom: cupom.trim() || null }
  useEffect(() => {
    if (id === null) return
    let vale = true
    api<Cotacao>('/api/cotacao', 'POST', { canalId: canal, produtoId: id, qtd, cupom: cupom.trim() || null })
      .then((r) => { if (vale) { setQ(r); setErro(undefined) } }, (e: Error) => { if (vale) setErro(e.message) })
    return () => { vale = false }
  }, [canal, id, qtd, cupom, vez])
  const vender = async () => {
    setOcupado(true)
    await gravar<{ total: number; saiuDe: string[] }>('/api/vendas', 'POST', corpo, (r) => `Venda de ${dinheiro(r.total)}${r.saiuDe.length ? `. O item saiu de ${r.saiuDe.join(', ')}` : ''}`)
    setOcupado(false)
    setVez(vez + 1)
  }
  return (
    <>
      <Topo titulo="Simular venda" />
      <Segmentos rotulo="Canal" atual={canal} aoTrocar={(c) => { setCanal(c); setCupom('') }} itens={(canais.dados ?? []).map((c) => ({ id: c.id, rotulo: c.nome }))} />
      <div className="simular">
        <Cartao>
          <div className="grade">
            <Campo rotulo="Produto">{(x) => <select id={x} value={id ?? ''} onChange={(e) => setProduto(Number(e.target.value))}>{produtos.dados?.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select>}</Campo>
            <Campo rotulo="Quantidade">{(x) => <input id={x} type="number" min={1} max={999} value={qtd} onChange={(e) => setQtd(Math.max(1, Math.min(999, Math.floor(Number(e.target.value)) || 1)))} />}</Campo>
            <Campo rotulo="Cupom">{(x) => <input id={x} value={cupom} maxLength={20} onChange={(e) => setCupom(e.target.value.toUpperCase())} />}</Campo>
            {q?.cupons.filter((c) => c !== q.cupom).map((c) => <Botao pequeno key={c} onClick={() => setCupom(c)}>Usar {c}</Botao>)}
          </div>
        </Cartao>
        <Estado carregando={!q} erro={erro}>{q && <div className="gondola">
          <div className="placa">
            <span>{q.produto.nome}</span>
            {q.de !== null && <s>{dinheiro(q.de)}</s>}
            <strong>{dinheiro(Math.round(q.vence.total / q.qtd))}</strong>
            <small>{q.descontoReal !== null ? `etiqueta ${dinheiro(q.vence.etiqueta)}, −${bp(q.descontoReal, 0)} sobre o menor de 30 dias` : 'por unidade'}</small>
          </div>
          <div className="caixa">
            <div><span>{plural(q.qtd, 'unidade', 'unidades')}{q.vence.pagas < q.qtd && `, paga ${q.vence.pagas}`}</span><b>{dinheiro(q.vence.total)}</b></div>
            <div><span>Sem promoção</span><span>{dinheiro(q.base * q.qtd)}</span></div>
            {q.avisoCupom && <p className="tom-aviso">{q.avisoCupom}</p>}
            <Botao tipo="primario" disabled={ocupado || q.produto.estoque < q.qtd} onClick={vender}>Registrar venda</Botao>
            <small className="mudo">{q.produto.estoque} em estoque</small>
          </div>
        </div>}</Estado>
      </div>
      {q && !erro && <Cartao titulo="Combinações possíveis"><Tabela linhas={q.opcoes} chave={(o) => o.ofertas.join('+') || 'cheio'} colunas={[
        { titulo: 'Vale', ver: (o) => <>{o.nomes.join(' + ') || 'Preço cheio'} {o === q.opcoes[0] && <Selo tom="bom">Aplicada</Selo>}</> },
        { titulo: 'Total', num: true, ver: (o) => dinheiro(o.total) },
        { titulo: 'Lucro', num: true, ver: (o) => <span className={o.conta.lucro < 0 ? 'tom-ruim' : ''}>{dinheiro(o.conta.lucro)}</span> },
        { titulo: 'Margem', ver: (o) => <Margem valor={o.conta.margemBp} piso={q.canal.pisoBp} /> },
      ]} /></Cartao>}
    </>
  )
}
