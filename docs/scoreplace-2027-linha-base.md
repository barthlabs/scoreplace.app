# ScorePlace 2027 · Linha de base

## Estado

Inventário estático concluído. Medições em navegador, dispositivos reais e produção pendentes. Os resultados abaixo não representam o tempo de carregamento do usuário.

## Evidência reproduzível

Executar `python3 scripts/scoreplace-2027-linha-base.py`. A saída inclui o commit, a versão e os maiores arquivos. A captura inicial está em [JSON](scoreplace-2027-linha-base.json).

Na versão 2.8.28, commit 6138f7e09, o HTML referencia 153 scripts. Há 146 arquivos locais distintos, somando 13.619.640 bytes de fonte. A soma da compressão gzip individual das fontes é 4.040.301 bytes. A distribuição pode minificar arquivos e usar cache. Esses números não medem tráfego real nem execução.

Os maiores arquivos são `js/views/bracket.js` e `js/store.js`. Separar responsabilidades exige mapear dependências antes de alterar a ordem de carregamento.

## Protocolo de medição

1. Registrar versão, commit, data, navegador, dispositivo, rede e estado do cache. Usar dados de teste anonimizados.
2. Medir Início, Torneios e Notificações com cache frio e quente. Repetir ao menos cinco vezes por cenário e guardar resultados individuais e mediana. Verificar também zoom e teclado.
3. Medir LCP, CLS e tempo até a primeira ação. Para INP, usar interações representativas em laboratório e dados de campo quando disponíveis. Não tratar uma execução como percentil de usuários.
4. Registrar bytes transferidos, erros e latência de operações. Para Firestore, coletar leituras e escritas por jornada e custos agregados com acesso autorizado. Registrar amostragem e condições.
5. Comparar as variantes sob as mesmas condições. Verificar integridade, autorização e recuperação antes de publicar.

## Próxima entrega

Executar as medições locais de navegador com ambiente de teste e registrar limitações. A coleta de campo depende da disponibilidade de telemetria e acesso autorizado. Os protótipos e decisões de arquitetura continuam pendentes.

## Critério de saída

Linha de base por jornada com método, resultados, limitações e responsável. Sem dados de campo, registrar explicitamente a lacuna e sua influência na decisão.

## Ensaio de navegador local

Executado `node scripts/scoreplace-2027-navegador.cjs` com Chromium, cinco contextos novos por largura (390 e 1440 px). Resultados em [amostras](scoreplace-2027-navegador.json). O ensaio usa fontes sem minificação, servidor HTTP local e bloqueia tráfego externo e service workers.

O navegador registrou 14.184.128 bytes transferidos por execução. Houve milhares de requisições externas bloqueadas por execução. A aplicação não recebeu dados remotos, portanto os tempos de pintura e deslocamento observados não representam a jornada autenticada. O bloqueio também altera o comportamento da inicialização. Investigar as tentativas de rede no ambiente de teste antes de interpretar métricas de desempenho.

Ainda faltam a distribuição construída, cache quente, navegação autenticada, interações, dispositivos reais, telemetria e custos. Preparar ambiente isolado com emuladores ou fixtures antes de medir essas jornadas. Não executar operações de escrita contra produção.
