import { describe, expect, test } from 'vitest'
import { casos, cotar, etiqueta, piorCaso } from '../src/core/cotacao.ts'
import { conta, precoMinimo, respeitaPiso } from '../src/core/margem.ts'
import { avaliarConvite, avaliarItem } from '../src/core/participacao.ts'
import { canal, oferta } from './util.ts'

const fixo = (id: number, preco: number, acumula = false) => oferta({ id, tipo: 'fixo', preco, acumula })
const pct = (id: number, descontoBp: number, acumula = false) => oferta({ id, descontoBp, acumula })
const leva = (id: number, leve: number, pague: number, acumula = false) => oferta({ id, tipo: 'leve_pague', leve, pague, acumula })
const cupom = (id: number, codigo: string, descontoBp: number, acumula = false, minimo = 0) => oferta({ id, tipo: 'cupom', codigo, descontoBp, acumula, minimo })

describe('margem', () => {
  test('a conta fecha com a receita, centavo por centavo', () => {
    for (let r = 1; r < 4000; r += 37) {
      const c = conta(r, 1, 731, { ...canal, tarifa: 250 })
      expect(c.comissao + c.imposto + c.tarifa + c.custo + c.lucro).toBe(r)
    }
  })
  test('tarifa e custo contam por unidade, inclusive a que saiu de graça', () => {
    expect(conta(2000, 3, 400, { ...canal, tarifa: 100 })).toMatchObject({ custo: 1200, tarifa: 300, lucro: 200 })
  })
  test('o preço mínimo passa e um centavo a menos não', () => {
    for (const custo of [1, 99, 1234, 5000, 61500]) for (const tarifa of [0, 300]) for (const bonus of [0, 300, 5000]) {
      const t = { ...canal, tarifa }
      const m = precoMinimo(custo, t, bonus)!
      expect(respeitaPiso(m, 1, custo, t, bonus)).toBe(true)
      expect(respeitaPiso(m - 1, 1, custo, t, bonus)).toBe(false)
    }
  })
  test('margem que só chega ao piso por arredondamento é recusada', () => {
    // 70% livres: 100.000 de receita aguentam exatos 70.000 de custo.
    expect(respeitaPiso(100_000, 1, 70_000, canal)).toBe(true)
    expect(conta(100_000, 1, 70_003, canal).margemBp).toBe(1500)
    expect(respeitaPiso(100_000, 1, 70_003, canal)).toBe(false)
  })
  test('sem preço possível quando taxas e piso passam de 100%', () => {
    expect(precoMinimo(100, { ...canal, comissaoBp: 8000 })).toBeNull()
  })
  test('o bônus abate a comissão até zero, sem virar receita', () => {
    expect(conta(1000, 1, 100, canal, 5000).comissao).toBe(0)
  })
  test('receita zero nunca respeita o piso', () => expect(respeitaPiso(0, 1, 1, canal)).toBe(false))
})

describe('acúmulo', () => {
  test('sem oferta vale o preço cheio', () => {
    expect(cotar(1000, 2, [], null).vence).toMatchObject({ ofertas: [], total: 2000, etiqueta: 1000 })
  })
  test('exclusivas não se somam: ganha a de menor preço', () => {
    const r = cotar(1000, 1, [pct(1, 1000), pct(2, 2000)], null)
    expect(r.vence).toMatchObject({ ofertas: [2], total: 800 })
    expect(r.opcoes).toHaveLength(3)
  })
  test('as que acumulam aplicam em sequência, não pela soma dos percentuais', () => {
    expect(cotar(1000, 1, [pct(1, 1000, true), pct(2, 2000, true)], null).vence.total).toBe(720)
  })
  test('exclusiva pode ganhar do grupo que acumula', () => {
    const r = cotar(1000, 1, [pct(1, 500, true), pct(2, 500, true), pct(3, 3000)], null)
    expect(r.vence.ofertas).toEqual([3])
  })
  test('ordem: preço fixo, percentual, leve e pague, cupom', () => {
    const r = cotar(1000, 3, [cupom(4, 'X10', 1000, true), leva(3, 3, 2, true), pct(2, 1000, true), fixo(1, 800, true)], 'X10')
    expect(r.vence).toMatchObject({ etiqueta: 720, pagas: 2, total: 1296, ofertas: [1, 2, 3, 4] })
  })
  test('entre dois preços fixos que acumulam vale só o menor', () => {
    expect(cotar(1000, 1, [fixo(1, 900, true), fixo(2, 700, true)], null).vence).toMatchObject({ ofertas: [2], total: 700 })
  })
  test('preço fixo acima do cheio nunca encarece', () => {
    expect(cotar(1000, 1, [fixo(1, 1200)], null).vence).toMatchObject({ ofertas: [], total: 1000 })
  })
  test('leve e pague conta grupos fechados', () => {
    const pagas = (q: number) => cotar(1000, q, [leva(1, 3, 2)], null).vence.pagas
    expect([1, 2, 3, 5, 6, 7].map(pagas)).toEqual([1, 2, 2, 4, 4, 5])
  })
  test('cupom só com o código certo e um por compra', () => {
    const os = [cupom(1, 'A', 1000, true), cupom(2, 'B', 2000, true)]
    expect(cotar(1000, 1, os, null).vence.total).toBe(1000)
    expect(cotar(1000, 1, os, 'A').vence.total).toBe(900)
    expect(cotar(1000, 1, os, 'C').vence.total).toBe(1000)
  })
  test('o mínimo do cupom olha o total já com as outras promoções', () => {
    const os = [pct(1, 2000, true), cupom(2, 'A', 1000, true, 1000)]
    expect(cotar(1200, 1, os, 'A').vence.total).toBe(960)
    expect(cotar(1250, 1, os, 'A').vence.total).toBe(900)
  })
  test('cupom e leve e pague não mexem na etiqueta', () => {
    expect(etiqueta(1000, [cupom(1, 'A', 5000), leva(2, 2, 1), pct(3, 1000)])).toBe(900)
  })
})

describe('pior caso', () => {
  test('acha a compra que junta cupom e quantidade', () => {
    const p = piorCaso(1000, 400, canal, [leva(1, 4, 3, true), cupom(2, 'A', 1000, true, 99_999)])
    expect(p).toMatchObject({ qtd: 4, cupom: 'A', vence: { total: 2700 } })
  })
  test('nenhuma compra possível rende menos que ele', () => {
    const os = [leva(1, 3, 2, true), leva(2, 5, 3, true), cupom(3, 'A', 1000, true), cupom(4, 'B', 1500), pct(5, 500, true), fixo(6, 850)]
    const pior = piorCaso(1000, 400, canal, os).conta.margemBp
    for (const c of [null, 'A', 'B']) for (let q = 1; q <= 40; q++) {
      expect(conta(cotar(1000, q, os, c, true).vence.total, q, 400, canal).margemBp).toBeGreaterThanOrEqual(pior)
    }
  })
  test('cada uma passa sozinha e as duas juntas furam', () => {
    const a = leva(1, 4, 3, true)
    const b = cupom(2, 'A', 2000, true)
    expect(piorCaso(1000, 500, canal, [a]).respeita).toBe(true)
    expect(piorCaso(1000, 500, canal, [b]).respeita).toBe(true)
    expect(piorCaso(1000, 500, canal, [a, b]).respeita).toBe(false)
    expect(casos(1000, 500, canal, [a, b])).toHaveLength(4)
  })
})

describe('participação', () => {
  test('recusa abaixo do piso e informa o mínimo', () => {
    const a = avaliarItem(pct(1, 5000), 1000, 400, canal)
    expect(a).toMatchObject({ recusa: 'Abaixo do piso', unitario: 500, minimo: 572 })
  })
  test('preço fixo precisa existir e ser menor que o atual', () => {
    expect(avaliarItem(oferta({ tipo: 'fixo' }), 1000, 400, canal).recusa).toBe('Falta o preço')
    expect(avaliarItem(fixo(1, 1000), 1000, 400, canal).recusa).toBe('Não é menor que o preço atual')
    expect(avaliarItem(fixo(1, 999), 1000, 400, canal).recusa).toBeNull()
  })
  test('sem preço no canal não participa', () => expect(avaliarItem(pct(1, 100), null, 1, canal).recusa).toBe('Sem preço neste canal'))
  test('convite respeita o teto, e o bônus de comissão pode salvar o item', () => {
    expect(avaliarConvite({ produtoId: 1, teto: 800 }, 850, 0, 1000, 400, canal).recusa).toBe('Acima do teto do canal')
    expect(avaliarConvite({ produtoId: 1, teto: 560 }, 560, 0, 1000, 400, canal).recusa).toBe('Abaixo do piso')
    expect(avaliarConvite({ produtoId: 1, teto: 560 }, 560, 300, 1000, 400, canal).recusa).toBeNull()
  })
})
