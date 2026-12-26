# ScorePlace 2027

## Edição de consulta

PDF de referência em `output/pdf/ScorePlace-2027.pdf`. O plano Markdown é a fonte atualizável do estado. O gerador `scripts/gerar_scoreplace_2027.py` contém o texto editorial da edição PDF e deve ser revisado junto ao plano antes de gerar uma nova edição. Registrar a data e o commit na revisão.

## Objetivo

Evoluir o ScorePlace com uma experiência simples e elegante, regras esportivas configuráveis e operação confiável. Medir resultados antes de ampliar decisões de arquitetura. Preservar dados, segurança e funcionamento durante a evolução.

Este é o plano central. O código e os testes comprovam o estado implementado. Decisões aprovadas ficam neste documento com sua origem. Propostas continuam propostas até serem aprovadas.

## Estado atual

- Fase atual — sistema compartilhado e migração incremental em andamento. A linha de base de campo continua pendente.
- Concluído — inventário estático inicial, relatórios de design e arquitetura e medições locais sintéticas.
- Concluído — recuperação local de conhecimento para agentes, com teste de origem, atualização e isolamento de arquivos.
- Concluídos localmente — pilotos comparáveis, decisão técnica incremental, tokens e catálogo inicial. Publicadas as entregas incrementais de tokens, placares e resultados. Permanecem a revisão visual humana abrangente, a validação de campo e a migração das jornadas restantes.
- Versão pública verificada em 25/12/2026 às 21:47 UTC — 2.8.30, commit 31b902190. Verificar a versão e o Git em cada sessão.

## Fontes

- [Diagnóstico visual](relatorio-redesenho-scoreplace.md)
- [Avaliação da arquitetura](avaliacao-arquitetura-scoreplace.md)
- [Contrato de design atual](sistema-design-scoreplace.md)
- [Skills próprias](../.agents/skills)
- [Recuperação de conhecimento](scoreplace-2027-conhecimento.md)

## Diretrizes

1. Questionar a direção antes de ampliar a execução. Comparar alternativas com os mesmos critérios e registrar as evidências.
2. Preservar identidade, autorização, privacidade, integridade de resultados, compatibilidade e recuperação.
3. Mostrar o essencial e permitir aprofundamento contextual. Manter navegação previsível e retorno acessível.
4. Usar capacidades configuráveis para todos os torneios. Exemplos não determinam regras pelo nome ou ID.
5. Medir contrastes, legibilidade, espaçamento, nomes longos e estados reais. Validar com pessoas e testes automatizados.
6. Evitar troca integral de tecnologia sem benefício medido e plano de reversão.

## Etapas

### 1. Linha de base — parcial

- Inventariar jornadas e restrições com origem, justificativa e impacto.
- Medir dispositivos representativos, rede, bytes transferidos, LCP, INP, CLS, erros, latência p95 e custos por jornada.
- Levantar consultas, listeners, contenção e recuperação de operações.
- Entrega — inventário e métricas reproduzíveis, com lacunas explícitas.

### 2. Protótipos — parcial

- Comparar Início, Torneios e Notificações em duas direções visuais.
- Usar nomes longos, placares, estados vazios e erros. Cada atleta ocupa sua linha no placar de notificações e os números têm destaque.
- Validar contraste, teclado, zoom, largura estreita e navegação.
- Entrega — protótipos navegáveis e registro da decisão visual do proprietário antes de alterar a identidade geral.

### 3. Pilotos técnicos — concluídos para o escopo do piloto

- Comparar frontend modular TypeScript e uma alternativa de componentes, incluindo React quando útil, com os mesmos cenários.
- Medir tamanho transferido, tempo de interação, acessibilidade, testes e manutenção.
- Entrega — decisão registrada com resultados, custo, riscos e reversão. Preservar Firebase e Capacitor durante o piloto.

### 4. Sistema compartilhado — parcial

- Definir tokens semânticos, componentes e estados a partir do piloto aprovado.
- Criar catálogo visual, capturas de referência com Playwright e verificações axe-core, com revisão manual.
- Definir regras de densidade, contraste, foco, textos longos e apresentação de placares.
- Entrega — componentes testados em telas reais e documentação conectada ao código.

### 5. Migração por jornada — parcial

- Migrar uma jornada por vez, com paridade funcional e compatibilidade de clientes.
- Verificar operações concorrentes, offline, permissões e atualização de cache.
- Publicar pelo processo existente após os gates do projeto. Registrar versão e verificação pública.
- Entrega — evidências por jornada e caminho de reversão testado.

### 6. Revisão operacional — parcial

- Comparar métricas com a linha de base, custos e incidentes.
- Investigar gargalos antes de considerar PostgreSQL ou outra infraestrutura.
- Revisar o plano quando evidências mudarem.

## Critérios de decisão

- Experiência — tarefas concluídas, clareza, legibilidade e acessibilidade.
- Engenharia — desempenho medido, confiabilidade, testabilidade e manutenção.
- Operação — custo total, observabilidade, segurança e reversibilidade.
- Uma alternativa só avança quando os resultados sustentarem a escolha. Não há escolha definitiva de framework ou de novo banco.

## Continuidade entre sessões e programas

1. Ler este arquivo, as skills pertinentes e o estado do Git antes de trabalhar.
2. Consultar fontes relevantes e confirmar o código atual. A busca local está descrita no guia de conhecimento.
3. Selecionar uma entrega pequena da etapa atual. Registrar responsável, branch e arquivos em trabalho quando houver trabalho simultâneo.
4. Executar verificações pertinentes. Registrar comandos, resultados, evidências e bloqueios reais.
5. Atualizar o estado e o diário abaixo. Distinguir proposta, decisão aprovada e fato verificado.
6. Não sobrescrever trabalho de outra sessão. Conferir mudanças concorrentes e reconciliar conflitos explicitamente.
7. Publicar somente no fluxo autorizado do projeto. Registrar commit, versão e verificação de produção quando ocorrer.

## Registro de decisões

| Decisão | Estado | Evidência |
| --- | --- | --- |
| Investigar arquitetura e design antes de uma migração ampla | Direção aprovada | Solicitação do proprietário nesta conversa |
| Modernização modular com TypeScript e Vite | Proposta | Avaliação de arquitetura |
| Adoção de React ou novo banco | Em avaliação | Exige piloto e métricas |

## Diário de continuidade

### Inicialização

- Base — relatórios estáticos existentes e versão 2.8.28 observada.
- Próxima entrega — inventário de restrições e protocolo de medição da linha de base.
- Limitação — sem métricas de produção suficientes para escolher um novo framework.

### Recuperação local

- Implementados índice lexical BM25, fontes explícitas, referências por linha e SHA-256.
- Verificado com `node tests/scoreplace-2027-knowledge.test.js` e consulta JSON local.
- A geração da resposta fica a cargo do agente da sessão. Não há serviço de embeddings nem integração ao aplicativo público.

### Edição PDF 1.0

- Entregue uma edição de consulta com direção, metas propostas, seis fases, contratos de produto, RAG e rotina de acompanhamento.
- Verificado PDF A4 de nove páginas por renderização. Atualizar a edição após mudanças relevantes no plano.

### Inventário da linha de base

- Executado `python3 scripts/scoreplace-2027-linha-base.py` na versão 2.8.28, commit 6138f7e09.
- Evidências e protocolo em [linha de base](scoreplace-2027-linha-base.md).
- Próxima entrega — medir jornadas em navegador de teste e registrar resultados e limitações.

### Ensaio local de navegador

- Executadas dez inicializações locais em Chromium com rede externa bloqueada. Amostras e limitações em [linha de base](scoreplace-2027-linha-base.md).
- As tentativas externas bloqueadas impedem usar os resultados como medida das jornadas reais.
- Próxima entrega — preparar ambiente isolado para medir as jornadas autenticadas, cache quente e interações.

### Piloto visual isolado

- Criado `prototypes/scoreplace-2027/index.html` com direções clara e azul para Início, Torneios e Notificações.
- Incluídos exemplos de rodadas em colunas, placares e retorno. As telas de criação e presença são apenas destinos de demonstração.
- `node scripts/scoreplace-2027-prototipo-test.cjs` passou em 390 e 1440 px para navegação, retorno, tema e largura.
- Capturas iniciais em `output/scoreplace-2027/`.
- Pendente — revisão visual do proprietário, completar cenários e acessibilidade, validar dados reais em ambiente isolado. Nenhuma mudança na aplicação publicada.

### Continuidade e placares

- Criada a skill `.agents/skills/scoreplace-continuidade-2027/SKILL.md`, ligada ao agente universal e às instruções do projeto.
- Aplicada uma mudança no código local de notificações. Parceiros aparecem em linhas próprias e os números recebem maior destaque.
- Passaram os testes de nomes e escape, placar estruturado, conhecimento, catálogo de testes e navegação do protótipo.
- Pendente — validar visualmente notificações integradas em ambiente isolado e seguir com os pilotos técnicos. Não houve publicação.

### Verificação visual do placar

- Ajustado o tamanho dos nomes por comprimento, preservando o texto e destacando os números.
- `node scripts/scoreplace-2027-placar-visual.cjs` passou em Chromium a 320, 390, 768 e 1440 px, usando a função de renderização e o CSS reais em uma página isolada.
- A verificação cobre hierarquia tipográfica e ausência de transbordamento nesse exemplo. A jornada autenticada e a publicação seguem pendentes.

### Retomada local

- A continuidade dispõe de uma automação local vinculada à conversa para retomar entregas pendentes quando a sessão não estiver executando.
- A automação consulta o plano e o Git antes de agir. Deve ser pausada após a conclusão comprovada ou quando não houver trabalho independente autorizado.
- Verificações adicionais passaram para identidade de participantes e navegação. A execução agendada depende da disponibilidade do dispositivo e do Codex.

### Jornadas isoladas e piloto TypeScript

- Renderizadas as views reais de Início, Torneios e Notificações com usuário sintético, sem acesso ao Firebase. Ver `scripts/scoreplace-2027-jornadas.cjs` e [amostras](scoreplace-2027-jornadas.json).
- Verificadas 12 combinações de tela e largura, sem transbordamento horizontal no cenário sintético. Torneios usa estado vazio. Não há teste de interações autenticadas ou dados reais nessa medição.
- Piloto de apresentação do placar em TypeScript estrito compara HTML com o código atual em quatro casos. Ver `scripts/scoreplace-2027-piloto-ts.cjs` e [resultado](scoreplace-2027-piloto-ts.json). A paridade é limitada aos casos testados.
- A compilação dos nove domínios existentes passou em `node scripts/build-domain.js --check`. A escolha de framework e a migração de produção permanecem abertas.

### Integração tipada e decisão de interface

- Integrado `src/domain/notification-score.ts` à view real de notificações pelo build existente.
- Paridade com a função anterior verificada em 154 casos e três lados vencedores. Verificação visual no Chromium e testes de notificações passaram.
- Comparados bundles isolados vanilla e React no mesmo cenário. A decisão incremental e os limites da medição estão em [decisão técnica](scoreplace-2027-decisao-ui.md).
- Próxima entrega — extrair tokens semânticos e validar os componentes compartilhados nas jornadas existentes. A publicação segue pendente.

### Tokens e acessibilidade das jornadas

- Centralizados os tokens em `design/scoreplace-tokens.json`. O gerador `scripts/scoreplace-design-tokens.cjs` sincroniza a seção correspondente do CSS e aceita `--check`.
- Os testes verificam a sincronização e os pares semânticos de contraste. Ajustadas as cores das ações de Início e Torneios.
- `node scripts/scoreplace-2027-jornadas.cjs --axe` executa axe-core nas views reais com dados sintéticos em quatro larguras. As 32 combinações, incluindo temas padrão e claro, passaram sem violações automáticas nos critérios selecionados. Ver [evidências](scoreplace-2027-acessibilidade.json).
- Transições foram desativadas na medição para avaliar o estado estável. A verificação não substitui testes manuais com teclado e leitor de tela, nem cobre uma sessão autenticada.
- Próxima entrega — criar catálogo visual conectado aos componentes de produção e verificar seus estados.

### Catálogo visual e suíte geral

- Catálogo em [capturas](../output/scoreplace-2027/catalogo/index.html), gerado com views reais e dados sintéticos. Regras em [design](../design/README.md).
- A primeira execução de `npm test` teve uma falha em 1.434 suítes. O teste de recuperação escrevia apenas em diretório temporário, mas o scanner do runner interpretou o nome da variável como raiz do repositório. A variável foi renomeada e a trava passou isoladamente.
- A suíte completa está sendo repetida. O resultado final deve ser registrado após a execução.

### Decisão do proprietário · revisão Claude · 25/12/2026

Toda entrega do programa exige aprovação explícita do Claude. Antes de editar, submeter o plano por `scripts/revisar-com-claude.sh plano`. Ajustar e reenviar até `VEREDITO: APROVADO`. Após implementar e testar, submeter o diff por `scripts/revisar-com-claude.sh diff`. Exigir `APROVADO` para o conteúdo atual antes de commit ou publicação. Mudanças posteriores exigem nova revisão.

O script registra e confere o fingerprint em `.claude/tmp` conforme `scripts/revisar.sh`. O gate genérico pode aceitar `RESSALVAS`, mas esse veredito não satisfaz a decisão do proprietário para este programa. Falha de login, cota e ausência de resposta não constituem aprovação. O interruptor geral permanece inalterado e não deve dispensar a revisão do programa. Não enviar credenciais ou dados pessoais. Se o revisor estiver indisponível, registrar a dependência e avançar apenas em trabalho independente que possa ser feito com autorização.

O plano desta regra recebeu aprovação do Claude. O diff anterior recebeu aprovação após inclusão do renderer no precache; a presente alteração documental exige nova revisão do diff.

### Medição sintética de jornadas

- Executado `node scripts/scoreplace-2027-jornadas.cjs --measure --axe` em 32 combinações de tela, largura e tema, com Chromium local, escala 1 e movimento reduzido.
- Cada cenário descarta dois aquecimentos e coleta 20 amostras. Mediana convencional e p95 pelo método nearest-rank. O JSON em [jornadas](scoreplace-2027-jornadas.json) registra o ambiente e os resultados.
- A inserção mede HTML previamente gerado, layout e dois quadros. O teclado mede do evento até dois quadros. São medidas sintéticas locais e não representam INP de campo ou tempo de geração do template.
- Nenhuma tentativa de rede externa foi observada. O axe rodou depois das amostras e não encontrou violações graves ou críticas. O ensaio completo fica fora do npm test. O teste rápido de agregação integra o runner.
- Os p95 observados variaram de 15,5 a 17 ms para inserção e de 15,6 a 17,5 ms para teclado. São resultados deste ambiente, sem limiar de aprovação de tempo.

### Resumo de resultados em Novidades

Cards confirmados reutilizam a fase, o número e a data de Últimos resultados. O torneio de referência acompanha o item, inclusive quando apenas acompanhado ou organizado. Parciais e pendentes mantêm sua apresentação. Sem data de resultado, permanece o carimbo relativo. O teste de renderização cobre os três estados e W.O.

### Ensaio de reversão estática

- `node tests/scoreplace-2027-reversao.test.js` verifica versões divergentes, cache, assets e alterações na lista de arquivos. Integra o runner em qualquer ambiente.
- `node scripts/scoreplace-2027-reversao-historico.cjs` alterna arquivos extraídos de a1d56f092 e 561aa2700 em diretório temporário. A execução local passou, incluindo hashes e links simbólicos. Sem histórico, informa SKIP.
- O ensaio não restaura dados, regras ou funções e não executa publicação. A reversão operacional desses serviços exige seus procedimentos próprios.

### Edição de consulta 1.7

Verificação em 25/12/2026 às 21:47 UTC — version.txt público 2.8.30 e origin/main 31b902190. O preflight completo passou e o fluxo oficial confirmou a publicação. Consultar o domínio e o Git para o estado atual.

<!-- pdf-edicao-1.7 -->
- **Medição sintética** — O ensaio de jornadas coletou 20 amostras após dois aquecimentos em 32 cenários. O p95 variou de 15,5 a 17 ms para inserção e de 15,6 a 17,5 ms para teclado. Os dados e limites estão em docs/scoreplace-2027-jornadas.json. Não são métricas de campo.
- **Revisão e resultados** — O gate de revisão cruzada do CLAUDE.md exige APROVADO para plano e diff. Novidades reutiliza número, fase e data dos resultados confirmados. Pendentes e parciais preservam o carimbo relativo.
- **Reversão estática** — O ensaio alternou arquivos dos commits a1d56f092 e 561aa2700 com hashes verificados. Testes sintéticos cobrem versões, cache e arquivos ausentes. Não restaura dados, regras ou funções.
- **Estado observado** — Em 25/12/2026 às 21:47 UTC, o domínio servia 2.8.30 e origin/main apontava para 31b902190. O preflight completo passou. O Markdown registra o estado atual de cada entrega.
<!-- /pdf-edicao-1.7 -->

### Revisão operacional da publicação 2.8.30

- Consulta pública em 25/12/2026 às 21:47 UTC confirmou version.txt 2.8.30, dashboard.js com HTTP 200 e cache-control no-cache. Uma requisição ao JS transferiu 198.847 bytes em 0,785 s. A amostra isolada não representa percentis nem experiência autenticada.
- O preflight de 1.437 suítes passou e o fluxo oficial verificou a versão publicada. O backup ficou alinhado a 31b902190.
- Custos, leituras e escritas por jornada em produção e métricas de campo seguem indisponíveis nesta revisão. Não foram estimados como zero. A validação visual humana abrangente e a migração das demais jornadas seguem abertas.

### Retorno e teclado

O ensaio Chromium usa HTML real de _renderBackHeader e CSS da aplicação em 320, 390, 640, 768 e 1440 px. Após rolagem o retorno permanece visível e clicável, com foco por Tab. A largura de 640 px aproxima o reflow de 200% em 1280 px, sem simular o zoom real do navegador. Alvos medidos de 44 px nas três larguras menores e 32 px nas maiores. Leitor de tela e avaliação humana seguem pendentes.

### Observação agregada do Firestore

Em 25/12/2026 às 22:08 UTC, a conta de serviço consultou Cloud Monitoring para scoreplace-app na janela móvel de 24h. Foram observadas 265.708 leituras e 361 escritas. A série de exclusões estava indisponível. O resultado é agregado por projeto e pode sofrer atraso de ingestão. Não atribui operações a jornadas, bancos ou coleções e não determina custo exato.

A coleta manual usa `node scripts/scoreplace-2027-monitoramento.cjs`. A credencial de serviço deve estar em GOOGLE_APPLICATION_CREDENTIALS ou no caminho persistente do projeto. A saída contém apenas intervalo, totais e status. O teste usa respostas simuladas, sem rede. A coleta não integra deploy ou hooks.

### Laboratório de carregamento por jornada

O ensaio `node scripts/scoreplace-2027-lab.cjs` serve as views sintéticas e CSS por HTTP local. Cinco pares por view e largura 390/1440 px usam contexto novo no frio e segunda navegação no quente. O JSON [laboratório](scoreplace-2027-lab.json) registra bytes por recurso, LCP, CLS, navegação, erros e versões. O p95 nearest-rank com cinco amostras é o máximo e serve como indicação.

O ensaio não inclui o JavaScript da aplicação no navegador, autenticação, rede móvel ou INP de campo. Os bytes são do documento sintético e CSS. A medição anterior do shell completo permanece em docs/scoreplace-2027-navegador.json. A consulta de descritores customizados do Cloud Monitoring em 25/12/2026 não encontrou métricas de Web Vitals no projeto. A validação de campo permanece aberta.

### Comparação navegável das direções visuais

O protótipo em prototypes/scoreplace-2027/index.html permite alternar Clara e Azul sobre os mesmos dados fictícios. Início preserva as três seções da Hero Box, navegação inferior e retorno nas páginas internas. Torneios permite abrir jogos e resultados e experimentar presets editáveis com categoria opcional. A criação é ilustrativa e não define a ordem do editor de produção.

O comando `node scripts/scoreplace-2027-prototipo-test.cjs` passou em Chromium nas larguras 390 e 1440, nos dois temas e estados normal, vazio, carregando e erro. O ensaio verificou navegação, foco visível no primeiro controle após o seletor de tema, retorno por Escape fora dos campos de edição na criação e na confirmação, ausência de overflow, categoria opcional e axe WCAG A/AA sem violações ou contraste inconclusivo nas páginas e estados percorridos. A checagem de contraste inclui a cor de texto escura sobre rgb(238,233,247). Os cenários são locais e sintéticos.

A avaliação humana permanece pendente. Percorrer criação, lista e resultados com nomes longos em celular e desktop nas duas direções, comparando localização, leitura e densidade. A decisão de identidade geral cabe ao proprietário. Não há medição com usuários reais ou dispositivos físicos neste ensaio.

O Hosting inclui a demonstração em [/prototypes/scoreplace-2027/index.html](/prototypes/scoreplace-2027/index.html) com somente index.html, app.js e style.css. O build nativo não inclui a demonstração. A página requer conexão para acesso inicial e não integra o cache offline do aplicativo. Azul é o tema inicial da demonstração e não representa uma decisão visual do proprietário.

### Edição de consulta 1.8

<!-- pdf-edicao-1.8 -->
- **Publicação verificada** — Em 25/12/2026, origin/main 25f2c1b164b1d396b57544b5e72e643e3cad8ab8 e versão pública 2.8.30. O fluxo oficial passou. Os três arquivos do protótipo público têm SHA-256 iguais às fontes.
- **Protótipos** — Acesse scoreplace.app/prototypes/scoreplace-2027/index.html. Alterne Azul e Clara para comparar as mesmas tarefas. A direção visual geral depende da decisão do proprietário. A URL sem barra redirecionou com HTTP 301.
- **Verificações** — Build nativo sem protótipo, build web com 39 verificações, Chromium em dois temas, quatro estados e duas larguras. Axe, contraste e navegação passaram. A demonstração usa dados fictícios e requer conexão para acesso inicial.
- **Pendências** — Avaliação visual humana, testes em dispositivos reais e métricas de campo e custos por jornada continuam abertos. A migração das demais jornadas não está concluída. O plano central mantém os critérios e o diário.
<!-- /pdf-edicao-1.8 -->

### Históricos com divulgação progressiva

O histórico de locais e as cinco apresentações de Torneios Disputados usam sp-disclosure. O histórico de atividades preserva montagem no primeiro toggle e a paginação interna. O teste tests/historicos-disclosure.test.js cobre a estrutura e o hook. Com SP_DISCLOSURE_BROWSER=1, verifica teclado e largura no Chromium em dois temas.

### Filtros do histórico de jogos

A origem permanece visível e modalidade, local e competição ficam em Filtros, com contador de seleções. A barra preserva os filtros e a contagem de jogos. O teste tests/historico-filtros-progressivos.test.js verifica a estrutura e, com SP_HIST_BROWSER=1, a navegação e os estados em Chromium.

### Inscritos sem espaçador invisível

Os cartões de inscritos deixam de renderizar um seletor oculto para categorias ausentes. Os controles reais de gênero e categoria e a edição em lote permanecem. O teste tests/inscritos-categoria-compacta.test.js cobre organizador e visitante com e sem múltiplas categorias.

### Edição de consulta 1.9

<!-- pdf-edicao-1.9 -->
- **Publicação** — Em 25/12/2026, a versão pública verificada foi 2.8.33, commit 7478daf3d. O fluxo oficial concluiu e o backup ficou alinhado.
- **Históricos** — A versão 2.8.31 migrou históricos de locais e torneios disputados para expansão compartilhada. A 2.8.32 agrupou filtros secundários do histórico de jogos. Chromium validou filtros, teclado e estados em 390 e 1440 px nos dois temas.
- **Inscritos** — A 2.8.33 removeu um seletor invisível usado como espaçador. O teste isolado cobriu quatro estados de permissão e categoria. Chromium verificou 16 combinações de largura, tema e estado sem transbordamento.
- **Pendências** — A identidade visual geral depende da avaliação do proprietário. Permanecem abertas a migração das demais jornadas, a validação com pessoas e dispositivos reais e as métricas de campo e custos por jornada. O plano central registra as evidências atuais.
<!-- /pdf-edicao-1.9 -->

### Matriz de jornadas

[scoreplace-2027-rotas.json](scoreplace-2027-rotas.json) inventaria as rotas declaradas no router e registra orientação, evidência parcial ou lacuna. A classificação é uma proposta de auditoria, não uma confirmação de migração visual. O teste tests/scoreplace-2027-rotas.test.js exige correspondência de rotas e existência das referências. Atualize a matriz ao alterar o router e valide cada jornada antes de marcar sua conclusão.

### Acessibilidade da Central de Ajuda

Os assuntos usam botões de expansão com estado acessível sincronizado na busca. As notas de versão preservam o carregamento sob demanda. O teste tests/ajuda-teclado.test.js verifica a estrutura e, com SP_HELP_BROWSER=1, teclado, busca e notas em Chromium.

### Compressão do build

O [ensaio reproduzível](scoreplace-2027-compressao.json) compara 147 scripts locais do HTML com o build Vite atual e uma alternativa esbuild sem minificação de sintaxe. Executar `node scripts/scoreplace-2027-compressao.cjs` reconstrói o Hosting localmente e imprime JSON. O build atual soma 2.033.111 bytes gzip e 1.729.975 Brotli por arquivo. A alternativa soma 2.053.068 e 1.737.993, respectivamente. Manter o build atual. Os totais usam gzip 9 e Brotli 11 e não representam transferência real.

Uma comparação pontual do shell em Chromium, em 390 e 1440 px, observou DOM resumido igual e nenhum erro de página nas duas variantes. A rede externa foi bloqueada e houve milhares de tentativas bloqueadas. O ensaio não cobre autenticação, interações completas, dispositivos reais ou equivalência semântica geral. Não foi publicada alteração de runtime para esta comparação.

### Movimento na Presença

O gráfico de movimento do dia fica em expansão opcional. Local, modalidades, ações e listas permanecem visíveis. O teste tests/presence-chart-disclosure.test.js verifica o ID único e a estrutura expansível. O gráfico usa dimensões CSS, sem medir o contêiner oculto.

### Ferramentas do organizador

As ações de operação do torneio permanecem visíveis. Ferramentas complementares ficam em Mais ferramentas, com estado preservado ao redesenhar o mesmo torneio. O ramo exclusivo de reabertura permanece visível. O teste tests/organizer-progressive-tools.test.js renderiza papéis e estados sintéticos. A frequência de uso das ferramentas ainda precisa de validação humana.

### Publicação das ferramentas do organizador

Em 26/12/2026 UTC, a versão pública 2.8.36 foi confirmada em version.txt, js/views/tournaments.js e js/i18n-pt.js. O fluxo oficial concluiu com preflight verde e backup alinhado ao main 05d7604fc naquele momento.

Os testes organizer-progressive-tools, avancar-de-fase-e-um-botao-so e torneio-abandonado passaram. O primeiro também passou em Chromium a 390 px. A frequência de uso das ferramentas ainda não foi medida com organizadores.

### Legibilidade da exploração de torneios

A lista preserva nomes completos e permite quebra dos metadados. O status continua textual. A consulta, os filtros e a navegação mantêm as regras existentes. O teste tests/todos-torneios-legibilidade.test.js cobre renderização, escape, filtro e navegação com dados sintéticos.

Em Chromium, a comparação antes e depois usou 320, 390 e 1440 px nos temas claro e escuro. Não houve transbordamento horizontal da página. O contraste computado dos metadados foi de pelo menos 6,27:1 e o do status de pelo menos 7,88:1. A verificação é sintética e não cobre a sessão autenticada.

### Formatos para conhecimento

Skill scoreplace-formatos-conhecimento e política proposta em docs/scoreplace-2027-formatos.md orientam a escolha entre Markdown, PDF, DOCX e planilhas. O índice local inclui somente as fontes Markdown revisadas. Originais permanecem no armazenamento autorizado. Não há conversor automático ou validação de Docling nesta entrega. O teste tests/scoreplace-formatos-conhecimento.test.js verifica recuperação, fontes e links.

### Pessoas na exploração

A seção dos locais preferidos permanece aberta. Quando há pessoas nesse grupo, os demais locais ficam em expansão acessível com contagem. Busca e filtros abrem a expansão por padrão, respeitando a escolha manual durante a sessão. Sem grupo prioritário, a lista permanece aberta. Gênero e habilidade agora são aplicados conforme o contrato dos cartões de exploração.

O teste tests/todas-pessoas-progressivas.test.js cobre agrupamento, busca, ordenação, filtros e escolha de expansão com dados sintéticos. O ensaio scripts/scoreplace-2027-pessoas-visual.cjs verificou abertura por teclado e largura em Chromium a 320, 390 e 1440 px nos temas claro e escuro. A sessão autenticada e a frequência de uso ainda exigem validação.

### Sugestões de locais

Sugestões do Google ficam em expansão quando há locais preferidos ou cadastrados. Sem fontes locais, ficam abertas. O carregamento continua visível e a escolha manual é mantida no contexto da busca. O foco do resumo é restaurado ao atualizar a lista. O mapa, GPS e as consultas permanecem iguais.

O teste tests/venues-disclosure.test.js cobre estados, contexto e foco. O ensaio scripts/scoreplace-2027-locais-visual.cjs verificou teclado e largura em Chromium a 320, 390 e 1440 px nos dois temas. O contraste sintético do resumo foi de 5,79:1 ou superior. A jornada autenticada e os mapas reais permanecem pendentes.

### Recibo de salvamento da ficha

A ficha mostra o resultado dos comandos separados de configuração, personalização e TV. A execução para na primeira falha. Os comandos posteriores ficam pendentes. O teste tests/tournament-save-receipt.test.js verifica ordem, falhas e ausência de alteração. A confirmação do comando não comprova todos os efeitos no servidor. Atomicidade e repetição segura de comandos continuam pendentes.

### Edição de consulta 2.1

<!-- pdf-edicao-2.1 -->
- **Publicação** — Em 26/12/2026 UTC, a versão pública 2.8.40 foi confirmada em version.txt. O fluxo oficial concluiu o preflight e alinhou o backup ao commit 5d0c73c5d.
- **Ficha** — O recibo distingue comandos concluídos, falhos e pendentes. Os testes dirigidos e o preflight passaram. Atomicidade entre comandos e repetição segura continuam sem comprovação.
- **Conhecimento** — Markdown é a fonte textual versionada do RAG. PDF serve à distribuição, Word à colaboração e planilhas aos cálculos. Os originais autorizados são preservados. A conversão automática não foi implantada.
- **Pendências** — A decisão visual do proprietário, validação com pessoas e dispositivos reais, métricas de campo e custos por jornada seguem abertas. A matriz de jornadas contém evidências parciais.
<!-- /pdf-edicao-2.1 -->

### Densidade de notificações

A mensagem e os metadados compartilham a linha quando há espaço. Ações preservam alvos de 44 px e quebram em linhas. O limiar de leitura por permanência permanece igual. O teste tests/notificacoes-densidade-browser.test.js percorre 320, 390 e 1440 px em dois temas. Contraste e leitura por permanência passaram nos testes dirigidos. Os dados são sintéticos e a verificação autenticada permanece pendente.

### Modalidades da Presença

O seletor mostra a seleção no resumo e abre opções sob demanda. A seleção mantém ao menos uma modalidade. O teclado preserva foco e estado aberto após alternar. O teste tests/presence-modalidades-browser.test.js cobre três larguras e dois temas. Os testes de presença e contraste passaram. A sessão autenticada permanece pendente.

### Publicações de notificações e Presença

Em 26/12/2026 UTC, version.txt confirmou 2.8.42, commit fd92aa753. O fluxo oficial concluiu e o backup ficou alinhado. A versão 2.8.41 publicou os metadados compactos das notificações. A 2.8.42 publicou a seleção progressiva de modalidades da Presença. A matriz registra os testes sintéticos das duas jornadas. A validação autenticada e de campo continua pendente.

### Edição de consulta 2.2

<!-- pdf-edicao-2.2 -->
- **Publicação** — Em 26/12/2026 UTC, version.txt confirmou 2.8.42. O corte fd92aa753 concluiu o preflight e o backup foi alinhado. A 2.8.41 compactou notificações.
- **Presença** — A 2.8.42 recolhe modalidades sob demanda e preserva foco e seleção. Os testes Chromium cobrem três larguras e dois temas com dados sintéticos.
- **Ficha** — O salvamento conjunto está em worktree local e não foi publicado. A revisão do corte apontou risco de arquivos órfãos no Storage. A decisão sobre a política permanece pendente.
- **Pendências** — Identidade visual geral, testes com pessoas e dispositivos reais, métricas de campo e custos por jornada continuam abertos. A matriz registra evidências parciais.
<!-- /pdf-edicao-2.2 -->

### Diagnóstico local por jornada

O diagnóstico opcional agrega snapshots instrumentados por rota e origem sem persistência ou rede. O teste tests/scoreplace-fs-jornada.test.js verifica isolamento e rótulos. Consulte [protocolo e limites](scoreplace-2027-diagnostico-jornada.md). Cobrança real e custos por jornada permanecem sem comprovação.

### Publicação do diagnóstico local

Em 26/12/2026 UTC, version.txt público confirmou 2.8.43. O deploy oficial concluiu o preflight e alinhou o backup ao commit a918286b9. O diagnóstico atribui snapshots instrumentados à rota no instante da chamada, inclusive eventos de listeners após navegação. Não comprova faturamento nem métricas de campo.

### Categorias de troféus

As categorias iniciam recolhidas e exibem contagem de conquistados entre os troféus visíveis. Categorias sem itens visíveis não aparecem. A seleção aberta é preservada ao renderizar novamente a mesma página. O teste tests/trophies-disclosure-browser.test.js verifica teclado, largura e itens ocultos em Chromium, em dois temas. A validação autenticada permanece pendente.

### Publicação de categorias de troféus

Em 26/12/2026 UTC, version.txt público confirmou 2.8.44. A saída do deploy oficial confirmou o corte 59235fff9eabf9aac067f361fa578deb15fd07fb e o backup alinhado. A validação autenticada permanece pendente.

### Prévia de fase legível

A prévia reutiliza a numeração da súmula, identifica a posição quando não há número e separa os nomes. Placar incompleto aparece como pendente, preservando zero. O teste tests/phase-preview-route.test.js cobre dados sintéticos e navegação cancelada. A validação humana e autenticada permanece pendente.

### Avisos antigos de chave decidida

A v2.8.46 publicou a prévia de fase legível. O preflight passou em 1.459 suítes e o backup ficou alinhado ao corte b18000914.

O processamento de abandono corrige avisos existentes do sistema quando a chave instalada tem resultados comprovados. A transação relê torneio, jogos e aviso, preserva leitura e data e não envia push. A apuração segue no botão Encerrar Torneio. Avisos já lidos não voltam a ser destacados. A prova é restrita a classificatória de rodada única seguida de eliminatória instalada, sem categorias múltiplas ou Rei/Rainha. Outros formatos exigem prova própria.

### Navegação da ficha de jogo

O corte 0b4556dc publicou a correção da função de avisos e alinhou o backup. Na ficha de jogo, respostas de leitura só atualizam a renderização corrente. O teste tests/match-route-cold-depth.test.js cobre respostas fora de ordem, reabertura do mesmo jogo e saída da rota. A validação autenticada permanece pendente.

### Placar compartilhado na ficha de jogo

A ficha usa o componente de placar para sets, com nomes em linhas e números destacados. Tiebreaks são preservados. W.O. mantém a apresentação que identifica ausentes. O teste tests/match-route-cold-depth.test.js cobre dados e navegação. O ensaio scripts/scoreplace-2027-placar-ficha.cjs verificou contraste e largura em Chromium em dois temas e três larguras. Dados sintéticos, validação autenticada pendente.

### Entrada, busca e notificações
A revisão local cobre seções clicáveis sem ações aninhadas, último confronto com nomes e resultado, slogan oficial, controles de busca e ordenação e contexto de torneio e rodada nas notificações. O teste de entrada verifica contraste mínimo de 4,5:1 das cores de resultado nos fundos azuis. Publicação e validação autenticada permanecem pendentes.
