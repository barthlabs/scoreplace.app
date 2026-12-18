---
name: scoreplace-pontuacao-classificacao
description: Implementar ou corrigir regras de placar por fase, desempates, classificação, avanço e pódio em torneios Scoreplace, garantindo que jogo, tela de regras, operação e resultado final usem a configuração do organizador.
---

# Pontuação e classificação

Resolva a regra de cada partida pela sua fase. Classificatória e eliminatória podem ter formatos diferentes: quantidade de games ou pontos, vantagem de dois, tie-break e formato de sets são escolhas independentes quando o esporte e o formato as permitem. Confira que o formulário grava a escolha, que a fase persiste e que a validação do resultado, inclusive no servidor, lê a regra efetiva daquela partida.

Classificação e título seguem o regulamento configurado. Na ficha dos grupos formados, a ordem e as colunas numéricas devem seguir `rankingPrimary` e `tiebreakers` atuais; vitórias e derrotas podem permanecer como contexto visual verde/vermelho. Critérios não numéricos devem aparecer na mesma ordem do regulamento, sem inventar números antes da disputa. Não invente desempate para pessoas de grupos distintos nem aplique confronto direto onde não houve confronto. Quando uma posição se tornar definitiva, apresente-a de modo consistente no torneio, na operação, na TV e nos materiais aplicáveis. Ao encerrar, mostre o pódio e a classificação completa de cada categoria; só os campeões não bastam.

Na classificação ao vivo, destaque como empate pendente somente o bloco de atletas que atravessa a linha de corte das vagas de avanço. Empate totalmente dentro das vagas não bloqueia quem avança; empate inteiramente abaixo delas não altera a decisão de avanço. Para torneios configurados com sorteio presencial, mantenha a decisão pendente na faixa operacional “Placares pendentes” assim que o grupo concluir, com categoria, grupo, atletas empatadas, classificados já definidos e ações para registrar a ordem do sorteio. Cada ação pode iniciar o registro com a atleta escolhida em primeiro lugar; a ordem completa deve ser validada antes de salvar.

Verifique com placares válidos e inválidos, correção de resultado, avanço e encerramento. Use um segundo formato além do evento de origem para mostrar que a regra é do produto. Consulte `js/views/format2-ui.js`, `js/views/format2.js` e os testes de formato por fase conforme o trabalho.

Ao corrigir placar de fase anterior, consulte `docs/auditoria-correcao-fase-anterior-apos-avanco.md`. No contrato novo, `result-core.applyResult` recusa jogo de índice anterior ao atual antes de avaliar consenso ou dependências, ainda que a tela ofereça edição em fase anterior. Separe correção direta de revisão da classificação/chave publicada e inclua escopo por categoria, snapshot histórico e partidas dependentes. Não remova a guarda apenas para fazer o botão funcionar: primeiro defina o comando de revisão e prove que jogos disputados permanecem intactos.
