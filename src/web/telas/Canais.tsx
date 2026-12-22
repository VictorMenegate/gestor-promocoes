import { useState } from 'react'
import { precoMinimo } from '../../core/margem.ts'
import { gravar, plural, type Canal } from '../comum.tsx'
import { useDados } from '../kit/api.ts'
import { centavos, dinheiro } from '../kit/formato.ts'
import { avisar, Botao, Campo, Cartao, Estado, Topo } from '../kit/ui.tsx'

export function Canais() {
  const r = useDados<Canal[]>('/api/canais')
  return (
    <>
      <Topo titulo="Canais" sub="Taxas e margem mínima de cada um" />
      <Estado {...r}><div className="grade g2">{r.dados?.map((c) => <Ficha key={JSON.stringify(c)} c={c} aoGravar={() => void r.recarregar()} />)}</div></Estado>
    </>
  )
}

const texto = (v: number) => String(v / 100).replace('.', ',')
function Ficha({ c, aoGravar }: { c: Canal; aoGravar: () => void }) {
  const inicial = { comissaoBp: texto(c.comissaoBp), impostoBp: texto(c.impostoBp), tarifa: texto(c.tarifa), pisoBp: texto(c.pisoBp) }
  const [f, setF] = useState(inicial)
  const [ocupado, setOcupado] = useState(false)
  // Percentual com duas casas vira pontos-base pela mesma conta de reais para centavos.
  const v = { comissaoBp: centavos(f.comissaoBp), impostoBp: centavos(f.impostoBp), tarifa: centavos(f.tarifa), pisoBp: centavos(f.pisoBp) }
  const valido = Object.values(v).every((x) => x !== null && x >= 0)
  const igual = JSON.stringify(f) === JSON.stringify(inicial)
  const minimo = valido ? precoMinimo(5000, v as Canal) : null
  const salvar = async () => {
    if (!valido) return avisar('Confira os valores', 'ruim')
    setOcupado(true)
    const ok = await gravar<{ furos: number }>(`/api/canais/${c.id}`, 'PUT', v, (r) => (r.furos ? `Salvo. ${plural(r.furos, 'combinação', 'combinações')} abaixo do piso` : 'Salvo'))
    setOcupado(false)
    if (ok) aoGravar()
  }
  const campo = (k: keyof typeof f, rotulo: string) => <Campo rotulo={rotulo}>{(id) => <input id={id} inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}</Campo>
  return (
    <Cartao titulo={c.nome} acao={<Botao pequeno tipo="primario" disabled={igual || ocupado} onClick={salvar}>Salvar</Botao>}>
      <div className="ficha">{campo('comissaoBp', 'Comissão (%)')}{campo('impostoBp', 'Imposto (%)')}{campo('tarifa', 'Tarifa (R$/un.)')}{campo('pisoBp', 'Margem mínima (%)')}</div>
      <p className="mudo rodape">{minimo === null ? 'As taxas e o piso comem o preço inteiro' : `Um custo de R$ 50,00 sai por no mínimo ${dinheiro(minimo)}`}</p>
    </Cartao>
  )
}
