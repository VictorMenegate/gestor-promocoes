import type { Db } from './db.ts'
export { semear } from './semente.ts'

export function criarTabelas(db: Db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS canal (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE,
  comissao_bp INTEGER NOT NULL CHECK (comissao_bp BETWEEN 0 AND 9000),
  imposto_bp INTEGER NOT NULL CHECK (imposto_bp BETWEEN 0 AND 9000),
  tarifa INTEGER NOT NULL CHECK (tarifa >= 0),
  piso_bp INTEGER NOT NULL CHECK (piso_bp BETWEEN 0 AND 9000));
CREATE TABLE IF NOT EXISTS produto (
  id INTEGER PRIMARY KEY, sku TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, categoria TEXT NOT NULL,
  custo INTEGER NOT NULL CHECK (custo > 0), estoque INTEGER NOT NULL CHECK (estoque >= 0));
CREATE TABLE IF NOT EXISTS preco_base (
  canal_id INTEGER NOT NULL REFERENCES canal(id), produto_id INTEGER NOT NULL REFERENCES produto(id),
  desde TEXT NOT NULL, preco INTEGER NOT NULL CHECK (preco > 0),
  PRIMARY KEY (canal_id, produto_id, desde)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS convite (
  id INTEGER PRIMARY KEY, canal_id INTEGER NOT NULL REFERENCES canal(id), nome TEXT NOT NULL,
  inicio TEXT NOT NULL, fim TEXT NOT NULL, prazo TEXT NOT NULL,
  bonus_bp INTEGER NOT NULL DEFAULT 0 CHECK (bonus_bp >= 0),
  respondido_em TEXT, CHECK (inicio <= fim AND prazo <= inicio));
CREATE TABLE IF NOT EXISTS convite_item (
  convite_id INTEGER NOT NULL REFERENCES convite(id) ON DELETE CASCADE, produto_id INTEGER NOT NULL REFERENCES produto(id),
  teto INTEGER NOT NULL CHECK (teto > 0),
  decisao TEXT NOT NULL DEFAULT 'pendente' CHECK (decisao IN ('pendente', 'aceito', 'recusado')),
  preco INTEGER CHECK (preco > 0),
  PRIMARY KEY (convite_id, produto_id), CHECK ((decisao = 'aceito') = (preco IS NOT NULL))) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS promocao (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, canal_id INTEGER NOT NULL REFERENCES canal(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('percentual', 'fixo', 'leve_pague', 'cupom')),
  desconto_bp INTEGER NOT NULL DEFAULT 0, leve INTEGER NOT NULL DEFAULT 1, pague INTEGER NOT NULL DEFAULT 1,
  codigo TEXT, minimo INTEGER NOT NULL DEFAULT 0 CHECK (minimo >= 0),
  acumula INTEGER NOT NULL DEFAULT 0 CHECK (acumula IN (0, 1)), bonus_bp INTEGER NOT NULL DEFAULT 0,
  inicio TEXT NOT NULL, fim TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'rascunho' CHECK (estado IN ('rascunho', 'publicada', 'encerrada')),
  encerrada_em TEXT, motivo_fim TEXT CHECK (motivo_fim IN ('data', 'estoque', 'manual')),
  reserva INTEGER CHECK (reserva >= 0), convite_id INTEGER UNIQUE REFERENCES convite(id),
  CHECK (inicio <= fim),
  CHECK (tipo NOT IN ('percentual', 'cupom') OR desconto_bp BETWEEN 1 AND 9000),
  CHECK (tipo <> 'leve_pague' OR (pague >= 1 AND leve > pague)),
  CHECK ((tipo = 'cupom') = (codigo IS NOT NULL)),
  CHECK ((estado = 'encerrada') = (encerrada_em IS NOT NULL)));
CREATE INDEX IF NOT EXISTS promocao_agenda ON promocao (canal_id, inicio, fim);
CREATE TABLE IF NOT EXISTS participante (
  promocao_id INTEGER NOT NULL REFERENCES promocao(id) ON DELETE CASCADE, produto_id INTEGER NOT NULL REFERENCES produto(id),
  preco INTEGER CHECK (preco > 0), cota INTEGER CHECK (cota > 0), vendidas INTEGER NOT NULL DEFAULT 0 CHECK (vendidas >= 0),
  entrou_em TEXT, saiu_em TEXT, motivo_saida TEXT CHECK (motivo_saida IN ('estoque', 'manual')),
  PRIMARY KEY (promocao_id, produto_id), CHECK ((saiu_em IS NULL) = (motivo_saida IS NULL))) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS participante_produto ON participante (produto_id);
CREATE TABLE IF NOT EXISTS venda (
  id INTEGER PRIMARY KEY, canal_id INTEGER NOT NULL REFERENCES canal(id), produto_id INTEGER NOT NULL REFERENCES produto(id),
  dia TEXT NOT NULL, qtd INTEGER NOT NULL CHECK (qtd > 0), receita INTEGER NOT NULL, lucro INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS venda_dia ON venda (canal_id, produto_id, dia);
`)
}
