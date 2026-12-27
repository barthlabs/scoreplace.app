---
name: scoreplace-sistema-design
description: Definir e manter a arquitetura de informação, os padrões de interação e o sistema visual do Scoreplace. Use ao desenhar ou alterar jornadas, telas, componentes, marca e opções de apresentação.
---

# Sistema de design do Scoreplace

O sistema de design inclui a compreensão das opções e do estado pelo usuário: visão geral das dimensões configuráveis, valores atuais e pendências; detalhes abertos conforme a necessidade; retorno claro ao resumo. Especifique dependências, erros e consequências das escolhas antes de fixar a apresentação. O inventário de capacidades do código ajuda a conferir o que existe, mas não determina sozinho a sequência de decisões.

Use `docs/spec-visao-geral-ficha-torneio.md` como contrato de apresentação da ficha única. Cada bloco precisa mostrar valor efetivo, aplicabilidade, alteração local, impedimento e recibo, lendo a mesma intenção canônica que seu editor. O `<details>` de inscrição, o resumo da TV e o recolhimento próprio da Fase 1 são exemplos parciais, não um sistema completo. Preserve foco, anúncio de expansão e dados editados ao abrir/fechar; não derive a ordem futura da posição atual do HTML.

Antes de desenhar o resumo de uma dimensão, percorra a matriz de fontes dessa spec: compare valor salvo no servidor, rascunho local e resultado efetivo da validação/compilação. Mostre quando preço de inscrição emitida, grade publicada ou placar oficial são fatos diferentes da configuração editável. Um resumo não pode ler apenas `phases[]`, `startDate` ou um rótulo de categoria quando a decisão canônica está em `fmt2`, `scheduleWindow` ou no ID estável. Não crie campos de resumo persistidos sem necessidade comprovada.

No editor da TV, a seção expansível “Últimos resultados” resume a escolha e permite mostrar ou ocultar resultados por fase e categoria. Explique que a ocultação não invalida placares. Mostre seleções de categorias removidas para revisão, sem apagá-las ao abrir. A posição definitiva dessa decisão na jornada do organizador continua pendente do novo design system.

No editor de composição da TV, diferencie o layout salvo, o rascunho e o layout automático efetivo. Abrir o editor ou salvar outro campo não materializa o padrão automático. Mostre a prévia com o renderizador No Ar, permita escolher um modelo visual editável e controlar a densidade de quadras, classificação, resultados e próximos jogos durante um torneio. A densidade é uma preferência visual validada e salva fora do documento principal do torneio; a ausência equivale ao padrão. Use seletores com fonte, contraste, tamanho e foco legíveis em vez de `<select>` nativo sem estilo.

Na apresentação de patrocinadores da TV, não mostre um ajuste só porque há um campo com o mesmo nome no documento. Confirme qual consumidor e qual política de tempo o controle altera: telas genéricas de grupo usam duração individual, enquanto a composição histórica adapta um ciclo às quadras ocupadas. Antes de oferecer ambos os modos a qualquer organizador, especifique distribuição das artes, logo, espaços vazios e consequência de cada ajuste. Ver `docs/spec-patrocinadores-tv.md`.

O fluxo anterior de decisões do organizador, registrado historicamente em `docs/contrato-fases-e-sorteios.md`, foi rejeitado pelo proprietário. Não o reutilize como referência de ordem ou desenho. A nova ordem será construída com ele, linha a linha, no trabalho do design system; até lá, marque-a como pendente. Não apresente como aprovado um fluxo inferido de telas ou código existentes.

Nesse trabalho, cada decisão configurável deve aparecer uma vez e ter uma fonte persistida. Organize o percurso por dependências compreensíveis: existência e estrutura das fases, formação de participantes/equipes e confrontos, critérios de classificação e avanço, configuração da eliminatória e pontuação própria de cada fase. Rei/Rainha, Super 8 e torneios reais são combinações ou exemplos, não caminhos que selecionam regras pelo nome. A ordem detalhada e as condições de cada escolha ainda precisam ser construídas com o proprietário.

Preveja decisões condicionais para refazer grupos a cada rodada classificatória e para uma rodada inicial da eliminatória que determina o avanço e o destino das duplas. Não force esses passos quando o formato escolhido não os usa; não deduza que as telas atuais já implementam o contrato completo.

Comece pelos tokens, estilos e componentes do repositório. `css/style.css` define a paleta azul ativa e fontes; `css/components.css` contém componentes compartilhados. `data-theme='dark'` é uma chave interna herdada, não uma opção de tema ao usuário. Antes de mudar uma cor, fonte ou dimensão, encontre onde ela é definida e quais telas a consomem. Reutilize `scoreplace-interface-canonica` para geometria e comportamento já aprovados. Consulte `docs/auditoria-tema-unico-e-digest.md` ao atravessar perfil e e-mail.

Em agendas com vários dias, o card previsto para outro dia usa os tokens temáticos `--sp-match-other-day-bg`, `--sp-match-other-day-fg` e `--sp-match-other-day-border`; traduza os três explicitamente no tema claro e mantenha contraste de nomes, horário e controles dentro do card vermelho.

Ao organizar ações lado a lado, modele os botões efetivos e seus grupos de atualização, não apenas a classe do ancestral. A regra de altura aprovada só alcança filhos diretos de `.btn-row`; veja `docs/auditoria-altura-botoes-dashboard.md` para a lacuna no card de próximo jogo. A medição deve incluir texto quebrado, escala e estados alternados.

Quando o organizador precisar escolher cores, fontes ou identidade de um torneio, implemente a opção no editor, persista um conjunto limitado e validado de valores, aplique-o aos consumidores pertinentes e faça o template preservar a escolha. Separe a identidade do torneio da aparência única do aplicativo. Mantenha um padrão legível quando não houver configuração. Não suponha que uma variável CSS existente já é uma opção disponível ao organizador.

Verifique contraste, leitura, quebra de texto e estados de foco/erro na aparência azul, nas identidades configuradas de torneio e nos tamanhos de tela afetados. Para e-mail, não herde sem decisão a preferência `profile.theme` antiga: o digest ainda usa paletas clara e escura. Compare a tela nova com o padrão aprovado e registre a variante apenas quando houver uma diferença pedida. Uma aprovação visual deve se refletir no estilo compartilhado ou em um preset configurável, e em uma verificação que detecte a regressão relevante.

A visão geral inicial da ficha usa `js/views/tournament-form-overview.js` e os estilos compartilhados em `css/components.css`. Seus atalhos abrem os controles existentes e leem o rascunho da ficha. A seleção de assuntos funciona como navegação, sem estabelecer a ordem definitiva das decisões. Ao ampliar a visão geral, confira a matriz de fontes e não declare valor salvo sem recibo. `tests/tournament-form-overview.test.js` verifica navegação, atualização do resumo, foco e largura móvel com formulário sintético.

Ao salvar alterações combinadas, compare a ficha aberta com o rascunho e coordene as portas canônicas. Preserve o editor quando houver gravação parcial, comunique o que foi aplicado e mantenha visível o erro. O indicador de resumo alterado compara a abertura e o rascunho. Uma confirmação conjunta exige os recibos das operações envolvidas.

O contrato compartilhado está em `docs/sistema-design-scoreplace.md`. Prefira informação essencial e ações principais na primeira visão, com detalhes e verificações avançadas sob demanda. Preserve o rascunho ao recolher e abra a seção pertinente quando houver erro. Na ficha, use a visão simplificada e a opção de mostrar todas as configurações. Aplique `sp-disclosure` a detalhes opcionais compatíveis e verifique teclado, foco e estado.

Nas listas de descoberta, mantenha a busca visível e use a opção progressiva da barra canônica para filtros e ordenação. No painel de inscritos, mantenha adicionar e preencher vagas à vista e recolha importação e links. Preserve controles operacionais de quadra.

No perfil, mantenha identidade e contato visíveis e agrupe ajustes de acesso, notificações, privacidade, jogo, aparência e exclusão em seções expansíveis. Preserve os campos e revele erros de validação.

No editor de local, mantenha identidade e acesso visíveis. Recolha logo, horários e contatos em detalhes nativos, preservando os campos.

Em relatórios, mantenha busca e edição disponíveis e recolha filtros e diagnóstico técnico. Preserve os controles operacionais e os valores e aceites financeiros no fluxo principal.


## Referência visual e navegação do Desktop

A referência visual está em `design-system-scoreplace` no Desktop, especialmente
`src/tokens.css`, `NAVIGATION.md` e `EXAMPLES.md`. O menu principal fica embaixo
com Início, Explorar, Notificações e Perfil. Preserve acesso a ajuda e conta no perfil.
A entrada sem sessão mantém seu fluxo próprio. Superfícies informativas não recebem
comportamento de botão. Ações usam ícone, texto e superfície própria; estados de
resultado preservam suas cores semânticas. A migração deve verificar cada tela
consumidora e não declarar a cobertura completa por aplicar apenas os tokens.

Na entrada autenticada, use a Hero Box com Partida casual, Torneios e Presença. A navegação global permanece no menu inferior. Em Presença mantenha acesso a Pessoas e ao convite. No Início, alinhe Convidar, Fale com o desenvolvedor e Ler QR Code junto à saudação, nessa ordem. No celular, mantenha os três rótulos abaixo do slogan. Apoie fica abaixo das seções, à direita. No cartão casual, modalidade e data/hora usam tamanho de detalhe, menor que nomes e placar. Preserve o fluxo de entrada sem sessão.

## Referências visuais da página inicial

Consulte [as referências fornecidas](../../../docs/design-references/README.md). A entrada usa a Hero Box com três ações de texto e ícone. Torneios abre a lista própria. O menu global fica no rodapé.

## Legibilidade e densidade

Toda ação deve ter texto legível em repouso, foco e interação. Verifique contraste de pelo menos 4,5:1 para texto normal sobre o fundo efetivo, inclusive gradientes e identidades configuradas. Evite brilho e sombras que reduzam a leitura. Teste as cores efetivas do componente.

Em listas de notificações, mantenha mensagem, contexto e ação próximos. Disponha ação e conteúdo lado a lado quando houver largura; permita quebra em telas estreitas. Use espaçamento compacto, preserve a leitura e o foco e mantenha detalhes extensos na área apropriada. Confira a altura real dos cards com textos longos.

A faixa fixa de retorno usa o fundo do cabeçalho principal e espaçamento vertical compacto, preservando a área clicável e os espaçamentos laterais responsivos.

Quando houver placar estruturado na notificação, mostre autoria e contexto na mensagem e o placar uma única vez na tabela. Preserve a mensagem integral quando não houver tabela válida. Use fundo e cores de texto com contraste verificado para cada set, com o vencedor indicado também por texto acessível. Evite aplicar a cor de importância ao texto pequeno sobre fundos variáveis.
