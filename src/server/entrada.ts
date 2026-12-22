import type { Hono } from 'hono'
import { z } from 'zod'
import { diaValido } from '../core/datas.ts'
import type { Dia } from '../core/tipos.ts'
import type { Db } from './db.ts'

export interface Meio { db: Db; app: Hono; hoje: () => Dia }
export const idDe = (v: string) => z.coerce.number().int().positive().parse(v)
export const Dias = z.string().refine(diaValido, 'data inválida')
export const Dinheiro = z.number().int().positive().max(100_000_000)
