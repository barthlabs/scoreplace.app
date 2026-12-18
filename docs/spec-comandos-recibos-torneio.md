# Comandos, recibos e reenvio no torneio

Base: commit `6824f2cdb`, 07/12/2026. Esta passagem trata da segurança de repetir **a mesma intenção** quando a resposta some ou a Function tenta outra vez. Idempotência de comando, autorização, validade esportiva e atualização da tela são provas distintas.

## Caminho observado

| Etapa | Contrato no código | Limite |
| --- | --- | --- |
| Intenção do cliente | `js/operation-router.js` cobre quadra, placar, presença, presença com W.O. e liberação. Grava payload, UID e UUID v4 em `localStorage` antes da chamada; o mesmo alvo/ação pendente preserva o UUID. Segundo toque em voo recebe a mesma Promise. | A pendência local expira para reenvio automático após 7 dias e pede conferência humana. Essa rota não cobre toda operação do Scoreplace. |
| Envio regional | Roteador carrega manifesto de regiões, alinha a região do torneio e consulta recibo ao perder uma resposta antes de tentar failover. Certas ações ainda vão à porta central. | Disponibilidade regional não substitui recibo transacional nem prova de compatibilidade das imagens publicadas. |
| Identidade do comando | `operation-receipt-core::prepare` vincula UUID, ator, caminho do torneio, tipo, alvo, ação e payload JSON canônico em hash SHA-256. Mesmo UUID com intenção diferente é recusado. | O recibo tem retenção declarada de 90 dias via `expireAt`/TTL; depois da exclusão ele deixa de provar replay. Isso delimita a garantia temporal. |
| Commit e replay | As portas examinadas de placar, presença, quadra e W.O. consultam `operationReceipts/{operationId}` e criam recibo junto com efeito. Replay devolve `replayed:true, requiresRefresh:true`. `operationControl/_protocol` pode exigir UUID v4 de clientes novos. | `firestore.rules` impede o cliente de ler ou escrever recibo/controle diretamente; a callable autentica e, na consulta regional, confere o `actorUid`. Há comandos com recibos próprios, como reclassificação, fora deste protocolo comum. |
| Resposta e tela | Em replay, roteador relê o torneio canônico antes de apresentar sucesso. Se a leitura falha, mantém erro de infraestrutura e a intenção pendente. | Um recibo prova que o efeito daquele comando foi gravado, não que a tela já recebeu todas as partes ou que a classificação derivada está convergida. |
| Escolha de avanço em empate presencial | `advanceTournamentPhase` e `finishTournament` aceitam a escolha de um atleta em `referee_draw`, relêem a decisão/classificação e gravam a escolha junto com recibo `phase-tie-choice` na transação. A mesma intenção é repetível; o mesmo UUID com outro atleta/decisão é recusado. | A escolha não usa `operation-router`; o cliente mantém o UUID durante a confirmação. Não há prova de integração concorrente no emulador para esta nova callable nesta alteração. |

## Contrato alvo verificável

1. Cada comando que possa ser reenviado define **identidade estável de intenção**, prazo de retenção e resposta a colisão. Retry, fila, regiões e clique repetido usam a mesma identidade; mudar payload exige nova intenção depois de resolver a anterior.
2. Validação de ator, permissão e estado fresco ocorre no servidor. Recibo e todos os efeitos diretamente dependentes entram na mesma transação ou lote atômico. O recibo não pode anteceder um efeito que ainda pode falhar.
3. Um replay nunca executa motor, notificação ou auditoria de novo. A resposta de replay exige atualização da fonte canônica antes de anunciar o novo estado visual.
4. Clientes sem UUID só continuam onde a política de compatibilidade permite; `protocolVersion:2` bloqueia o cliente legado nas portas cobertas. A ativação do protocolo e a atualização de cliente precisam ser verificadas por operação, não presumidas para o produto inteiro.
5. Para qualquer comando fora do roteador, registrar se há idempotência própria, se o estado impede duplicação ou se a operação não é segura para retry. Testar resposta perdida depois do commit e concorrência de duas chamadas com mesmo UUID em emulador.

### Escolha presencial de atleta que avança

Quando `fmt2.tieResolution === 'referee_draw'`, uma classificação concluída que tenha empate cruzando o corte cria uma decisão pendente. A organização escolhe exatamente um atleta empatado e confirma; o servidor relê os dados da fase, valida que a decisão ainda representa uma única vaga e persiste `selectedKey`, a ordem técnica usada para materializar a próxima fase e o recibo da operação atomicamente. Em empate triplo pelo 2º lugar, o escolhido ocupa o 2º e os outros dois compartilham o 3º. Os demais empatados não avançam e mantêm a mesma posição entre si. O replay do mesmo UUID devolve recibo; outra escolha com aquele UUID falha.

O cartão pendente e o diálogo da confirmação mostram a categoria uma vez, o grupo, classificados já definidos e botões empilhados. Uma confirmação aceita remove a pendência e atualiza a classificação/tela no ar. A lista técnica restante é apenas critério de posicionamento depois do atleta selecionado e não representa um segundo sorteio presencial.

## Distância e prova

- `tests/operation-receipt-core.test.js` afirma explicitamente que `js/store.js` e `js/views/participants.js` **não** enviam `operationId` no fluxo legado de inscrição, presença e placar antes de implementar `requiresRefresh`. Assim, o protocolo de recibos existe nas portas novas examinadas; não equivale a “todas as mutações do torneio são idempotentes”.
- O teste `tests/operation-receipt-atomicity.test.js` executa a transação real no emulador sob concorrência e resposta perdida, mas não pôde ser repetido nesta passagem porque o ambiente não abre portas locais (`listen EPERM`, observado na tentativa anterior de Rule). Os testes locais do núcleo e do roteador cobrem hash, replay, fila e preservação de UUID, não substituem a prova integrada.
- A janela de 90 dias pertence ao recibo técnico, não ao histórico esportivo do torneio. Depois do TTL, uma chamada manual com o mesmo UUID pode não encontrar a prova anterior; a guarda do estado atual ainda precisa impedir aplicação indevida. Não há demonstração de garantia de “exatamente uma vez para sempre”.
- A consulta de recibo regional procura o ID nas regiões e confere o ator no servidor. A ausência em uma região indisponível não é tratada como ausência global; o roteador conserva a intenção. Ainda falta medir reconciliação de resultados, outbox e projeções quando o efeito existe mas a resposta nunca chegou.
- A [apuração da enquete de pré-sorteio](auditoria-enquete-pre-sorteio-efeito.md) é outro comando fora do roteador. Seu `resolved:true` impede nova apuração, mas antecede o despacho da contingência pelo navegador; em repetição, `changed:false` impede o despacho. O marcador não é recibo do efeito esportivo.
- `reconcileBracket` também fica fora do roteador: uma abertura da chave pode iniciar reparos e [fechamento esportivo](auditoria-reconciliacao-chave-fechamento.md) sem `operationId` nem indicador de fechamento próprio no retorno. O handler simulado levou um participante até o gravador e, no replay, retornou `changed:false` sem estado do torneio. Commit Firestore e deduplicação de avisos após resposta perdida não foram provados nesta passagem.
- [Ocupar placeholder](auditoria-placeholder-jogo-concluido.md) é outra porta sem `operationId`: após um sucesso simulado que retira o suplente da espera, repetir a mesma chamada devolveu `failed-precondition`, sem recibo que identifique o primeiro efeito. A prova é do corpo da callable com estado em memória, não do Firestore.

## Evidência desta passagem

Lidos `functions-autodraw/operation-receipt-core.js`, `functions-autodraw/index.js::_aplicaPlacarNaTransacao`, `::_operationProtocolGuard`, `::tournamentOperationControl`, `functions/index.js::setTournamentPresence`, `js/operation-router.js`, `firestore.rules` e testes citados. Passaram `tests/operation-receipt-core.test.js`, `tests/queued-score-idempotency.test.js`, `tests/operation-receipt-wo-handler.test.js`, `tests/operation-router-v3.test.js`, `tests/operation-router-regions.test.js` e `tests/operation-router-central-actions.test.js`. Emulador, endpoint real e dispositivo não foram executados nesta passagem.
