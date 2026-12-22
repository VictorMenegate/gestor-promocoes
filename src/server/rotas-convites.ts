import { z } from 'zod'
import { baseNoDia, descontoReal, precoDe } from '../core/historico.ts'
import { avaliarConvite } from '../core/participacao.ts'
import type { Canal, Dia } from '../core/tipos.ts'
import { Dinheiro, idDe, type Meio } from './entrada.ts'
import { ErroDeRegra } from './erros.ts'
import { exigirItens } from './rotas-promocoes.ts'
import { lerCanais, lerCanal, lerHistorico, lerProduto, lerPromocao, lerPromocoes, semFurarPiso } from './repo.ts'

interface Convite { id: number; canalId: number; nome: string; inicio: Dia; fim: Dia; prazo: Dia; bonusBp: number; respondidoEm: Dia | null; promocaoId: number | null }
interface Item { produtoId: number; teto: number; decisao: 'pendente' | 'aceito' | 'recusado'; preco: number | null }
const CONVITE = `SELECT c.id, c.canal_id AS canalId, c.nome, c.inicio, c.fim, c.prazo, c.bonus_bp AS bonusBp, c.respondido_em AS respondidoEm, p.id AS promocaoId
  FROM convite c LEFT JOIN promocao p ON p.convite_id = c.id`

export function rotasConvites({ db, app, hoje }: Meio) {
  const estado = (c: Convite) => (c.respondidoEm ? 'respondido' : hoje() > c.prazo ? 'vencido' : 'aberto')
  const ler = (id: number) => {
    const c = db.get<Convite>(`${CONVITE} WHERE c.id = ?`, id)
    if (!c) throw new ErroDeRegra('Convite não encontrado', 404)
    return c
  }
  const itensDe = (id: number) => db.all<Item>('SELECT produto_id AS produtoId, teto, decisao, preco FROM convite_item WHERE convite_id = ? ORDER BY produto_id', id)
  const exigirAberto = (c: Convite) => {
    if (estado(c) !== 'aberto') throw new ErroDeRegra(c.respondidoEm ? 'Convite já respondido' : 'O prazo de resposta acabou', 409)
  }
  const avaliador = (c: Convite, canal: Canal) => {
    const hist = lerHistorico(db, c.canalId)
    return (i: Item, preco: number) => {
      const prod = lerProduto(db, i.produtoId)
      const base = baseNoDia(hist.get(i.produtoId) ?? [], hoje())
      return { prod, base, avaliacao: avaliarConvite(i, preco, c.bonusBp, base, prod.custo, canal) }
    }
  }

  app.get('/api/convites', (c) => {
    const canais = new Map(lerCanais(db).map((x) => [x.id, x.nome]))
    return c.json(db.all<Convite>(`${CONVITE} ORDER BY c.prazo DESC`).map((v) => {
      const itens = itensDe(v.id)
      const n = (d: Item['decisao']) => itens.filter((i) => i.decisao === d).length
      return { ...v, canal: canais.get(v.canalId), estado: estado(v), itens: itens.length, pendentes: n('pendente'), aceitos: n('aceito'), recusados: n('recusado') }
    }))
  })

  app.get('/api/convites/:id', (c) => {
    const v = ler(idDe(c.req.param('id')))
    const canal = lerCanal(db, v.canalId)
    const avaliar = avaliador(v, canal)
    const promos = lerPromocoes(db, v.canalId)
    const hist = lerHistorico(db, v.canalId)
    return c.json({
      ...v, canal, estado: estado(v), hoje: hoje(),
      itens: itensDe(v.id).map((i) => {
        const { prod, base, avaliacao } = avaliar(i, i.preco ?? i.teto)
        const de = precoDe(hist.get(i.produtoId) ?? [], promos, i.produtoId, v.inicio)
        return { ...i, nome: prod.nome, sku: prod.sku, custo: prod.custo, base, avaliacao, de: de?.preco ?? null, descontoReal: descontoReal(de?.preco ?? null, avaliacao.unitario) }
      }),
    })
  })

  app.put('/api/convites/:id/itens', async (c) => {
    const { itens } = z.object({
      itens: z.array(z.discriminatedUnion('decisao', [
        z.object({ produtoId: z.number().int(), decisao: z.literal('aceito'), preco: Dinheiro }),
        z.object({ produtoId: z.number().int(), decisao: z.enum(['recusado', 'pendente']) }),
      ])).min(1).max(500),
    }).parse(await c.req.json())
    const v = ler(idDe(c.req.param('id')))
    exigirAberto(v)
    const avaliar = avaliador(v, lerCanal(db, v.canalId))
    const atuais = new Map(itensDe(v.id).map((i) => [i.produtoId, i]))
    db.tx(() => {
      for (const i of itens) {
        const atual = atuais.get(i.produtoId)
        if (!atual) throw new ErroDeRegra('Item fora do convite', 404)
        if (i.decisao === 'aceito') {
          const { prod, avaliacao } = avaliar(atual, i.preco)
          if (avaliacao.recusa) throw new ErroDeRegra(`${prod.nome}: ${avaliacao.recusa.toLowerCase()}`)
        }
        db.run('UPDATE convite_item SET decisao = ?, preco = ? WHERE convite_id = ? AND produto_id = ?', i.decisao, i.decisao === 'aceito' ? i.preco : null, v.id, i.produtoId)
      }
    })
    return c.json({ ok: true })
  })

  /** Fecha a resposta. Os aceitos viram uma promoção publicada, com as mesmas travas das outras. */
  app.post('/api/convites/:id/enviar', (c) => {
    const v = ler(idDe(c.req.param('id')))
    exigirAberto(v)
    const itens = itensDe(v.id)
    const pendentes = itens.filter((i) => i.decisao === 'pendente').length
    if (pendentes) throw new ErroDeRegra(pendentes === 1 ? 'Falta decidir 1 item' : `Faltam decidir ${pendentes} itens`, 409)
    const aceitos = itens.filter((i) => i.decisao === 'aceito')
    const promocaoId = semFurarPiso(db, v.canalId, hoje(), () => {
      db.run('UPDATE convite SET respondido_em = ? WHERE id = ?', hoje(), v.id)
      if (!aceitos.length) return null
      const id = db.run("INSERT INTO promocao (nome, canal_id, tipo, bonus_bp, inicio, fim, estado, convite_id) VALUES (?, ?, 'fixo', ?, ?, ?, 'publicada', ?)", v.nome, v.canalId, v.bonusBp, v.inicio, v.fim, v.id).id
      for (const i of aceitos) db.run('INSERT INTO participante (promocao_id, produto_id, preco) VALUES (?, ?, ?)', id, i.produtoId, i.preco)
      exigirItens(db, lerPromocao(db, id), hoje())
      return id
    })
    return c.json({ promocaoId })
  })
}
