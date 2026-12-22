import { useState } from 'react'
import { avaliarItem } from '../../core/participacao.ts'
import { ofertaDe, type Promocao } from '../../core/tipos.ts'
import { gravar, Margem, plural } from '../comum.tsx'
import { centavos, dinheiro } from '../kit/formato.ts'
import { avisar, Botao, Dialogo } from '../kit/ui.tsx'
import type { Detalhe, Item } from './Promocao.tsx'

const reais = (c: number) => (c / 100).toFixed(2).replace('.', ',')
interface Recusado { nome: string; motivo: string; minimo: number | null }

/** Escolha em lote com a margem calculada enquanto se digita, pelo mesmo código da API. */
export function Lote({ d, aoFechar, aoGravar }: { d: Detalhe; aoFechar: () => void; aoGravar: () => void }) {
  const fora = d.catalogo.filter((i) => !i.participa)
  const [marcados, setMarcados] = useState<Set<number>>(new Set())
  const [precos, setPrecos] = useState<Record<number, string>>({})
  const [cota, setCota] = useState('')
  const [busca, setBusca] = useState('')
  const [cat, setCat] = useState('')
  const [corte, setCorte] = useState('15')
  const [recusados, setRecusados] = useState<Recusado[]>([])
  const [ocupado, setOcupado] = useState(false)
  const fixo = d.tipo === 'fixo'
  const precoDe = (i: Item) => (fixo ? centavos(precos[i.id] ?? '') : null)
  const avaliar = (i: Item) => avaliarItem(ofertaDe({ ...d, itens: [] } as Promocao, { produtoId: i.id, preco: precoDe(i), cota: null, vendidas: 0, entrouEm: null, saiuEm: null, motivoSaida: null }), i.base, i.custo, d.canal)
  const visiveis = fora.filter((i) => (!cat || i.categoria === cat) && `${i.nome} ${i.sku}`.toLowerCase().includes(busca.trim().toLowerCase()))
  const passam = visiveis.filter((i) => !avaliar(i).recusa)
  const escolhidos = fora.filter((i) => marcados.has(i.id))
  const bons = escolhidos.filter((i) => !avaliar(i).recusa)
  const alternar = (id: number) => setMarcados((m) => { const n = new Set(m); if (!n.delete(id)) n.add(id); return n })
  const preencher = () => {
    const c = Number(corte.replace(',', '.'))
    if (!(c > 0 && c < 100)) return avisar('Percentual inválido', 'ruim')
    setPrecos({ ...precos, ...Object.fromEntries(visiveis.map((i) => [i.id, reais(Math.round(i.base * (1 - c / 100)))])) })
  }
  const enviar = async () => {
    if (cota.trim() && !/^[1-9]\d*$/.test(cota.trim())) return avisar('Limite inválido', 'ruim')
    setOcupado(true)
    const r = await gravar<{ aceitos: number; recusados: Recusado[] }>(`/api/promocoes/${d.id}/itens`, 'POST',
      { itens: bons.map((i) => ({ produtoId: i.id, preco: precoDe(i), cota: cota.trim() ? Number(cota) : null })) }, (x) => `${plural(x.aceitos, 'item incluído', 'itens incluídos')}`)
    setOcupado(false)
    if (!r) return
    if (r.r.recusados.length) setRecusados(r.r.recusados)
    else aoGravar()
  }
  if (recusados.length) return (
    <Dialogo titulo="Ficaram de fora" aoFechar={aoGravar} pe={<Botao tipo="primario" onClick={aoGravar}>Fechar</Botao>}>
      <ul className="saidas">{recusados.map((x) => <li key={x.nome}><b>{x.nome}</b><span>{x.motivo}{x.minimo !== null && `, mínimo ${dinheiro(x.minimo)}`}</span></li>)}</ul>
    </Dialogo>
  )
  const reprovados = escolhidos.length - bons.length
  return (
    <Dialogo largo titulo={`Incluir em ${d.nome}`} aoFechar={aoFechar} pe={<>
      <span className="cresce mudo">{plural(escolhidos.length, 'marcado', 'marcados')}{reprovados > 0 && <>, <b className="tom-ruim">{plural(reprovados, 'recusado', 'recusados')}</b></>}</span>
      <Botao tipo="primario" disabled={!bons.length || ocupado} onClick={enviar}>Incluir {bons.length || ''}</Botao>
    </>}>
      <div className="linha-flex">
        <input className="cresce" aria-label="Buscar" placeholder="Buscar item" value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select aria-label="Categoria" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Todas</option>{[...new Set(fora.map((i) => i.categoria))].map((c) => <option key={c}>{c}</option>)}</select>
        <input className="curto" aria-label="Limite por item" placeholder="Limite" inputMode="numeric" value={cota} onChange={(e) => setCota(e.target.value)} />
        {fixo && <span className="linha-flex"><input className="curto" aria-label="Desconto para preencher" inputMode="decimal" value={corte} onChange={(e) => setCorte(e.target.value)} />%<Botao pequeno onClick={preencher}>Preencher preços</Botao></span>}
        <Botao pequeno disabled={!passam.length} onClick={() => setMarcados(new Set([...marcados, ...passam.map((i) => i.id)]))}>Marcar os que passam</Botao>
      </div>
      <div className="rolagem quadro lote"><table>
        <thead><tr><th /><th>Item</th><th className="num">Preço</th><th className="num">Promoção</th><th>Margem</th><th className="num">Mínimo</th></tr></thead>
        <tbody>{visiveis.map((i) => {
          const a = avaliar(i)
          const vazio = fixo && precoDe(i) === null
          return (
            <tr key={i.id} className={marcados.has(i.id) ? 'marcado' : ''}>
              <td><input type="checkbox" aria-label={i.nome} checked={marcados.has(i.id)} onChange={() => alternar(i.id)} /></td>
              <td>{i.nome}<small>{i.categoria}, {i.estoque} em estoque</small></td>
              <td className="num">{dinheiro(i.base)}</td>
              <td className="num">{fixo ? <input className="curto num" aria-label={`Preço de ${i.nome}`} inputMode="decimal" value={precos[i.id] ?? ''} onChange={(e) => setPrecos({ ...precos, [i.id]: e.target.value })} /> : dinheiro(a.unitario)}</td>
              <td>{vazio ? '' : <><Margem valor={a.margemBp} piso={d.canal.pisoBp} />{a.recusa && a.recusa !== 'Abaixo do piso' && <small className="tom-ruim">{a.recusa}</small>}</>}</td>
              <td className="num mudo">{a.minimo === null ? '' : dinheiro(a.minimo)}</td>
            </tr>
          )
        })}</tbody>
      </table>{!visiveis.length && <div className="vazio">Nenhum item</div>}</div>
    </Dialogo>
  )
}
