# Progressão e cortes entre rodadas classificatórias

Leitura do checkout em 07/12/2026, após `da7051252`. O futuro ranking citado pelo proprietário é **exemplo** de uma capacidade geral: admitir um elenco amplo, com categorias ou sem elas, disputar rodadas sucessivas e classificar participantes para etapas seguintes. O número de pessoas, a quantidade de rodadas, os cortes e a forma dos confrontos pertencem à configuração do organizador. A ordem visual aprovada para a classificação do No Ar está registrada no adendo operacional ao fim desta spec.

## Decisões que o modelo precisa expressar

1. **Entrada:** pessoas ou duplas, categorias independentes ou classificação geral, identidade estável e política de inscrição/ausência em cada etapa.
2. **Rodada:** quem entra, como se formam grupos e confrontos, qual regra de pontuação vale, se o pareamento usa sorteio, colocação anterior ou outra política validada. Reordenar por desempenho mantendo todas as pessoas é diferente de cortar o elenco.
3. **Corte:** depois de qual rodada, quantas pessoas/duplas passam por grupo, categoria ou geral, como se resolvem empates e sobras e o que acontece com quem não passou. Um valor único de “classificados” para a passagem à eliminatória não descreve necessariamente uma série de cortes intermediários.
4. **Memória:** declarar se classificação, pontos, saldos e restrições de reencontro são acumulados ou reiniciados a cada etapa. Persistir a fotografia de origem, qualificados, regra e versão antes de materializar a rodada seguinte.
5. **Destino:** uma etapa pode alimentar outra classificatória, uma eliminatória ou encerrar o torneio com colocações. A agenda precisa considerar o elenco restante, janelas e quadras antes de publicar jogos; resultados tardios não podem reescrever uma etapa já disputada.

Esses são eixos de contrato, não afirmações de que cada combinação já seja válida. Quantidades exatas, critérios de pontuação, desempates e política de reclassificação permanecem decisões de produto a fechar por variante, sem derivá-las do nome de um torneio.

## O que o código atual representa

| Fronteira | Evidência localizada | Limite |
| --- | --- | --- |
| Ficha e compilador | `js/views/format2.js::compileToPhases` deriva `phases[]` de `classifAtiva`, `rodadas`, `classificados` e `eliminatoria`. `classificationPairing` pode recalcular clusters por colocação a cada rodada. | `rodadas.n` repete confrontos dentro da mesma classificatória; a seleção de `classificados` aparece na `source` da fase seguinte. Não há lista configurável de cortes por rodada no `fmt2` compilado. |
| Motor de transição | `js/views/phases-engine.js::selectQualifiers` lê `cfg.source` da **próxima fase** e constrói entradas por destino. `buildPhaseLeagueStage` e `_phaseGenNextLeagueRound` conseguem operar uma classificatória posterior a partir de um pool classificado. | O motor aceita estruturas de fase mais amplas que as produzidas pela ficha. Isso não prova que o organizador consiga salvar, editar, validar e executar uma série arbitrária de cortes. A [rodada extra posterior](auditoria-rodada-extra-fase-posterior.md) ainda tem uma porta manual presa a `t.rounds`. |
| Classificação ao longo da rodada | `js/views/bracket-logic.js::_generateNextRound` usa classificação e histórico de adversários para formar a próxima rodada; a função usa o elenco ativo e não cria, por si, uma `source` de qualificação para a rodada seguinte. | Reparear por ranking não significa eliminar participantes entre rodadas. Corte exige recibo e fonte explícitos. |
| Estado persistido | `t.rounds` guarda a fase inicial incremental; `phaseRounds[i].rounds` guarda uma posterior. `phases[]` e `currentPhaseIndex` descrevem transições. | Não se deve armazenar cortes intermediários somente como filtros transitórios de UI; correção de resultado, reabertura, agenda, templates e clientes instalados precisam encontrar a mesma fotografia. |

## Prova dirigida do alcance da ficha

Carreguei `format2.js` no harness Node existente e compilei quatro configurações sintéticas de Beach Tennis. A saída foi: apenas classificatória → `[classification]` com `rounds:4`; classificatória mais eliminatória → `[classification, elimination]`, com `source:'previous_phase'` e `qualifyTopN:2` na segunda; eliminação direta → `[elimination]`; classificatória mais formação Rei/Rainha mais eliminatória → `[classification, classification, elimination]`, sendo a fase intermediária o arranjo específico `openReiRainha`. Em outro caso, acrescentei uma propriedade `phases` com duas classificatórias e cortes ao objeto `fmt2`: `normalize` a conservou, mas `compileToPhases` produziu somente a classificatória inicial configurada (`rounds:5`, `source:'enrollment'`).

Nível **P** para essas saídas do compilador em memória; **T** para a trilha de `selectQualifiers`, geradores, UI e persistência. Não houve criação/edição em navegador, validação de Function, sorteio nem Firestore. A ausência de uma configuração de cortes sucessivos foi constatada nos caminhos lidos; não é um censo exaustivo de todas as ferramentas administrativas ou de documentos históricos.

## Prova dirigida do alcance do motor

O teste existente `tests/phase-chaining.test.js` passa por `materializeNextPhase` em Grupos → Grupos → Eliminatória e verifica o corte dos dois melhores de cada um dos dois grupos intermediários. `tests/phase-lifecycle-formats.test.js` também cobre Grupos → Grupos, mas conserva todos. Reexecutei ambos; passaram. Num cenário adicional em memória, montei **explicitamente** quatro `phases` sintéticas, oito pessoas e `fixedPairs:false`: a primeira transição gerou dois grupos com oito entrantes; `source.mapping` da transição seguinte selecionou dois por grupo, gerando uma classificatória com quatro; a última selecionou dois para uma eliminatória com dois. As três materializações retornaram `ok:true`, com 12, 6 e 1 jogos respectivamente. Os resultados intermediários foram atribuídos artificialmente ao primeiro lado para exercitar a transição; não houve placar oficial, desempate, inscrição ou agenda.

Isso prova que o motor aceita **cortes entre fases classificatórias previamente configuradas**. Não prova que a ficha consiga criar essas fases ou que `rodadas.n` possa conter cortes após cada rodada. Também não autoriza equiparar automaticamente “rodada” e “fase”: transformar uma sequência de cortes em fases adicionais tem consequências para `currentPhaseIndex`, `phaseRounds`, agenda, reabertura e direitos de edição. O modelo de domínio precisa fixar quando uma rodada com corte se torna uma nova fase antes de codificar essa tradução.

## Reabertura e revisão de uma fase ainda não jogada

Em outro cenário sintético, inseri uma classificatória intermediária com `source.mapping` próprio entre a fase inicial e a eliminatória. `FORMAT2.configFromTournament` seguido de `compileToPhases` devolveu apenas **classificatória → eliminatória**, tanto com `fmt2` antigo presente quanto sem `fmt2`; o corte da fase intermediária desapareceu. `configFromTournament` reconstrói principalmente a primeira fase e a primeira eliminatória. A prova é do par de funções em memória, não de um salvamento real.

`future-phase-config-core.plan` recebe `fmt2` e, depois do sorteio inicial, só admite mudanças nos caminhos ativos, `eliminatoria`, `classificados` e `classifScope`. Com a mesma fase intermediária sintética ainda sem jogos e uma mudança de `classificados`, a função retornou um plano com **somente a eliminatória** como fase futura. O handler de edição, quando usa esse plano, substitui `t.phases` por fase inicial mais fases retornadas. Assim, o contrato atual não preserva uma fase intermediária explícita que não esteja representada em `fmt2`. O cenário mistura deliberadamente `phases[]` mais amplo com `fmt2` antigo para medir a fronteira de compatibilidade; não foi demonstrado que tal documento exista em produção ou que passe por toda a transação de edição. Para uma série genérica de cortes, a ficha e o plano de edição precisam preservar cada decisão futura e recusar uma revisão que apagaria uma etapa.

## Modelo reutilizável

Os dois comandos de salvar modelo chamam `_f2TemplateCopy`; a função seleciona campos conhecidos de `fmt2`, sem copiar `phases`, e os envelopes dos dois comandos também não carregam `phases[]`. Em duas origens sintéticas com nomes/IDs diferentes e uma classificatória intermediária explícita, o caminho `_f2TemplateCopy` → `FORMAT2.compileToPhases` devolveu duas fases em vez de três. O controle positivo `fmt2.eliminatoria.openReiRainha:true`, que é uma etapa intermediária **expressa no `fmt2` atual**, conservou as três fases. Logo, a falha de reprodução é da decisão intermediária ainda fora do modelo editável, não de toda topologia com três fases. Esta prova percorre apenas projetor e compilador em memória; não grava nem aplica um modelo na interface. [Contrato geral de reutilização](spec-reutilizacao-configuracao.md).

A [auditoria da correção após avanço](auditoria-correcao-fase-anterior-apos-avanco.md) acrescenta uma restrição à série de cortes: no contrato novo, o núcleo de resultado recusa qualquer placar de fase anterior quando o índice global já avançou, mesmo que a tela ofereça edição nessa fase. Uma política geral de cortes precisa definir revisão de classificação e dependências antes de prometer correção de resultados anteriores.

A [auditoria da rodada manual posterior](auditoria-rodada-posterior-alem-do-plano.md) encontrou uma assimetria: `phaseComplete` respeita as duas rodadas planejadas em `phaseRounds[i]`, mas `closePhaseLeagueRound` aceitou gerar a terceira para uma fase já histórica. A quantidade e a identidade da fase precisam governar também a geração, não somente o leitor de conclusão.

A [auditoria do reenvio no avanço](auditoria-avanco-reenvio-configuracao.md) mostra outra quebra da mesma premissa: o servidor confere `phaseComplete` antes de aplicar `phaseChoices` recebido do cliente. Uma fase posterior sintética com uma rodada resolvida foi considerada completa quando o plano exigia uma; ao elevar o plano para duas, o leitor real passou a considerá-la incompleta. O comando de avanço não reavalia essa condição após a substituição. Uma série de cortes só pode avançar com a versão de configuração que foi efetivamente verificada no estado fresco.

| Cenário mínimo | Decisão do organizador | Resultado requerido |
| --- | --- | --- |
| Oito elegíveis, duas rodadas sem corte | Manter elenco, mudar ou não os grupos/pareamento | Oito elegíveis na segunda rodada; nova formação de grupos não implica eliminação. |
| Oito elegíveis, corte para quatro e depois dois | Quantidade e critério de cada corte, escopo por grupo/categoria ou geral | Fotografia imutável dos oito → quatro → dois, com origem e desempate identificáveis antes de publicar a etapa dependente. |
| Mesmas decisões com outro nome e ID | Recriar pela ficha ou por modelo editável | Mesmas fases, elegibilidade e regras; nenhuma seleção de comportamento pelo nome/ID. |

## Contrato de aceitação futuro

- Dois torneios sintéticos, com nomes/IDs diferentes e as mesmas decisões, usam o mesmo algoritmo de grupos, confrontos, cortes, desempates e progressão; a aleatoriedade só pode alterar o sorteio dentro dessa política.
- Um cenário sem categorias e outro com categorias mostram, antes de cada publicação, quem está elegível, quantos passam e por qual critério. A próxima etapa usa exatamente esse retrato, inclusive com homônimos e contas fundidas. A [auditoria da disputa geral](auditoria-torneio-sem-categorias-rigor.md) localiza uma restrição anterior: inscrição canônica oficial sem categoria definida é recusada hoje.
- O organizador altera uma decisão ainda não materializada na ficha única; a edição é validada no servidor e os jogos já publicados ficam preservados. Template e reabertura reproduzem as mesmas escolhas, sem campos escondidos conflitantes.
- Correção de placar que pode mudar o corte exige política explícita de revisão das etapas dependentes. A agenda mede a capacidade com o elenco efetivo e não apresenta proposta inviável como publicada.
- Testes percorrem criação → sorteio → resultados → classificação → corte → próxima rodada/fase → encerramento e repetem após retry e reconexão. Uma verificação isolada de `compileToPhases` não certifica esse fluxo.

## Adendo operacional: Ranking Social Paineiras FINALS

Para torneios configurados com `fmt2.tieResolution === 'referee_draw'`, a regra de avanço de um empate que cruza o corte é uma escolha presencial da direção. Assim que a classificatória do grupo terminar, crie a pendência operacional; não espere a fase inteira nem a tentativa de encerrar o torneio. O card mostra a categoria uma vez, o grupo, quem já avançou em verde e botões verticais para os empatados. A direção escolhe uma pessoa, vê uma confirmação simples e confirma ou cancela. Após confirmar, essa pessoa ocupa a única vaga disputada e as demais empatadas compartilham a colocação seguinte. Exemplo: empate triplo pelo 2º lugar resulta no escolhido em 2º e nos outros dois empatados em 3º. O classificatório no No Ar marca em amarelo apenas o empate que atravessa a linha de avanço; posições empatadas abaixo da linha ficam brancas. Antes do primeiro jogo, a tabela é provisória e todos estão empatados segundo o mesmo critério visual.

Na classificação central do No Ar, categorias aparecem na ordem em que seus primeiros jogos foram chamados para quadra. As ainda não chamadas seguem o horário previsto e depois a ordem configurada. Não reordenar por gênero; manter cada categoria contígua e seus grupos em ordem numérica oficial. O comportamento é condicionado às regras e aos dados do torneio, não ao seu ID ou nome.
