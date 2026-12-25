# Relatório de diagnóstico e plano do ScorePlace

## Escopo

Leitura estática do código na versão web 2.8.28, das skills próprias, do contrato de design e da biblioteca conceitual no Desktop. As capturas fornecidas documentam problemas percebidos. Não foi realizada nesta auditoria uma medição de todas as telas em navegador nem uma revisão completa das regras de servidor. Os números abaixo são contagens textuais, não métricas de desempenho.

## Evidências

| Área | Evidência | Consequência |
| --- | --- | --- |
| Estilos | `css/components.css` contém 323 ocorrências de !important em 4.457 linhas. | A cascata fica difícil de prever. Priorizar componentes com conflitos reais antes de remover regras. |
| Dashboard | `js/views/dashboard.js` contém 363 ocorrências de style= e 17 de gradient(. | Decisões visuais ficam distribuídas pelo código. Centralizar os padrões recorrentes gradualmente. |
| Notificações | `js/views/notifications-view.js` contém 38 ocorrências de style=. O placar em 185–219 recebe nomes de equipe como texto único. | O contrato não separa explicitamente cada atleta. A regra de uma linha por pessoa ainda precisa de dados estruturados ou tratamento seguro. |
| Placar | `css/components.css` em 4441–4457 define nomes a .82rem e números sem tamanho próprio. | A hierarquia numérica pode ser insuficiente. A largura de cada nome e a disposição dos atletas precisam de teste renderizado. |
| Botões | `css/components.css` em 671–706 define sombra e brilho gerais; 984 define o fundo primário. | O estilo compartilhado pode conflitar com variantes e fundos locais. Avaliar estados reais em cada superfície. |
| Navegação | `css/components.css` em 237 e 4414 e `js/store.js` em 5400 definem a faixa fixa de retorno. | Há regras globais e exceções por contexto. Conferir geometria da faixa junto à barra principal em cada viewport. |
| Contrato visual | O README do conceito no Desktop descreve um protótipo baseado na v2.5.51, com 35 telas. | É uma referência histórica valiosa. A correspondência com a versão atual precisa ser demonstrada tela a tela. |

## Limites do produto

- A capacidade geral no formulário usa mínimo 2 e oferece a opção sem limite. A lista de espera tem mínimo 1 e máximo 999 (`js/views/create-tournament.js`, 1817–1818 e 1875–1876). Verificar as validações equivalentes no servidor antes de propor mudanças.
- Capacidade por categoria é uma opção existente. Categorias devem permanecer opcionais. Verificar se cada formato respeita a capacidade configurada e explica suas restrições.
- Preservar autenticação, autorização, integridade dos placares, identidade dos atletas, concorrência e privacidade. Revisar limites de produto separadamente das proteções técnicas.
- A auditoria não demonstrou que o serviço esteja impondo limites artificiais em todas as jornadas. Inventariar cada restrição com origem, motivo, impacto e proposta antes de removê-la.

## Ferramentas

- Figma para comparar protótipos e estados. Tokens Studio pode sincronizar tokens com Git. Ambos exigem configuração e manutenção.
- Mobbin para pesquisar padrões de navegação e apresentação. A busca no catálogo de plugins mostrou Figma e Mobbin disponíveis para instalação, ainda desconectados nesta sessão.
- Lucide para ícones, com atribuições de licença preservadas.
- Playwright já consta no projeto. Adicionar capturas de referência para estados críticos e integrar axe-core ao fluxo de verificação. Testes automáticos não substituem revisão visual e de teclado.
- Radix é uma referência de interação acessível baseada em React. O app atual usa JavaScript puro. Avaliar sem assumir uma migração de framework.
- Storybook pode ser avaliado para um catálogo isolado de componentes. Adotar apenas se trouxer ganho frente ao catálogo atual.

## Plano proposto

1. Inventariar telas, ações, restrições e respectivos responsáveis. Registrar as regras aprovadas, as lacunas e os pontos que exigem evidência adicional.
2. Prototipar Início, Torneios e Notificações com dados reais anonimizados ou exemplos representativos. Comparar uma direção clara e uma direção azul menos saturada. Preservar navegação inferior e retorno fixo.
3. Definir tokens semânticos de superfície, texto, ação, foco, sucesso, erro, espaçamento e tipografia. Estabelecer estados de componentes e regras para textos longos.
4. Em notificações, exibir autoria uma vez, atletas em linhas separadas, números maiores e ajuste de fonte dos nomes com limite de legibilidade. Não separar parceiros por barra na apresentação do placar. Preservar nomes íntegros.
5. Validar em 320, 390, 768 e 1440 px, com nomes longos, zoom, teclado, estados de erro e textos ampliados. Medir contraste efetivo de texto normal de pelo menos 4,5:1 e revisar os demais critérios WCAG aplicáveis.
6. Aprovar os protótipos antes de mudar a produção. Migrar por jornada, com capturas de regressão e plano de reversão.

## Critérios de aceitação

- Ações principais identificáveis, com foco visível e contraste nos estados normal e hover.
- Sem truncamento de nomes ou quebra de rótulos como Set 1 entre letras. Placar legível em largura estreita.
- Sem repetição de mensagem quando a tabela contém a mesma informação.
- Uma ação principal por contexto; detalhes acessíveis sob demanda.
- Nenhuma alteração de regras esportivas ou dados persistidos como efeito colateral do redesenho.

## Referências

- [WCAG 2.2 — contraste](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum)
- [Playwright — capturas](https://playwright.dev/docs/test-snapshots)
- [axe-core](https://github.com/dequelabs/axe-core)
- [Design Tokens Community Group](https://github.com/design-tokens/community-group)
- [Lucide](https://github.com/lucide-icons/lucide)
- [Figma Tokens Studio](https://github.com/tokens-studio/figma-plugin)
- [Radix Primitives](https://www.radix-ui.com/primitives/docs/overview/introduction)
- [Storybook para Web Components](https://storybook.js.org/docs/get-started/frameworks/web-components-vite)
