import { useState } from 'react'
import { distancia } from '../../core/datas.ts'
import { avaliarConvite, type Avaliacao } from '../../core/participacao.ts'
import { diaCurto, enxuto, faixa, gravar, Margem, plural, type Canal } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { centavos, dinheiro } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { avisar, Botao, Cartao, Estado, Selo, Tabela, Topo } from '../kit/ui.tsx'

type EstadoConvite = 'aberto' | 'respondido' | 'vencido'
interface Base { id: number; nome: string; inicio: string; fim: string; prazo: string; bonusBp: number; respondidoEm: string | null; promocaoId: number | null; estado: EstadoConvite }
interface Resumo extends Base { canal: string; itens: number; pendentes: number; aceitos: number; recusados: number }
interface Item { produtoId: number; nome: string; sku: string; custo: number; teto: number; base: number | null; decisao: 'pendente' | 'aceito' | 'recusado'; preco: number | null; avaliacao: Avaliacao; de: number | null; descontoReal: number | null }
interface Detalhe extends Base { canal: Canal; hoje: string; itens: Item[] }
const TOM = { aberto: 'destaque', respondido: 'bom', vencido: 'neutro' } as const
const NOME = { aberto: 'Aberto', respondido: 'Respondido', vencido: 'Vencido' }

export function Convites() {
  const r = useDados<Resumo[]>('/api/convites')
  return (
    <>
      <Topo titulo="Convites" />
      <Estado {...r}><Cartao><Tabela linhas={[...(r.dados ?? [])].sort((a, b) => Number(b.estado === 'aberto') - Number(a.estado === 'aberto') || a.prazo.localeCompare(b.prazo))} chave={(c) => c.id} aoAbrir={(c) => ir(`/convites/${c.id}`)} vazio="Nenhum convite" colunas={[
        { titulo: 'Campanha', ver: (c) => <>{c.nome}<small>{c.canal}</small></> },
        { titulo: 'Período', ver: (c) => <span className="num">{faixa(c.inicio, c.fim)}</span> },
        { titulo: 'Responder até', ver: (c) => diaCurto(c.prazo) },
        { titulo: 'Comissão', num: true, ver: (c) => (c.bonusBp ? `−${enxuto(c.bonusBp)}` : 'Normal') },
        { titulo: 'Decididos', num: true, ver: (c) => <>{c.itens - c.pendentes} de {c.itens}{c.aceitos > 0 && <small>{plural(c.aceitos, 'aceito', 'aceitos')}</small>}</> },
        { titulo: '', ver: (c) => <Selo tom={TOM[c.estado]}>{NOME[c.estado]}</Selo> },
      ]} /></Cartao></Estado>
    </>
  )
}

export function Convite({ id }: { id: string }) {
  const r = useDados<Detalhe>(`/api/convites/${id}`)
  const [textos, setTextos] = useState<Record<number, string>>({})
  const [ocupado, setOcupado] = useState(false)
  const d = r.dados
  if (!d) return <Estado {...r}>{null}</Estado>
  const aberto = d.estado === 'aberto'
  const texto = (i: Item) => textos[i.produtoId] ?? ((i.preco ?? i.teto) / 100).toFixed(2).replace('.', ',')
  const preco = (i: Item) => centavos(texto(i))
  const avaliar = (i: Item) => { const p = preco(i); return p === null || p <= 0 ? null : avaliarConvite(i, p, d.bonusBp, i.base, i.custo, d.canal) }
  const decidir = async (itens: unknown[], ok?: string) => {
    setOcupado(true)
    if (await gravar(`/api/convites/${id}/itens`, 'PUT', { itens }, ok)) await r.recarregar()
    setOcupado(false)
  }
  const aceitar = (i: Item) => { const p = preco(i); if (!p) return avisar('Preço inválido', 'ruim'); void decidir([{ produtoId: i.produtoId, decisao: 'aceito', preco: p }]) }
  const pendentes = d.itens.filter((i) => i.decisao === 'pendente')
  const passam = pendentes.filter((i) => avaliar(i)?.recusa === null)
  const aceitos = d.itens.filter((i) => i.decisao === 'aceito').length
  const enviar = async () => {
    setOcupado(true)
    const x = await gravar<{ promocaoId: number | null }>(`/api/convites/${id}/enviar`, 'POST', undefined, 'Resposta enviada')
    setOcupado(false)
    if (x?.r.promocaoId) ir(`/promocoes/${x.r.promocaoId}`)
    else if (x) void r.recarregar()
  }
  const falta = distancia(d.hoje, d.prazo)
  return (
    <>
      <Topo titulo={d.nome} sub={<span className="linha-flex"><Selo tom={TOM[d.estado]}>{NOME[d.estado]}</Selo>{d.canal.nome}, {faixa(d.inicio, d.fim)}{d.bonusBp > 0 && `, −${enxuto(d.bonusBp)} de comissão`}, piso {enxuto(d.canal.pisoBp)}{aberto && <b className={falta <= 2 ? 'tom-aviso' : ''}>{falta === 0 ? 'responder hoje' : `responder em ${plural(falta, 'dia', 'dias')}`}</b>}</span>}>
        {aberto && passam.length > 0 && <Botao disabled={ocupado} onClick={() => decidir(passam.map((i) => ({ produtoId: i.produtoId, decisao: 'aceito', preco: preco(i) })), plural(passam.length, 'item aceito', 'itens aceitos'))}>Aceitar os que passam ({passam.length})</Botao>}
        {aberto && pendentes.length > 0 && !passam.length && <Botao disabled={ocupado} onClick={() => decidir(pendentes.map((i) => ({ produtoId: i.produtoId, decisao: 'recusado' })), 'Restantes recusados')}>Recusar o resto ({pendentes.length})</Botao>}
        {aberto && <Botao tipo="primario" disabled={ocupado || pendentes.length > 0} onClick={enviar}>Enviar resposta</Botao>}
        {d.promocaoId && <Botao onClick={() => ir(`/promocoes/${d.promocaoId}`)}>Ver promoção</Botao>}
      </Topo>
      <Cartao titulo={`${plural(aceitos, 'aceito', 'aceitos')}, ${plural(pendentes.length, 'pendente', 'pendentes')}`}>
        <Tabela linhas={d.itens} chave={(i) => i.produtoId} colunas={[
          { titulo: 'Item', ver: (i) => <>{i.nome}<small>{i.sku}</small></> },
          { titulo: 'Preço', num: true, ver: (i) => (i.base === null ? '' : dinheiro(i.base)) },
          { titulo: 'Teto do canal', num: true, ver: (i) => dinheiro(i.teto) },
          { titulo: 'Seu preço', num: true, ver: (i) => aberto && i.decisao === 'pendente' ? <input className="curto num" aria-label={`Preço de ${i.nome}`} inputMode="decimal" value={texto(i)} onChange={(e) => setTextos({ ...textos, [i.produtoId]: e.target.value })} /> : i.preco === null ? '' : <b>{dinheiro(i.preco)}</b> },
          { titulo: 'Margem', ver: (i) => { const a = avaliar(i); return a && <><Margem valor={a.margemBp} piso={d.canal.pisoBp} />{a.recusa && <small className="tom-ruim">{a.recusa}{a.recusa === 'Abaixo do piso' && a.minimo !== null && `, mínimo ${dinheiro(a.minimo)}`}</small>}</> } },
          { titulo: '', ver: (i) => i.decisao === 'pendente'
            ? aberto && <span className="decisao"><Botao pequeno disabled={ocupado || avaliar(i)?.recusa !== null} onClick={() => aceitar(i)}>Aceitar</Botao><Botao pequeno tipo="fantasma" disabled={ocupado} onClick={() => decidir([{ produtoId: i.produtoId, decisao: 'recusado' }])}>Recusar</Botao></span>
            : <span className="decisao"><Selo tom={i.decisao === 'aceito' ? 'bom' : 'neutro'}>{i.decisao === 'aceito' ? 'Aceito' : 'Recusado'}</Selo>{aberto && <Botao pequeno tipo="fantasma" disabled={ocupado} onClick={() => decidir([{ produtoId: i.produtoId, decisao: 'pendente' }])}>Rever</Botao>}</span> },
        ]} />
      </Cartao>
    </>
  )
}
