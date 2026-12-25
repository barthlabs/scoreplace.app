# Avaliação da arquitetura do ScorePlace

## Decisão recomendada

Manter Firebase e Capacitor nesta etapa. Modernizar a estrutura do frontend gradualmente com TypeScript e módulos ES, usando Vite para construção e carregamento por jornada. Avaliar um framework de interface em um piloto comparável antes de escolhê-lo para as telas seguintes. Não há evidência de que uma migração integral de banco ou de interface resolva os problemas visuais atuais.

## O que foi confirmado no repositório

- `vite.config.*` copia a maior parte de `js/` como arquivos clássicos e minifica a cópia. A configuração preserva a ordem dos scripts. O Vite não transforma automaticamente esses scripts em módulos com divisão por rota.
- O HTML de entrada referencia 153 scripts externos por atributo src, 146 arquivos locais distintos na árvore de fontes. Esses arquivos somam 13,6 MB de fonte e aproximadamente 4,0 MB ao comprimir cada arquivo fonte separadamente com gzip. A distribuição minifica arquivos; o cache, a compressão do servidor e a execução real mudam o tráfego observado. Esses números não são uma medição de carregamento em produção.
- Há nove arquivos TypeScript em `src/domain`. A lógica de domínio tipada já começou a ser extraída. O diretório `js/` soma cerca de 15 MB de fontes.
- `js/store.js` tem aproximadamente 1 MB e `js/views/bracket.js` aproximadamente 1,1 MB. A dashboard e componentes da chave também concentram código. São candidatos à separação por responsabilidade.
- Firebase oferece Firestore, autenticação, funções e regras. Há transações e listeners no cliente e operações de servidor próprias. A existência de rotas regionais exige medir custo, latência e recuperação em condições reais.
- Capacitor distribui a aplicação web nos projetos iOS e Android. O projeto possui Playwright, suíte extensa de testes e emuladores. A quantidade de testes não garante cobertura visual nem desempenho em aparelhos reais.
- Há integração de diagnóstico Sentry condicionada à configuração de DSN. Confirmar sua ativação e a disponibilidade de dados reais antes de concluir sobre cobertura operacional.

## Alternativas

| Opção | Ganho possível | Custo ou risco |
| --- | --- | --- |
| TypeScript + módulos ES + Vite | Fronteiras explícitas, tipos e carregamento por necessidade, preservando o aplicativo | Exige mapear globais e dependências de ordem e migrar por partes |
| React | Ecossistema de componentes e ferramentas; adoção incremental possível | Novo modelo de estado e renderização; integração cuidadosa com DOM existente |
| Svelte | Componentes compilados e sintaxe declarativa | Nova ferramenta e competências; validar integração e manutenção |
| Angular | Estrutura ampla e integrada | Migração e convenções adicionais para um app que já tem arquitetura própria |
| Firebase atual | Preserva autenticação, sincronização, regras e operações existentes | Leituras de listeners e contenção de documentos precisam ser medidas |
| PostgreSQL/Supabase | Relações e consultas SQL facilitam certos relatórios | Migração de dados, autorização, sincronização e operações é significativa |
| Capacitor atual | Reuso da interface web e acesso a recursos nativos por plugins | Desempenho e integração nativa precisam ser verificados em iOS e Android |

## Prioridades

1. Medir uma linha de base com usuários representativos e dispositivos reais. Registrar LCP, INP, CLS, bytes transferidos, erros, tempo até a primeira ação, leituras e escritas por jornada, latência p95 das operações e custo por torneio. Não há medição de produção neste relatório.
2. Criar um piloto isolado de Notificações e um de Torneios. Comparar a versão atual com módulos TypeScript e, se houver ganho demonstrável, uma opção de componentes. Usar os mesmos dados, dispositivos e cenários.
3. Extrair estilos e componentes semânticos, testar nomes longos, contraste e navegação. Medir também a operação offline e o comportamento após atualização de versão.
4. Migrar uma jornada por vez com testes de paridade, contratos e possibilidade de reversão. Preservar regras de autorização, integridade dos resultados e compatibilidade com clientes antigos.
5. Investigar consultas e documentos quentes antes de considerar trocar a base. Usar métricas de faturamento e latência para decidir otimizações e eventual prova de conceito SQL.

## Critérios de decisão

Escolher a alternativa que cumpra os fluxos existentes, melhore as métricas medidas e tenha custo de manutenção aceitável. Registrar os resultados antes de ampliar a migração. A meta é reduzir tempo e risco de mudança mantendo a experiência e a segurança.

## Fontes

- [Vite](https://vite.dev/guide/why.html)
- [React incremental](https://react.dev/learn/add-react-to-an-existing-project)
- [Svelte](https://svelte.dev/docs/svelte/overview)
- [Angular](https://angular.dev/docs)
- [Firestore — boas práticas](https://firebase.google.com/docs/firestore/best-practices)
- [Firestore — cobrança](https://firebase.google.com/docs/firestore/pricing)
- [Firestore — contenção](https://firebase.google.com/docs/firestore/transaction-data-contention)
- [Supabase — PostgreSQL](https://supabase.com/docs/guides/database/overview)
- [Capacitor](https://capacitorjs.com/docs)
- [Chrome UX Report — métricas](https://developer.chrome.com/docs/crux/methodology/metrics)
