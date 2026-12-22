import type { Canal, Oferta, Participante, Promocao } from '../src/core/tipos.ts'

export const HOJE = '2026-03-10'
export const canal: Canal = { id: 1, nome: 'Loja', comissaoBp: 1000, impostoBp: 500, tarifa: 0, pisoBp: 1500 }
export const oferta = (v: Partial<Oferta>): Oferta => ({ id: 1, tipo: 'percentual', descontoBp: 0, preco: null, leve: 1, pague: 1, codigo: null, minimo: 0, acumula: false, bonusBp: 0, ...v })
export const item = (produtoId: number, v: Partial<Participante> = {}): Participante => ({ produtoId, preco: null, cota: null, vendidas: 0, entrouEm: null, saiuEm: null, motivoSaida: null, ...v })
export const promo = (v: Partial<Promocao>): Promocao => ({
  id: 1, nome: 'P', canalId: 1, tipo: 'percentual', descontoBp: 1000, leve: 1, pague: 1, codigo: null, minimo: 0, acumula: false, bonusBp: 0,
  inicio: '2026-03-05', fim: '2026-03-20', estado: 'publicada', encerradaEm: null, motivoFim: null, reserva: null, conviteId: null, itens: [item(1)], ...v,
})
