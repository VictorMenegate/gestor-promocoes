import { periodo } from '../core/agenda.ts'
import { cotar } from '../core/cotacao.ts'
import { diaDe, dias, semana, somar } from '../core/datas.ts'
import { baseNoDia } from '../core/historico.ts'
import { conta, precoMinimo } from '../core/margem.ts'
import { ofertaDe, type Canal } from '../core/tipos.ts'
import type { Db, Valor } from './db.ts'
import { lerCanais, lerHistorico, lerProdutos, lerPromocoes } from './repo.ts'

const CANAIS: [string, number, number, number, number][] = [
  ['Loja própria', 400, 600, 0, 1500], ['Mercadão', 1400, 600, 300, 1000],
  ['Vitrine', 1800, 600, 0, 1200], ['Empório Um', 1100, 600, 250, 1000],
]
/** sku, nome, categoria, custo, estoque, vendas por dia na loja própria. A margem cheia sai da categoria. */
const PRODUTOS: [string, string, string, number, number, number][] = [
  ['GR-SAZ-250', 'Café Serra Azul 250 g', 'Grãos', 1640, 420, 6], ['GR-SAZ-1K', 'Café Serra Azul 1 kg', 'Grãos', 5480, 130, 2.6],
  ['GR-VDO-250', 'Café Vale do Ouro 250 g', 'Grãos', 1890, 310, 4.5], ['GR-ESP-500', 'Espresso Noturno 500 g', 'Grãos', 3120, 240, 3.8],
  ['GR-DEC-250', 'Descafeinado Lua 250 g', 'Grãos', 2050, 96, 1.6], ['MO-MAN-01', 'Moedor manual Cônico', 'Moedores', 11900, 64, 1.1],
  ['MO-ELE-01', 'Moedor elétrico Pulso', 'Moedores', 24800, 38, 0.7], ['MO-ELE-02', 'Moedor elétrico Turno', 'Moedores', 61500, 12, 0.25],
  ['PR-PRE-600', 'Prensa francesa 600 ml', 'Preparo', 6200, 88, 1.5], ['PR-ITA-06', 'Cafeteira italiana 6 xícaras', 'Preparo', 7400, 71, 1.3],
  ['PR-V60-02', 'Coador cônico de vidro', 'Preparo', 3900, 150, 2.1], ['PR-FRI-1L', 'Garrafa cold brew 1 l', 'Preparo', 4600, 118, 1.7],
  ['PR-CHA-01', 'Chaleira bico de ganso', 'Preparo', 13200, 45, 0.8], ['AC-FIL-100', 'Filtro de papel, 100 un.', 'Acessórios', 890, 900, 9],
  ['AC-BAL-01', 'Balança com cronômetro', 'Acessórios', 7900, 57, 1.0], ['AC-XIC-02', 'Par de xícaras de barro', 'Acessórios', 3300, 140, 1.8],
  ['AC-POT-01', 'Pote hermético 500 g', 'Acessórios', 2700, 160, 1.9], ['AC-ESC-01', 'Escova para moedor', 'Acessórios', 980, 210, 2.4],
]
const MARGEM: Record<string, number> = { Grãos: 4200, Moedores: 3400, Preparo: 3800, Acessórios: 4500 }
/** Quanto a venda reage ao preço: moedor espera promoção, filtro se compra de qualquer jeito. */
const REACAO: Record<string, number> = { Grãos: 2.9, Moedores: 4, Preparo: 2.6, Acessórios: 1.5 }
const GIRO = [1, 0.8, 0.55, 0.4]
const SEMANA = [0.75, 1.1, 1, 0.95, 1.05, 1.2, 0.95]

type Colunas = Record<string, Valor>
function sorteio(semente: number) {
  let s = semente
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
}
const terminar = (v: number) => Math.ceil((v - 90) / 100) * 100 + 90

/** Dados fictícios, sempre em volta do dia de hoje. Só entram com o banco vazio. */
export function semear(db: Db, agora = new Date()) {
  if (db.get('SELECT 1 FROM canal LIMIT 1')) return
  const hoje = diaDe(agora)
  const d = (n: number) => somar(hoje, n)
  const inserir = (tabela: string, v: Colunas) => db.run(`INSERT INTO ${tabela} (${Object.keys(v).join()}) VALUES (${Object.keys(v).map(() => '?').join()})`, ...Object.values(v)).id
  const lote = (tabela: string, linhas: Valor[][]) => {
    for (let i = 0; i < linhas.length; i += 100) {
      const parte = linhas.slice(i, i + 100)
      db.run(`INSERT INTO ${tabela} VALUES ${parte.map((l) => `(${l.map(() => '?').join()})`).join()}`, ...parte.flat())
    }
  }
  db.tx(() => {
    CANAIS.forEach(([nome, comissao_bp, imposto_bp, tarifa, piso_bp]) => inserir('canal', { nome, comissao_bp, imposto_bp, tarifa, piso_bp }))
    PRODUTOS.forEach(([sku, nome, categoria, custo, estoque]) => inserir('produto', { sku, nome, categoria, custo, estoque }))
    const canais = lerCanais(db)
    const produtos = lerProdutos(db)
    const id = (sku: string) => produtos.find((p) => p.sku === sku)!.id
    const da = (...cats: string[]) => produtos.filter((p) => cats.includes(p.categoria)).map((p) => p.id)
    const cheio = (c: Canal, custo: number, categoria: string) => terminar(precoMinimo(custo, { ...c, pisoBp: MARGEM[categoria]! })!)

    // Reajustes: uns antigos, outros a poucos dias de uma promoção, que é onde o preço “de” engana.
    const reajuste: Record<string, [number, number]> = {
      'GR-SAZ-250': [-70, 0.92], 'GR-ESP-500': [-64, 0.94], 'MO-MAN-01': [-75, 0.95], 'PR-ITA-06': [-11, 0.86], 'PR-V60-02': [-9, 0.9], 'AC-BAL-01': [-58, 0.93], 'PR-PRE-600': [-66, 0.95],
    }
    const atual = new Map<string, number>()
    for (const c of canais) for (const p of produtos) {
      const preco = cheio(c, p.custo, p.categoria)
      atual.set(`${c.id}:${p.id}`, preco)
      const novo = p.sku === 'AC-POT-01'
      const r = reajuste[p.sku]
      inserir('preco_base', { canal_id: c.id, produto_id: p.id, desde: d(novo ? -18 : -130), preco: r ? terminar(preco * r[1]) : preco })
      if (r) inserir('preco_base', { canal_id: c.id, produto_id: p.id, desde: d(r[0]), preco })
    }
    const por = (canal: number, produto: number, fator: number) => terminar(atual.get(`${canal}:${produto}`)! * fator)

    const promo = (v: Colunas, itens: (number | Colunas)[]) => {
      const pid = inserir('promocao', { estado: 'publicada', ...v })
      for (const i of itens) inserir('participante', { promocao_id: pid, ...(typeof i === 'number' ? { produto_id: i } : i) })
      return pid
    }
    const fixos = (canal: number, skus: string[], fator: number, extra: Colunas = {}) => skus.map((s) => ({ produto_id: id(s), preco: por(canal, id(s), fator), ...extra }))
    const graos = da('Grãos')

    promo({ nome: 'Semana do grão', canal_id: 1, tipo: 'percentual', desconto_bp: 1500, inicio: d(-48), fim: d(-42) }, graos)
    const esgotada = promo({ nome: 'Moedor na reta final', canal_id: 1, tipo: 'fixo', inicio: d(-38), fim: d(-29), estado: 'encerrada', encerrada_em: d(-31), motivo_fim: 'estoque' },
      fixos(1, ['MO-MAN-01', 'MO-ELE-01'], 0.84, { saiu_em: d(-31), motivo_saida: 'estoque' }))
    promo({ nome: 'Despensa cheia', canal_id: 1, tipo: 'leve_pague', leve: 4, pague: 3, acumula: 1, inicio: d(-6), fim: d(10) }, graos)
    promo({ nome: 'Boas-vindas', canal_id: 1, tipo: 'cupom', desconto_bp: 1000, codigo: 'CAFE10', minimo: 8000, acumula: 1, inicio: d(-20), fim: d(24) }, da('Grãos', 'Preparo', 'Acessórios'))
    promo({ nome: 'Verão gelado', canal_id: 1, tipo: 'percentual', desconto_bp: 2000, inicio: d(5), fim: d(18) }, ['PR-FRI-1L', 'PR-V60-02', 'PR-PRE-600'].map(id))
    promo({ nome: 'Queima de safra', canal_id: 1, tipo: 'percentual', desconto_bp: 2000, acumula: 1, inicio: d(7), fim: d(21), estado: 'rascunho' }, graos.filter((g) => g !== id('GR-DEC-250')))

    promo({ nome: 'Dia do filtro', canal_id: 2, tipo: 'percentual', desconto_bp: 1200, inicio: d(-30), fim: d(-24) }, da('Acessórios').filter((x) => x !== id('AC-POT-01')))
    const relampago = promo({ nome: 'Relâmpago de moedores', canal_id: 2, tipo: 'fixo', inicio: d(-2), fim: d(3), reserva: 5 }, fixos(2, ['MO-MAN-01', 'MO-ELE-01', 'MO-ELE-02'], 0.86))
    promo({ nome: 'Casa do barista', canal_id: 2, tipo: 'percentual', desconto_bp: 1800, inicio: d(-5), fim: d(12) }, da('Preparo'))
    promo({ nome: 'Grão da casa', canal_id: 2, tipo: 'percentual', desconto_bp: 1000, inicio: d(2), fim: d(11) }, graos)
    promo({ nome: 'Trio de café', canal_id: 2, tipo: 'leve_pague', leve: 3, pague: 2, inicio: d(8), fim: d(20) }, graos.slice(0, 4))

    promo({ nome: 'Prensa em dia', canal_id: 3, tipo: 'fixo', inicio: d(-26), fim: d(-14), estado: 'encerrada', encerrada_em: d(-18), motivo_fim: 'manual' }, fixos(3, ['PR-PRE-600', 'PR-CHA-01'], 0.78))
    promo({ nome: 'Quinzena do espresso', canal_id: 3, tipo: 'percentual', desconto_bp: 1000, acumula: 1, inicio: d(-8), fim: d(6) }, ['GR-ESP-500', 'GR-SAZ-1K', 'PR-ITA-06', 'AC-XIC-02'].map(id))
    promo({ nome: 'Volta à Vitrine', canal_id: 3, tipo: 'cupom', desconto_bp: 500, codigo: 'VITRINE5', acumula: 1, inicio: d(-3), fim: d(22) }, produtos.map((p) => p.id))

    promo({ nome: 'Feira de acessórios', canal_id: 4, tipo: 'leve_pague', leve: 3, pague: 2, inicio: d(-15), fim: d(-9) }, da('Acessórios').filter((x) => x !== id('AC-POT-01')))
    promo({ nome: 'Café da manhã', canal_id: 4, tipo: 'percentual', desconto_bp: 1200, inicio: d(1), fim: d(14) }, graos)

    const convite = (v: Colunas, tetos: [string, number, ('aceito' | 'recusado')?][]) => {
      const cid = inserir('convite', v)
      for (const [sku, fator, decisao] of tetos) {
        const teto = por(v.canal_id as number, id(sku), fator)
        inserir('convite_item', { convite_id: cid, produto_id: id(sku), teto, decisao: decisao ?? 'pendente', preco: decisao === 'aceito' ? teto : null })
      }
      return cid
    }
    const aceito = convite({ canal_id: 4, nome: 'Casa cheia', inicio: d(16), fim: d(23), prazo: d(3), bonus_bp: 200, respondido_em: d(-1) },
      [['PR-PRE-600', 0.82, 'aceito'], ['PR-ITA-06', 0.8, 'aceito'], ['AC-XIC-02', 0.85, 'aceito'], ['MO-ELE-01', 0.7, 'recusado']])
    promo({ nome: 'Casa cheia', canal_id: 4, tipo: 'fixo', bonus_bp: 200, inicio: d(16), fim: d(23), convite_id: aceito }, fixos(4, ['PR-PRE-600'], 0.82).concat(fixos(4, ['PR-ITA-06'], 0.8), fixos(4, ['AC-XIC-02'], 0.85)))
    convite({ canal_id: 2, nome: 'Festival da xícara cheia', inicio: d(14), fim: d(21), prazo: d(2), bonus_bp: 300 },
      [['GR-SAZ-250', 0.8], ['GR-VDO-250', 0.7], ['GR-ESP-500', 0.75], ['MO-MAN-01', 0.72], ['MO-ELE-01', 0.58], ['PR-ITA-06', 0.8], ['PR-V60-02', 0.52], ['AC-BAL-01', 0.7], ['AC-FIL-100', 0.44]])
    convite({ canal_id: 3, nome: 'Fim de semana do barista', inicio: d(9), fim: d(11), prazo: d(5), bonus_bp: 0 },
      [['MO-MAN-01', 0.62], ['PR-CHA-01', 0.7], ['PR-PRE-600', 0.8], ['AC-BAL-01', 0.75], ['AC-ESC-01', 0.6]])
    convite({ canal_id: 4, nome: 'Semana do frete', inicio: d(-1), fim: d(5), prazo: d(-4), bonus_bp: 150 }, [['GR-SAZ-250', 0.85], ['AC-FIL-100', 0.8]])

    // Vendas de 110 dias: ritmo do item, dia da semana e reação ao preço do dia.
    const rnd = sorteio(20)
    const promos = lerPromocoes(db)
    const vendas: Valor[][] = []
    const vendidas = new Map<string, number>()
    for (const c of canais) {
      const hist = lerHistorico(db, c.id)
      for (const p of produtos) {
        const giro = PRODUTOS.find((x) => x[0] === p.sku)![5] * GIRO[c.id - 1]!
        const faixas = promos.filter((o) => o.canalId === c.id && o.estado !== 'rascunho').flatMap((o) => {
          const i = o.itens.find((x) => x.produtoId === p.id)
          const per = i && periodo(o, i)
          return i && per ? [{ o, i, per }] : []
        })
        for (const dia of dias(d(-110), hoje)) {
          const base = baseNoDia(hist.get(p.id) ?? [], dia)
          if (base === null) continue
          const noDia = faixas.filter((f) => f.per.de <= dia && dia <= f.per.ate)
          const ofertas = noDia.map((f) => ofertaDe(f.o, f.i))
          const qtd = Math.max(1, ...ofertas.filter((o) => o.tipo === 'leve_pague').map((o) => o.leve))
          const { vence } = cotar(base, qtd, ofertas, null)
          const unitario = vence.total / qtd
          const media = giro * SEMANA[semana(dia)]! * (base / unitario) ** REACAO[p.categoria]! * (ofertas.some((o) => o.tipo === 'cupom') ? 1.12 : 1) * (dia === hoje ? 0.4 : 1)
          const n = Math.floor(media * (0.6 + rnd() * 0.8) + rnd())
          if (!n) continue
          const receita = Math.round(n * unitario)
          vendas.push([null, c.id, p.id, dia, n, receita, conta(receita, n, p.custo, c, vence.bonusBp).lucro])
          for (const o of vence.ofertas) vendidas.set(`${o}:${p.id}`, (vendidas.get(`${o}:${p.id}`) ?? 0) + n)
        }
      }
    }
    lote('venda', vendas)
    for (const [k, n] of vendidas) {
      const [o, p] = k.split(':').map(Number) as [number, number]
      db.run('UPDATE participante SET vendidas = ? WHERE promocao_id = ? AND produto_id = ?', n, o, p)
    }
    db.run('UPDATE participante SET cota = max(1, vendidas) WHERE promocao_id = ?', esgotada)
    db.run('UPDATE participante SET cota = vendidas + 6 WHERE promocao_id = ?', relampago)
    // O custo subiu depois de a promoção estar no ar: é assim que o piso fura sem ninguém publicar nada.
    db.run('UPDATE produto SET custo = 6150 WHERE sku = ?', 'GR-SAZ-1K')
  })
}
