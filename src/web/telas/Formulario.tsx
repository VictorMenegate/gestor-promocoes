import { useState } from 'react'
import { diaDe, somar } from '../../core/datas.ts'
import type { Tipo } from '../../core/tipos.ts'
import { gravar, Segmentos, TIPOS, type Canal, type Resumo } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { centavos } from '../kit/formato.ts'
import { ir } from '../kit/rota.ts'
import { avisar, Botao, Campo, Dialogo } from '../kit/ui.tsx'

const texto = (bp: number) => String(bp / 100).replace('.', ',')

/** Cria ou edita as condições; os itens entram depois, na tela da promoção. */
export function Formulario(p: { promo?: Resumo; aoFechar: () => void; aoGravar?: () => void }) {
  const hoje = diaDe(new Date())
  const o = p.promo
  const canais = useDados<Canal[]>('/api/canais')
  const [f, setF] = useState({
    nome: o?.nome ?? '', canalId: o?.canalId ?? 1, tipo: o?.tipo ?? ('percentual' as Tipo),
    desconto: o?.descontoBp ? texto(o.descontoBp) : '10', leve: String(o && o.leve > 1 ? o.leve : 3), pague: String(o && o.leve > 1 ? o.pague : 2),
    codigo: o?.codigo ?? '', minimo: o?.minimo ? texto(o.minimo) : '', inicio: o?.inicio ?? somar(hoje, 1), fim: o?.fim ?? somar(hoje, 7),
    acumula: o?.acumula ?? false, reserva: o?.reserva == null ? '' : String(o.reserva),
  })
  const [ocupado, setOcupado] = useState(false)
  const mudar = (v: Partial<typeof f>) => setF({ ...f, ...v })
  const travado = !!o?.itens
  const salvar = async () => {
    const descontoBp = Math.round(Number(f.desconto.replace(',', '.')) * 100)
    const minimo = f.minimo.trim() ? centavos(f.minimo) : 0
    if (!f.nome.trim()) return avisar('Informe o nome', 'ruim')
    if ((f.tipo === 'percentual' || f.tipo === 'cupom') && !(descontoBp >= 1 && descontoBp <= 9000)) return avisar('Desconto entre 0,01% e 90%', 'ruim')
    if (minimo === null) return avisar('Compra mínima inválida', 'ruim')
    if (f.reserva.trim() && !/^\d+$/.test(f.reserva.trim())) return avisar('Estoque inválido', 'ruim')
    const corpo = {
      nome: f.nome, canalId: f.canalId, tipo: f.tipo, inicio: f.inicio, fim: f.fim, acumula: f.acumula, reserva: f.reserva.trim() ? Number(f.reserva) : null,
      ...(f.tipo === 'percentual' || f.tipo === 'cupom' ? { descontoBp } : {}),
      ...(f.tipo === 'leve_pague' ? { leve: Number(f.leve), pague: Number(f.pague) } : {}),
      ...(f.tipo === 'cupom' ? { codigo: f.codigo, minimo } : {}),
    }
    setOcupado(true)
    const r = await gravar<{ id: number }>(o ? `/api/promocoes/${o.id}` : '/api/promocoes', o ? 'PUT' : 'POST', corpo, o ? 'Promoção atualizada' : 'Rascunho criado')
    setOcupado(false)
    if (!r) return
    p.aoFechar()
    if (o) p.aoGravar?.()
    else ir(`/promocoes/${r.r.id}`)
  }
  return (
    <Dialogo titulo={o ? 'Editar promoção' : 'Nova promoção'} aoFechar={p.aoFechar} pe={<><Botao onClick={p.aoFechar}>Cancelar</Botao><Botao tipo="primario" disabled={ocupado} onClick={salvar}>{o ? 'Salvar' : 'Criar rascunho'}</Botao></>}>
      <Segmentos<Tipo> rotulo="Tipo" travado={travado} atual={f.tipo} aoTrocar={(tipo) => mudar({ tipo })} itens={Object.entries(TIPOS).map(([id, rotulo]) => ({ id: id as Tipo, rotulo }))} />
      <div className="grade g3">
        <Campo rotulo="Nome">{(id) => <input id={id} autoFocus maxLength={60} value={f.nome} onChange={(e) => mudar({ nome: e.target.value })} />}</Campo>
        <Campo rotulo="Canal">{(id) => <select id={id} disabled={travado} value={f.canalId} onChange={(e) => mudar({ canalId: Number(e.target.value) })}>{canais.dados?.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>}</Campo>
        {f.tipo === 'cupom' && <Campo rotulo="Código">{(id) => <input id={id} value={f.codigo} onChange={(e) => mudar({ codigo: e.target.value.toUpperCase() })} />}</Campo>}
        {(f.tipo === 'percentual' || f.tipo === 'cupom') && <Campo rotulo="Desconto (%)">{(id) => <input id={id} inputMode="decimal" value={f.desconto} onChange={(e) => mudar({ desconto: e.target.value })} />}</Campo>}
        {f.tipo === 'cupom' && <Campo rotulo="Compra mínima (R$)">{(id) => <input id={id} inputMode="decimal" placeholder="Sem mínimo" value={f.minimo} onChange={(e) => mudar({ minimo: e.target.value })} />}</Campo>}
        {f.tipo === 'leve_pague' && <>
          <Campo rotulo="Leve">{(id) => <input id={id} type="number" min={2} value={f.leve} onChange={(e) => mudar({ leve: e.target.value })} />}</Campo>
          <Campo rotulo="Pague">{(id) => <input id={id} type="number" min={1} value={f.pague} onChange={(e) => mudar({ pague: e.target.value })} />}</Campo>
        </>}
        <Campo rotulo="Início">{(id) => <input id={id} type="date" min={hoje} value={f.inicio} onChange={(e) => mudar({ inicio: e.target.value })} />}</Campo>
        <Campo rotulo="Fim">{(id) => <input id={id} type="date" min={f.inicio} value={f.fim} onChange={(e) => mudar({ fim: e.target.value })} />}</Campo>
        <Campo rotulo="Sai com estoque em">{(id) => <input id={id} inputMode="numeric" placeholder="0" value={f.reserva} onChange={(e) => mudar({ reserva: e.target.value })} />}</Campo>
      </div>
      <label className="linha-flex"><input type="checkbox" checked={f.acumula} onChange={(e) => mudar({ acumula: e.target.checked })} />Acumula com outras promoções</label>
    </Dialogo>
  )
}
