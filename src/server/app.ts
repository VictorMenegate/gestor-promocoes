import { Hono } from 'hono'
import { diaDe } from '../core/datas.ts'
import type { Db } from './db.ts'
import type { Meio } from './entrada.ts'
import { tratarErros } from './erros.ts'
import { encerrarPorEstoque } from './repo.ts'
import { rotasCatalogo } from './rotas-catalogo.ts'
import { rotasConvites } from './rotas-convites.ts'
import { rotasPromocoes } from './rotas-promocoes.ts'


export function createApp(db: Db, relogio: () => Date = () => new Date()) {
  const app = new Hono()
  const hoje = () => diaDe(relogio())
  tratarErros(app)
  // Não há agendador: quem vence por data é derivado do dia, e quem esgota sai no primeiro acesso.
  app.use('/api/*', async (_c, next) => { encerrarPorEstoque(db, hoje()); await next() })
  const meio: Meio = { db, app, hoje }
  rotasPromocoes(meio)
  rotasConvites(meio)
  rotasCatalogo(meio)
  return app
}
