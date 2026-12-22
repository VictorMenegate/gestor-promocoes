import { describe, expect, test } from 'vitest'
import { esgotou, motivoFim, periodo, situacao, valeAgora } from '../src/core/agenda.ts'
import { acharConflitos, conflitosComRascunhos, cupomRepetido, trechos } from '../src/core/conflitos.ts'
import { diaDe, dias, diaValido, distancia, somar } from '../src/core/datas.ts'
import { baseNoDia, descontoReal, etiquetaNoDia, precoDe } from '../src/core/historico.ts'
import { medir, type VendaDia } from '../src/core/resultado.ts'
import { canal, HOJE, item, promo } from './util.ts'

const ctx = { canal, custo: () => 450, base: () => 1000 }

describe('datas', () => {
  test('o dia vira à meia-noite de São Paulo', () => {
    expect(diaDe(new Date('2026-03-10T02:59:59Z'))).toBe('2026-03-09')
    expect(diaDe(new Date('2026-03-10T03:00:00Z'))).toBe('2026-03-10')
  })
  test('atravessa mês, ano e bissexto', () => {
    expect(somar('2028-02-28', 1)).toBe('2028-02-29')
    expect(somar('2026-12-31', 1)).toBe('2027-01-01')
    expect(distancia('2026-12-30', '2027-01-02')).toBe(3)
    expect(dias('2026-01-02', '2026-01-01')).toEqual([])
  })
  test('recusa dia que não existe', () => { expect(diaValido('2026-02-30')).toBe(false); expect(diaValido('2026-2-3')).toBe(false); expect(diaValido('2028-02-29')).toBe(true) })
})

describe('situação', () => {
  test('o primeiro e o último dia contam', () => {
    const p = promo({ inicio: '2026-03-05', fim: '2026-03-07' })
    expect(['2026-03-04', '2026-03-05', '2026-03-07', '2026-03-08'].map((d) => situacao(p, d))).toEqual(['agendada', 'ativa', 'ativa', 'encerrada'])
    expect(motivoFim(p, '2026-03-08')).toBe('data')
    expect(motivoFim(p, '2026-03-07')).toBeNull()
  })
  test('item que saiu hoje não vende mais, mas o dia fica no histórico', () => {
    const i = item(1, { saiuEm: HOJE, motivoSaida: 'estoque' })
    const p = promo({ itens: [i] })
    expect(valeAgora(p, i, HOJE)).toBe(false)
    expect(periodo(p, i)).toEqual({ de: '2026-03-05', ate: HOJE })
  })
  test('item que entrou no meio conta desde a entrada', () => {
    expect(periodo(promo({}), item(1, { entrouEm: '2026-03-08' }))?.de).toBe('2026-03-08')
  })
  test('esgota por limite ou por estoque reservado', () => {
    expect(esgotou({ reserva: null }, { cota: null, vendidas: 9 }, 1)).toBe(false)
    expect(esgotou({ reserva: null }, { cota: null, vendidas: 9 }, 0)).toBe(true)
    expect(esgotou({ reserva: 5 }, { cota: null, vendidas: 0 }, 5)).toBe(true)
    expect(esgotou({ reserva: null }, { cota: 10, vendidas: 10 }, 99)).toBe(true)
  })
})

describe('conflitos', () => {
  const leva = promo({ id: 1, tipo: 'leve_pague', leve: 4, pague: 3, acumula: true, inicio: '2026-03-01', fim: '2026-03-15' })
  const cupom = promo({ id: 2, tipo: 'cupom', codigo: 'A', descontoBp: 2000, acumula: true, inicio: '2026-03-12', fim: '2026-03-30' })

  test('corta a agenda onde o conjunto muda', () => {
    expect(trechos([leva, cupom], 1, HOJE).map((t) => [t.de, t.ate, t.ofertas.length])).toEqual([[HOJE, '2026-03-11', 1], ['2026-03-12', '2026-03-15', 2], ['2026-03-16', '2026-03-30', 1]])
  })
  test('juntas furam o piso só nos dias em comum', () => {
    const c = acharConflitos([leva, cupom], ctx, HOJE)
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ tipo: 'piso', promocoes: [1, 2], de: '2026-03-12', ate: '2026-03-15' })
    expect(c[0]!.itens[0]).toMatchObject({ qtd: 4, cupom: 'A', unitario: 600 })
  })
  test('com folga, as mesmas duas só somam', () => {
    expect(acharConflitos([leva, cupom], { ...ctx, custo: () => 100 }, HOJE)[0]?.tipo).toBe('acumulo')
  })
  test('exclusiva no mesmo item é disputa, com quem vence', () => {
    const c = acharConflitos([promo({ id: 1, descontoBp: 500 }), promo({ id: 2, descontoBp: 1500 })], { ...ctx, custo: () => 100 }, HOJE)
    expect(c[0]).toMatchObject({ tipo: 'disputa', promocoes: [1, 2] })
    expect(c[0]!.itens[0]!.vencem).toEqual([2])
  })
  test('dias que se encostam, itens e canais diferentes não brigam', () => {
    const a = promo({ id: 1, fim: '2026-03-14' })
    expect(acharConflitos([a, promo({ id: 2, inicio: '2026-03-15' })], ctx, HOJE)).toEqual([])
    expect(acharConflitos([a, promo({ id: 2, itens: [item(2)] })], ctx, HOJE)).toEqual([])
    expect(acharConflitos([a, promo({ id: 2, canalId: 2 })], ctx, HOJE)).toEqual([])
  })
  test('item que saiu, promoção encerrada e dias passados ficam de fora', () => {
    const b = promo({ id: 2 })
    expect(acharConflitos([promo({ itens: [item(1, { saiuEm: HOJE, motivoSaida: 'manual' })] }), b], ctx, HOJE)).toEqual([])
    expect(acharConflitos([promo({ estado: 'encerrada', encerradaEm: HOJE }), b], ctx, HOJE)).toEqual([])
    expect(acharConflitos([promo({ fim: '2026-03-09' }), b], ctx, HOJE)).toEqual([])
  })
  test('custo que sobe faz uma promoção furar sozinha', () => {
    expect(acharConflitos([promo({})], { ...ctx, custo: () => 800 }, HOJE)[0]).toMatchObject({ tipo: 'piso', promocoes: [1] })
  })
  test('toda combinação que fura aparece, não só a pior', () => {
    const outro = promo({ id: 3, tipo: 'cupom', codigo: 'B', descontoBp: 2500, acumula: true, inicio: '2026-03-12', fim: '2026-03-15' })
    const chaves = acharConflitos([leva, cupom, outro], ctx, HOJE).filter((c) => c.tipo === 'piso').map((c) => c.promocoes.join('+'))
    expect(chaves.sort()).toEqual(['1+2', '1+3'])
  })
  test('rascunho briga com publicada, não com outro rascunho', () => {
    const r = (id: number) => promo({ id, estado: 'rascunho' })
    const c = conflitosComRascunhos([promo({ id: 1 }), r(2), r(3)], { ...ctx, custo: () => 100 }, HOJE)
    expect(c.map((x) => x.promocoes)).toEqual([[1, 2], [1, 3]])
  })
  test('código repetido só importa no mesmo canal e em dias comuns', () => {
    expect(cupomRepetido({ ...cupom, id: 9 }, [cupom])?.id).toBe(2)
    expect(cupomRepetido({ ...cupom, id: 9, canalId: 2 }, [cupom])).toBeUndefined()
    expect(cupomRepetido({ ...cupom, id: 9, inicio: '2026-04-01', fim: '2026-04-02' }, [cupom])).toBeUndefined()
    expect(cupomRepetido(cupom, [cupom])).toBeUndefined()
  })
})

describe('preço “de”', () => {
  const h = [{ desde: '2026-01-01', preco: 800 }, { desde: '2026-02-25', preco: 1000 }]
  test('subir o preço antes da promoção não infla o “de”', () => {
    expect(precoDe(h, [], 1, HOJE)).toEqual({ preco: 800, dia: '2026-02-24', diasComPreco: 30 })
    expect(descontoReal(800, 800)).toBeNull()
    expect(descontoReal(800, 700)).toBe(1250)
  })
  test('a janela tem 30 dias e não inclui o dia do início', () => {
    const curto = [{ desde: '2026-01-01', preco: 500 }, { desde: '2026-02-08', preco: 1000 }]
    expect(precoDe(curto, [], 1, '2026-03-10')!.preco).toBe(1000)
    expect(precoDe(curto, [], 1, '2026-03-09')!.preco).toBe(500)
    expect(precoDe([...h, { desde: HOJE, preco: 100 }], [], 1, HOJE)!.preco).toBe(800)
  })
  test('promoção anterior vira o novo “de”', () => {
    const antes = promo({ id: 5, descontoBp: 4000, inicio: '2026-03-01', fim: '2026-03-03' })
    expect(precoDe(h, [antes], 1, HOJE)).toMatchObject({ preco: 600, dia: '2026-03-03' })
    expect(precoDe(h, [{ ...antes, estado: 'rascunho' }], 1, HOJE)!.preco).toBe(800)
    expect(precoDe(h, [{ ...antes, tipo: 'cupom', codigo: 'A' }], 1, HOJE)!.preco).toBe(800)
  })
  test('promoção encerrada antes do fim só conta até o encerramento', () => {
    const p = promo({ descontoBp: 5000, inicio: '2026-03-01', fim: '2026-03-20', estado: 'encerrada', encerradaEm: '2026-03-02' })
    expect(etiquetaNoDia(h, [p], 1, '2026-03-02')).toBe(500)
    expect(etiquetaNoDia(h, [p], 1, '2026-03-03')).toBe(1000)
  })
  test('produto novo usa os dias que tem; sem dia nenhum não há “de”', () => {
    const novo = [{ desde: '2026-03-07', preco: 900 }]
    expect(precoDe(novo, [], 1, HOJE)).toMatchObject({ preco: 900, diasComPreco: 3 })
    expect(precoDe(novo, [], 1, '2026-03-07')).toBeNull()
    expect(baseNoDia(novo, '2026-03-06')).toBeNull()
  })
})

describe('resultado × linha de base', () => {
  const p = promo({ id: 1, inicio: '2026-03-02', fim: '2026-03-08' })
  const vender = (de: string, ate: string, qtd: (d: string) => number): VendaDia[] => dias(de, ate).map((dia) => ({ produtoId: 1, dia, qtd: qtd(dia), receita: qtd(dia) * 100, lucro: qtd(dia) * 20 })).filter((v) => v.qtd)
  const nasceu = () => '2025-01-01'

  test('compara com o mesmo dia da semana', () => {
    // Sábado vende 10 e os outros dias 2: a semana esperada é 22.
    const sabado = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() === 6
    const r = medir(p, [], [...vender('2026-01-05', '2026-03-01', (d) => (sabado(d) ? 10 : 2)), ...vender(p.inicio, p.fim, () => 5)], HOJE, nasceu)
    expect(r.real.qtd).toBe(35)
    expect(r.esperado).toEqual({ qtd: 22, receita: 2200, lucro: 440 })
    expect(r.serie.find((s) => sabado(s.dia))).toMatchObject({ real: 5, esperado: 10 })
  })
  test('dias de outra promoção não entram na base; os de cupom, sim', () => {
    const vendas = [...vender('2026-01-05', '2026-02-22', () => 2), ...vender('2026-02-23', '2026-03-01', () => 50)]
    const outra = promo({ id: 2, inicio: '2026-02-23', fim: '2026-03-01' })
    expect(medir(p, [outra], vendas, HOJE, nasceu).esperado.qtd).toBe(14)
    expect(medir(p, [{ ...outra, tipo: 'cupom', codigo: 'A' }], vendas, HOJE, nasceu).esperado.qtd).toBe(98)
  })
  test('dia sem venda puxa a média para baixo', () => {
    expect(medir(p, [], vender('2026-02-16', '2026-03-01', () => 4), HOJE, nasceu).esperado.qtd).toBe(14)
  })
  test('hoje ainda não fechou e fica de fora', () => {
    const r = medir({ ...p, fim: '2026-03-20' }, [], vender('2026-02-01', HOJE, () => 1), HOJE, nasceu)
    expect(r.serie.at(-1)!.dia).toBe('2026-03-09')
  })
  test('item sem histórico não vira comparação com zero', () => {
    const r = medir(p, [], vender(p.inicio, p.fim, () => 5), HOJE, () => '2026-02-27')
    expect(r).toMatchObject({ semBase: 1, real: { qtd: 0 }, itens: [{ esperado: null, real: { qtd: 35 } }] })
  })
  test('promoção que ainda não começou não tem resultado', () => {
    expect(medir(promo({ inicio: '2026-04-01', fim: '2026-04-02' }), [], [], HOJE, nasceu).itens).toEqual([])
  })
})
