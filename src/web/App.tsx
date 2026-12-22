import { useEffect } from 'react'
import { useDados } from './kit/api.ts'
import { useRota } from './kit/rota.ts'
import { Casca, Vazio } from './kit/ui.tsx'
import { ouvirMudanca } from './comum.tsx'
import { Canais } from './telas/Canais.tsx'
import { Convite, Convites } from './telas/Convites.tsx'
import { Linha } from './telas/Linha.tsx'
import { Preco, Precos } from './telas/Precos.tsx'
import { Promocao } from './telas/Promocao.tsx'
import { Promocoes } from './telas/Promocoes.tsx'
import { Simular } from './telas/Simular.tsx'

function Tela() {
  const { partes: [a, b, c], caminho } = useRota()
  if (!a) return <Linha />
  if (a === 'promocoes') return b ? <Promocao key={b} id={b} /> : <Promocoes />
  if (a === 'convites') return b ? <Convite key={b} id={b} /> : <Convites />
  if (a === 'precos') return b && c ? <Preco key={caminho} canal={b} produto={c} /> : <Precos canal={Number(b ?? 1)} />
  if (a === 'simular') return <Simular />
  if (a === 'canais') return <Canais />
  return <Vazio>Página não encontrada</Vazio>
}

export function App() {
  const { dados, recarregar } = useDados<{ furos: number; convites: number }>('/api/avisos')
  useEffect(() => ouvirMudanca(() => void recarregar()), [recarregar])
  return (
    <Casca nome="Gestor de Promoções" itens={[
      { para: '/', rotulo: 'Agenda', conta: dados?.furos }, { para: '/promocoes', rotulo: 'Promoções' },
      { para: '/convites', rotulo: 'Convites', conta: dados?.convites }, { para: '/precos', rotulo: 'Preços' },
      { para: '/simular', rotulo: 'Simular venda' }, { para: '/canais', rotulo: 'Canais' },
    ]}><Tela /></Casca>
  )
}
