---
name: scoreplace-ensaio-torneio
description: Preparar e verificar um ensaio completo de torneio Scoreplace antes de um evento real ou publicação, da configuração ao encerramento, com dados de teste isolados e participação do organizador quando ele quiser operar a simulação.
---

# Ensaio de torneio

Reconstrua no sandbox ou torneio fictício isolado a configuração que será usada, inclusive categorias, capacidade, rodadas, horários, quadras, pontuação por fase, critérios de avanço e tela No Ar. Confirme que teste e produção não compartilham inscritos, partidas ou notificações. Nunca simule resultados no torneio real para “ver se funciona”.

Percorra o fluxo que o evento exigirá: inscrição/importação, prévia e sorteio, chamada e presença, placar de cada jogo, W.O. e correção quando aplicáveis, classificação, transição de fase, eliminatória e encerramento. Verifique o que aparece para organização, arbitragem, participantes e TV. Para uma série de jogos, confira o estado após cada placar, não apenas ao final da série.

Se o usuário quiser lançar os placares manualmente, prepare os controles e deixe essa ação com ele. Antes de permitir reset de ensaio, registre o estado de retorno desejado, por exemplo pré ou pós sorteio, e preserve um ponto de restauração verificável. Um ensaio que passa só pelo sorteio não valida a operação do torneio. Consulte `docs/operations/tournament-readiness.md` e os testes do fluxo afetado.

Em torneio privado com ensaio pré-sorteio ativo, mostre ao criador a ação de restaurar enquanto o ensaio estiver ativo. A restauração deve usar a fotografia canônica do servidor, mantendo os inscritos e removendo o sorteio, jogos e resultados produzidos no ensaio.

Quando a preservação pós-sorteio é ativada em uma grade já publicada, o espelho assíncrono do histórico pode entregar uma inserção antiga durante a fotografia. Aceite uma nova captura, limitada e sob a mesma trava, somente se a linha inserida for idêntica à saída canônica do histórico já presente na raiz. Recalcule e confira a fotografia inteira. Mudança ou remoção de histórico, alteração da raiz, de jogos ou de qualquer outra coleção continua bloqueando a captura; a proteção do sorteio oficial permanece.
