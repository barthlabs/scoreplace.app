# Sistema de design do Scoreplace

## Apresentação progressiva

A tela inicial de cada tarefa mostra a informação necessária para executá-la e o estado atual. Verificações, configurações avançadas e histórico ficam disponíveis sob demanda. O usuário pode voltar ao resumo e reabrir o assunto sem perder o rascunho. A visão completa permanece acessível.

Na ficha de torneio, a visão simplificada é o padrão. Cada assunto abre seus controles existentes. “Todas as configurações” mostra a ficha inteira. A ordem da navegação é uma organização visual e não define a sequência de decisões esportivas, que continua registrada como pendente na [spec da ficha](spec-visao-geral-ficha-torneio.md).

## Controles compartilhados

- Use uma ação principal por contexto. Ações secundárias e restauração do padrão ficam visualmente subordinadas. Ações destrutivas exigem a confirmação adequada ao efeito.
- Use `sp-disclosure` em detalhes opcionais. O resumo informa o assunto e, quando pertinente, o valor ou a pendência. O elemento nativo `details` mantém teclado e estado de expansão.
- Use os tokens de superfície, texto, borda e foco definidos em `css/style.css` e os componentes de `css/components.css`. Preserve legibilidade, quebra de texto e alvos de toque.
- Erros precisam identificar o assunto e abrir seus controles. Alterações locais permanecem disponíveis ao recolher seções. Uma gravação parcial informa o que foi confirmado e o que permanece pendente.
- Não esconda estado operacional necessário para decidir ou agir. Dados em uso, placares oficiais e alertas relevantes continuam visíveis no contexto correspondente.

## Verificação

Confira teclado, foco, expansão, retorno, edição antes e depois de recolher, telas estreitas e acesso completo. Verifique o comportamento com dados carregados e erros de validação. Na ficha, use `tests/tournament-form-overview.test.js` e `tests/editor-capacity-save-browser.test.js`. A aplicação do padrão às demais telas requer verificar seus controles e estados próprios.

## Aplicação nas listas e inscrições

Dashboard, exploração de pessoas e listas de torneios e pessoas mantêm a busca visível. Ordenação e filtros ficam em “Filtros e ordem”, com indicação de filtros ativos. As ações usam a mesma barra e o mesmo estado canônicos. No painel de inscritos e vagas, importação e links ficam em uma seção expansível; adicionar e preencher vagas permanecem disponíveis. Controles operacionais de quadra mantêm sua apresentação atual.

## Perfil

Identidade e contato permanecem visíveis. Acesso, notificações, privacidade, jogo, aparência e exclusão de conta usam seções expansíveis. Os campos permanecem no formulário e a validação nativa abre a seção do campo inválido.

## Locais

No editor de local, nome, endereço, política de acesso e ações principais permanecem visíveis. Logo, horário e contatos são expansíveis e conservam os mesmos campos e valores. Cadastro de quadras e exclusão mantêm seus fluxos próprios.

## Relatórios e operação

No relatório de inscritos, a busca e os controles de edição permanecem disponíveis. Filtros e ordenação usam a expansão da barra canônica. Diagnóstico técnico permanece recolhido. Na operação de quadra, placar, presença, chamada e alertas necessários à ação continuam visíveis. A cobrança mantém valores, aceite e pagamento no fluxo principal.
