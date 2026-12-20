# Agenda do salão — notas para o Claude Code

App instalável (PWA) de gestão de um salão de cabeleireiro: agenda, clientes, caixa, stock, contabilidade.
A dona do salão é a única utilizadora. **Responde sempre em português europeu (PT-PT), de forma concisa.**

- App publicada: https://filipa-droid.github.io/salao/ (GitHub Pages, publica a partir de `main`).
- Sem build, sem dependências: HTML + CSS + ES modules em JS puro.

## Regras que não se podem quebrar

- **Quando não souberes quanto vem na embalagem de um produto, pergunta à dona** (não inventes tamanhos). Na app, a Precificação também pergunta (`perguntaTam`) ao juntar um produto sem tamanho.

- **Os dados das clientes vivem só no aparelho (IndexedDB).** Nunca pôr dados reais de clientes no repositório (é público), em ficheiros de teste, em capturas de ecrã ou em serviços externos. Nomes e preços de produtos não são dados de clientes.
- Nunca incluir dados pessoais da utilizadora (email, etc.) em pedidos a serviços externos nem em commits.
- Há commits de outras pessoas no repositório (ex.: uma cópia de segurança para NAS). **Nunca descartar commits de outros**: antes de publicar, sempre `git pull --rebase`. Nada de `push --force` nem reescrita de histórico sem autorização explícita.
- Perguntar antes de mudanças grandes (ex.: sincronização online, que obrigaria a guardar dados de clientes fora do aparelho).

## Como publicar uma alteração

1. Editar os ficheiros.
2. **Subir a versão da cache em `sw.js`** (`const V = 'salao-vNN'`, atual: `salao-v149`). Se se criar um ficheiro JS novo, juntá-lo à lista `APP` em `sw.js`.
3. `git add -A && git commit` (autor `filipa-droid <filipa-droid@users.noreply.github.com>`).
4. `git pull --rebase && git push`.
5. Confirmar que o GitHub Pages publicou (`gh run list` / `gh api repos/filipa-droid/salao/actions/runs`). Se não aparecer nenhuma execução, fazer um commit vazio "Republicar".
6. No telemóvel, a app atualiza ao reabrir (às vezes é preciso fechar e abrir duas vezes).

## Testar localmente

```sh
python3 -m http.server 8765   # na pasta do repositório
```
Abrir http://localhost:8765. Para testes automáticos usar Playwright (viewport de telemóvel, ~390×844). `window.__app.db` está exposto para preparar dados de teste. Usar sempre **dados inventados**.

## Estrutura

| Ficheiro | O quê |
|---|---|
| `index.html`, `css/app.css` | Casca da app e todo o estilo (cores em variáveis `:root`) |
| `js/app.js` | Arranque, navegação entre ecrãs. **Não gravar dados no arranque** (com dois aparelhos entra em conflito): `series.prolongar()` corre só depois da 1.ª sincronização |
| `js/db.js` | IndexedDB: `put`, `del`, `all`, `get`, `settings()`, `saveSettings(patch)` (guarda a hora de cada campo em `settings._t`), `uid()`, `wipe()`, `onChange(fn)` → devolve função para cancelar, `applyRemote` (sincronização). `DB_VERSION = 4` (se a base no aparelho tiver versão mais alta, abre-a sem versão, sem perder dados). `del()` regista o apagado em `apagados` |
| `js/model.js` | Regras de negócio: marcações, preços, estados, cores (`stCls`, `isDesm`, `agendaDay`, `dayBlocks`, preços pessoais `priceFor`/`precosItens`, copiar/colar marcações) |
| `js/agenda.js` | Vista de dia/semana, barra de topo (setas, Hoje, calendário), legenda. Marcação com várias pessoas aparece num bloco por pessoa, nas horas dos serviços dela, e serviços sobrepostos (ou com intervalo) da mesma pessoa também ficam em blocos à parte (`M.partes(b)`), sobrepostos como marcações separadas; todos abrem a mesma marcação. A janela ao abrir alarga para mostrar marcações fora do horário |
| `js/marcacao.js` | Formulário de marcação e de bloqueio, ficha da cliente dentro da marcação (`verFicha`) |
| `js/caixa.js` | Pagamento de uma marcação e ações (falta, desmarcou, desmarcar, ocultar, repor; Ligar e «Mandar mensagem» → WhatsApp sem texto, pelo mesmo esquema dos lembretes) |
| `js/fechocaixa.js` | Fecho de caixa diário |
| `js/clientes.js` | Lista e ficha de clientes (`renderFicha`) |
| `js/stock.js` | Produtos, compras, consumos, contagem de stock. Ordem: categoria › marca (`sub`) › linha › número da cor crescente (`ordemNome`). Página do produto já abre com a edição à vista (`productForm(p, {into})`, rascunho guardado se a página se redesenhar; ao guardar volta à lista, na mesma posição — `stPos`). Na edição muda-se «Em stock» e «A uso»: acerta `ini.q` pela diferença; se tiver de tirar mais do que `ini.q`, o resto vai para um consumo «Acerto de stock» com a data de hoje (igual na contagem) |
| `js/contab.js`, `js/relatorios.js` | Despesas, contabilidade, relatórios |
| `js/precos.js` | Precificação (Menu › Serviços › Precificação): lista própria de serviços a precificar em `settings.precif.itens` = `[{id, nome, preco, min, sid?, prods:[{productId, q, un:'g'|'ml'|'pump'|'colher'|'uso'}]}]` (não é o precário: junta-se do precário — vem com preço, duração e `custoProd` antigo — ou escrito à mão). Produtos por baixo de cada serviço; custo = q × ml da unidade (`fator`: pump = `product.pumpMl` ou `precif.pump` 3 ml; colher de sopa = `precif.colher` 15 ml; g = ml) ÷ tamanho da embalagem (`tamNum`: campo «Tamanho» ou nome; se faltar escreve-se e grava em `product.tam`) × `S.precoUn`. Unidade «utilização» (`un:'uso'`, para styling: laca, spray, protetor térmico…; é a unidade por defeito desses): custo = q × preço ÷ `product.usos` (utilizações por embalagem); `estimaUsos(p)` sugere a média = serviços feitos (desde o 1.º consumo do último ano, que levam o produto na precificação: `sid` ou nome) ÷ (embalagens consumidas − 0,5 da que está em uso). Unidade por defeito: styling → ml com quantidade estimada por utilização (`estML`), champô → pump, máscara/tratamento → colher, resto g. Cada serviço e cada etapa tem «Guardar» (lê os campos e grava `ok:true`) → passa a lista só de leitura com os detalhes e «Editar» (tira `ok`). Duas abas: «Serviços» (`#/precos`) e «Etapas» (`#/etapas`, também no menu; `renderPrecos(el, ['etapas'])`). **Etapas** (lavagem, styling…: conjuntos de produtos gastos em cada etapa, não são serviços; criadas de início «Lavagem» vazia e `precif.kits = [{id, nome, prods, falta?}]`, ex.: «Styling básico liso», criado uma vez por `semeiaKits()` com id fixo `kit-styling-liso`, procurando no stock One United Redken 1,5 ml, Spray Osis Body 1,5 ml, Laca Freeze 2 ml, Spray brilho Subrina 1 ml, Sérum Oil Reflections 0,5 ml — ml por utilização estimados, a dona não quer escrever nº de usos; conjuntos antigos sem `v` passam de «utilização» a ml; os que não encontrar ficam em `falta` e procuram-se de novo ao abrir): juntam-se a um serviço pela pesquisa de produtos como `{kitId, q}` (q = vezes; custo = q × `kitCusto`). Cada serviço acaba numa «Avaliação de custos» (linhas de produtos com custo, «N minutos hands on» com o custo do salão só se contar despesas, Custo, Lucro, lucro por hora hands on). Lucro/hora = (preço − produtos [− salão]) ÷ horas hands on (`min`); referência = item base (`precif.base`, por defeito «corte normal») ou escrita (`lucroModo:'hora'`). «Despesas do salão» Não contar (defeito) / Contar (despesas do mês `dIn` + outros custos; horas abertas e ocupação pela agenda dos últimos 90 dias, `daAgenda()`). Não muda os preços do precário |
| `js/series.js` | Marcações em série (repetidas). Séries «para sempre» prolongam-se com id fixo `serie + '-' + data` (Mac e iPhone criam a mesma); `semRepetidas()` tira repetidas iguais e intactas (fica a lembrada, senão a de id menor) |
| `js/vagas.js` | Vagas reais com sobreposições (regras abaixo): `forma(items)`, `primeiraVaga(d, items, ini, fim)`, `livres(d)` |
| `js/espera.js` | Lista de espera: interpretar o texto («sábados de manhã ou quartas ao almoço, durante o mês»), ecrã por dia (botão ao lado do calendário), pergunta «tirar da lista?» ao marcar |
| `js/lembretes.js` | Lembretes por WhatsApp (sino na barra da agenda): marcações de amanhã (também as vindas da Zappy; nomes de serviços Zappy sem «NEW» nem preços), botão que abre o WhatsApp com a mensagem escrita (`settings.lembreteTxt`, com {nome} {dia} {hora} {servicos}; os serviços usam `service.nomeCli` se existir; importam-se em Serviços com `{app:'salao-servicos-nomes', nomes:{nome: nomeCli}}`); marca `booking.lembrete = timestamp`. Ao tocar num link wa.me com `data-nome` copia o nome da cliente (para guardar o contacto só no WhatsApp Business). Todos os links wa.me (também na lista de espera) abrem primeiro pelo esquema `whatsapp-business://send` (ou `whatsapp://`; `settings.waApp` = business|normal|link). Sem recurso automático ao wa.me: um temporizador cortava o aviso «Abrir na app?» do iPhone. O número no sino só aparece a partir das 08:00 da véspera. Não envia sozinho |
| `js/menu.js` | Menu, definições (horário de trabalho por dia: `settings.horario[0..6] = {ini,fim} | null`; `horaIni`/`horaFim` ficam como horário geral; ler com `M.horario(d)`/`M.horarioSemana()`), cores, cópia de segurança (exportar/importar JSON) |
| `js/util.js` | Utilitários (datas ISO, `enhanceDates`, folhas/sheets, etc.). No Mac, qualquer `<select>` só com horas («HH:MM») abre uma lista própria (`.tpop`) centrada na hora escolhida, com setas/Enter/Esc; no iPhone fica a roda do sistema |
| `js/sync.js` | Sincronização Mac ↔ iPhone pelo servidor (só nas apps nativas), aviso `#syncbar` |
| `ios/` | App nativa (iPhone e Mac via Mac Catalyst) que leva a app web lá dentro; ver `ios/README.md` |

### Stores do IndexedDB
`settings, clients, services, bookings, blocks, notes, products, purchases, consumptions, expenses, closings, caixas, espera, apagados`

### Modelo de dados (resumo)
- **Marcação** (`bookings`): `{data, inicio, clientId, famId, items:[{serviceId, pk?, nome, dur, preco, desl?, cid?, fid?}], estado: marcada|pre|falta|cancelada, desm?, pago:{metodo, itens, desconto, total, em, manual}, notas, serie, oculta, zappy}`.
  - `desl`: hora própria de um serviço, em minutos desde `inicio` (editável com 2 ou mais serviços; permite sobrepô-los). Sem `desl`, o serviço começa quando acabam os anteriores. Ler sempre com `M.itemHoras`/`M.bDur`, nunca somar durações; `M.acertaHoras(b)` normaliza.
  - `cid`/`fid`: serviço para outra pessoa do agregado (ficha `cid`, familiar simples `fid`); sem `cid` é para a pessoa da marcação. Usar `M.pessoas(b)`, `M.pesItem(b, i)`, `M.ePessoa`, `M.temCli`, e `M.valorDe(b, quem)` para a parte do valor de cada uma (não `b.clientId === id`). Quem paga (`M.pagador`): o familiar simples é sempre pago pela pessoa principal (`clientId`); a ficha completa paga o seu. Na caixa, com várias pessoas, há sempre «Separar pagamento»: ao receber, `M.separa` tira os serviços dessa pessoa para uma marcação à parte, com `pago.proprio` (aí o familiar simples conta como tendo pago o seu). Para mudar pessoas: `M.trocaPessoa`. Marcações à parte do mesmo agregado no mesmo dia (ex.: mãe e filha) pagam-se juntas na caixa de uma delas («Pagar também», `juntaveis(b)`): cada marcação fica com o seu `pago` (o desconto fica na que se abriu), ligadas por `pago.junto` (ids) e `pago.com` (id da que pagou); anular a principal anula as juntas. Nas vagas cada pessoa conta uma cadeira. `whoName` junta os nomes; `whoUm` é só a principal (lembretes).
  - `desm`: a cliente desmarcou mas a marcação fica visível na agenda (lilás). `isDesm(b) = estado==='cancelada' && desm && !pago`.
  - `zappy`: veio do histórico antigo; serviços Zappy ocultos têm `zappy:true`, `cat:'Serviços Zappy'`.
- **Preços pessoais**: `cliente.precos[chave]` (ver `M.pkSid`, `M.novaPk`, `M.priceFor`).
- **Lista de espera** (`espera`): `{clientId, famId?, txt, regras:[...], de, ate, notas, bk?, items?}`. `items` = serviço que quer (por defeito o último que fez; sem ele a vaga conta 30 min); `bk` = marcação já feita que quer antecipar ("Passar para este dia" muda essa). Pedidos com `ate` já passado apagam-se no arranque. Sugestões do dia (`cabemNoDia`, também o número no botão da agenda) = só quem cabe mesmo (`vagaPara` → `primeiraVaga` nas horas que disse); quem tem `bk` só aparece em dias ANTES dessa marcação. Quem pode mas não cabe fica num «ver» recolhido.
- **Sobreposições / vagas** (`js/vagas.js`, combinadas com a dona a partir da agenda de 2026): 2 cadeiras → nunca mais de 2 clientes ao mesmo tempo (tudo conta). Cada serviço tem mãos ocupadas e pode ter pausa: `service.pausa = {ini, fim, uma} | false`, `service.leve`, `service.sozinho` (editáveis em Serviços › Sobreposições; sem valor → padrão pelo nome). Padrões: balayage pausa a partir dos 90 min (express 75), 45 min no fim só para ela, só 1 cliente na pausa; cor (`pausa.cor`): outra cor/tratamento entra aos 30 min e as duas ficam +15 min no fim; corte ≤ 45 entra aos 20 min sem nada a seguir; corte ≤ 60 entra aos 20 min e fecha 20 min a seguir à cor; matização/tratamentos/correções (`pausa.trat`): a seguinte entra aos 20 min; outro serviço com pausa → fecham 15 min após o fim da que acaba mais tarde; corte ≤ 45 não fecha nada, corte ≤ 60 fecha 20 min a seguir (o tempo fechado fica em `seg` depois de `b0`); madeixa teste leve (não ocupa as mãos, propõe-se a meio de outra marcação); cortes > 60 min só para eles; corte, brushing, corte criança mãos o tempo todo. Interrupção curta tolerada: até 10 min de mãos com mãos, no total (um corte de 60 cabe em 50, não menos) (prefere sempre a hora sem interrupção). Em caso de dúvida, mostrar vaga a mais.
- **Bloqueios** (`blocks`): importam-se em Definições › Importar bloqueios (`{app:'salao-bloqueios', bloqueios:[{data, inicio, fim, motivo}]}`, sem repetir os que já existem); feriados em `feriados/feriados-AAAA.json` (dia inteiro 00:00–24:00, motivo «Feriado - nome»). Bloqueio que tapa o dia todo aparece no topo da diária e como «Feriado/Fechado» na semana. Repetição `rep` inclui `diario` (de `data` até `ate`, inclusive); exceções em `excl`.
- **Stock**: razão FIFO a partir de `product.ini {q, preco}` + compras + consumos.
  - `renov === false` → não renovável (ao chegar a 0 pergunta se passa a inativo); `inativo`; `base` (stock base), `min` (stock mínimo); `uso` (unidades abertas, "a uso").
  - `emStock = q − uso`. Baixo em stock = `emStock < min` (estritamente menos; só renováveis). O stock base não entra no aviso: serve para o botão «Fazer encomenda» (`faltaBase(p) = base − emStock`, por marca, copiar/partilhar a lista). Na encomenda aparece também uma nota com os não renováveis que já tiveram consumos (não se encomendam; vão ser substituídos).
- **Consumos** (`consumptions`): `{data, mes?, items:[{productId, nome, q}], serv?}`. `mes` ('AAAA-MM') = «Mês a considerar» (escolhido no formulário; por defeito o mês da data); os totais por mês usam `mesCons(c)`. Já não se escolhe serviço (registos antigos podem ter `serv`). Formulário de compras/gastos (`addSheet`): pesquisa própria (todas as palavras no nome/marca, sem datalist), um toque num resultado junta 1 un. (outro toque soma); quantidades com −/+ e preço editável na lista; nas compras «Juntar «texto»» para coisas fora do stock. Teclado (Mac): setas escolhem, Enter junta, Esc limpa; depois de juntar o foco volta à pesquisa com o texto (cursor no fim).
- **Caixa** (`caixas`): `{id:'cx-AAAA-MM-DD', v:2, data, em, linhas, total, tips, a?, b?}`. Por defeito = as marcações pagas desse dia, todas (também as vindas da Zappy), para bater com os relatórios; um pagamento já noutra caixa fechada não entra outra vez. `a`/`b` = período escolhido à mão. Um fecho nunca se refaz sozinho: se os pagamentos mudarem aparece o aviso com «Atualizar fecho». Tocar numa linha abre a marcação; «Editar pagamento» (`caixa(b, null, true)`) corrige valores e método sem anular (pagamentos vindos da Zappy têm método «Zappy»).

### Sincronização (apps do Mac e do iPhone)
- Ficheiro `agenda-sync.json` na pasta WebDAV da «Cópia no servidor» (NAS do Daniel). Lido/gravado pela ponte nativa (`syncLer`/`syncGravar` em `WebController.swift` → `NasBackup.swift`, com ETag; 412 = conflito → repete).
- Junção registo a registo por `updatedAt` (mais recente ganha; empate fica o local). **Definições juntam-se campo a campo** por `settings._t[campo]`; aparelho que nunca sincronizou (`salao.sync` sem `ok`) → as definições do servidor ganham. `apagados` (`{id:'store/id', at}`) ganha a alterações mais antigas e esquece-se ao fim de 1 ano. Importar/apagar tudo NÃO se propaga.
- O ficheiro tem `formato` (`FORMATO` em `sync.js`): subir quando os registos ganham campos novos; um aparelho com formato mais antigo não sincroniza e pede para atualizar a app. Ficheiro estragado → botão «Substituir pelo deste aparelho». 4 conflitos seguidos → aviso.
- Sincroniza ao abrir, 3 s após cada alteração, de minuto a minuto (GET com If-None-Match) e ao sair/voltar. Falha → aviso no topo (Mac: com botão Exportar cópia).
- Ecrã ≥ 1000 px: menu fixo à esquerda (`#side`), semana com 7 dias, folhas como painel à direita.
- Meio ecrã do Mac / iPad (600–999 px): largura toda (sem faixas vazias), semana com 7 dias, listas numa coluna até 820 px, menu em baixo.
- App nativa: links WhatsApp abrem por `WebController.openExternal` (no Mac `whatsapp-business://` e wa.me passam para `whatsapp://`, onde está o número do salão; sem a app → wa.me); `target=_blank` também abre fora. A página nunca rola: `keepPageAtTop()` repõe o `contentOffset` a zero fora do teclado (o cabeçalho ficava debaixo da barra de estado).

## Pendentes / ideias em aberto
- Lista de produtos para importar (o ficheiro de importação aceita `{app:'salao-produtos', produtos:[{nome, cat, sub, min, base, renov, preco}]}`). A importação também atualiza produtos que já existem (pelo nome; aceita `novoNome` para mudar o nome), sem mexer nas quantidades; aceita também `q` (unidades que tem, fechadas + abertas) e `uso` (abertas): aplicam-se a produtos novos e a produtos ainda sem compras nem consumos.
- Durações estimadas dos serviços Zappy podem precisar de correção.
- Ideias antigas não feitas: proteção da data da contagem de stock, bloqueio com PIN, cópias de segurança encriptadas.
