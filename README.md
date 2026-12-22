# Gestor de Promoções

Agenda de promoções por canal que mostra onde duas ofertas se cruzam e barra a combinação que fica abaixo da margem mínima.

![Agenda: promoções por canal, com os dias abaixo do piso e em disputa marcados](docs/inicio.png)

A loja, os produtos, os canais, as taxas e as vendas são fictícios. Não há integração com nenhum marketplace: convites e vendas são simulados no próprio app.

## O que faz

- **Agenda**: linha do tempo por canal. Cada promoção é uma etiqueta, com os dias em conflito marcados nela. O conflito pode ser resolvido ali mesmo, tirando itens ou desligando o acúmulo.
- **Tipos**: percentual, preço fixo por item, leve X pague Y e cupom, com limite por item e estoque reservado.
- **Itens em lote**: a margem aparece enquanto se digita. Quem fica abaixo do piso é recusado, com o menor preço que passaria.
- **Preço “de”**: menor etiqueta praticada no canal nos 30 dias antes do início. Se a oferta não é menor que isso, o app avisa que não há “de” para anunciar.
- **Encerramento** por data, por estoque ou à mão.
- **Resultado**: unidades, receita e lucro contra o que os mesmos itens vendiam antes.
- **Convites de campanha**: aceitar ou recusar item a item, com preço próprio até o teto do canal. Os aceitos viram uma promoção.
- **Simular venda**: mostra todas as combinações possíveis de uma compra e qual vale. Registrar a venda baixa o estoque.

![Rascunho que passa sozinho e fura o piso somado a outras duas promoções](docs/promocao.png)

![Convite de campanha com itens abaixo do piso](docs/convite.png)

## Como rodar

Precisa de Node 22.18 ou mais novo e pnpm.

```sh
pnpm install
pnpm build
pnpm start      # http://localhost:3000
```

Para desenvolver, `pnpm dev` abre a interface em http://localhost:5173 com a API na porta 3000. O banco é um arquivo SQLite (`app.db`), criado com dados de exemplo em volta do dia de hoje.

### Demo no navegador

`pnpm build:demo` gera `dist-demo/`, uma página estática em que a mesma API roda dentro do navegador, sobre SQLite em WebAssembly. Recarregar a página volta aos dados de exemplo.

## Decisões técnicas

**O piso vale para a pior compra, não para a promoção.** Um “4 por 3” e um cupom de 10% podem passar sozinhos e furar juntos. `src/core/cotacao.ts` monta as compras que mudam a conta (cada cupom, ou nenhum, com cada quantidade que fecha um leve e pague) e `src/core/conflitos.ts` repete isso em cada trecho da agenda em que o conjunto de promoções muda. Publicar, prorrogar ou editar roda dentro de uma transação: se surgir uma combinação abaixo do piso que não existia, tudo é desfeito. Custo, preço e taxa podem mudar livremente, e aí o furo aparece como alerta.

**Uma regra de acúmulo só.** As promoções que acumulam valem juntas, numa ordem fixa (preço fixo, percentual, leve e pague, cupom); cada exclusiva vale sozinha; o cliente leva o menor total. Só entra um cupom por compra. O mesmo código decide a venda, o conflito e a prévia na tela.

**O histórico de preço é reconstruído, não gravado.** Só os reajustes do preço cheio ficam no banco. A etiqueta de cada dia sai deles e dos períodos em que cada item esteve em promoção, então não há rotina diária que possa falhar e deixar buraco. O preço disso é que uma promoção no ar não pode mudar de desconto, porque mudaria o passado: só o fim e os itens mudam. A precisão é de um dia, e dois reajustes no mesmo dia deixam só o último. Cupom e leve e pague não entram no “de”, porque não mexem na etiqueta.

**A linha de base respeita o dia da semana.** O esperado usa até 28 dias sem outra promoção de preço, buscados nos 56 anteriores, e compara sábado com sábado. Com menos de 7 dias limpos o item fica fora da conta, em vez de ser comparado com zero. Isso não isola a causa: sazonalidade, falta de estoque e a venda que só foi antecipada continuam misturadas no resultado.

**Não há agendador.** Início e fim são derivados do dia, no fuso de São Paulo. Quem esgota sai na hora da venda ou no acesso seguinte.

O que ele não resolve: carrinho com vários produtos (o mínimo do cupom olha um item por vez na simulação, e é dado como atingido ao conferir o piso), frete, comissão por faixa de preço, promoção por hora e login. O critério dos 30 dias é uma escolha do app, não orientação jurídica.

## Estrutura

```
src/core/     regras puras: margem, acúmulo, conflitos, histórico, resultado
src/server/   esquema, dados de exemplo e rotas (Hono + SQLite)
src/web/      telas em React; a prévia em lote usa o mesmo core da API
src/demo/     adaptador de banco para o navegador
tests/        regras e API
```

## Testes

`pnpm check` roda tipos, testes e build. `CHROMIUM=/caminho/do/chromium pnpm captura` refaz as imagens de `docs/` e falha se houver erro no console ou rolagem lateral.

## Licença

MIT
