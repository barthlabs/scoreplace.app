# Isenção e cotação da taxa do torneio

Base: leitura estática do commit `0a85a1999` em 07/12/2026 e execução sintética de `js/domain/tournament-billing-core.js`. Esta taxa é devida pela organização ao Scoreplace; a [obrigação de cada inscrição](auditoria-preco-inscricao-obrigacao.md) é outra relação. Não foram consultadas cobranças reais.

**Decisão comercial aprovada, 23/12/2026:** a taxa Scoreplace por inscrição individual em uma categoria é `max(10% do valor efetivamente cobrado pela inscrição, R$ 10)`. R$ 10 é o mínimo por inscrição; quando 10% do preço cobrado superar esse mínimo, aplica-se o percentual. O organizador escolhe preço global ou por categoria e pode conceder descontos de múltiplas categorias ao participante; esses descontos definem o valor de inscrição e não reduzem a taxa Scoreplace abaixo do mínimo. Um voucher Scoreplace separado pode reduzir globalmente a cotação da organização. O proprietário do Scoreplace, quando organizar, é isento e considerado quitado sem cobrança ou checkout; a identidade deve ser conferida no servidor. Independentemente de quem organiza, Super 8 puro é isento apenas com uma única categoria de exatamente oito atletas ou oito duplas e sem qualquer cobrança de inscrição pela plataforma Scoreplace; cobrando qualquer valor pela plataforma, aplica-se a regra geral `max(10%, R$ 10)`. Isto substitui o preço fixo de R$ 20 usado nos exemplos sintéticos abaixo; o cálculo atual ainda precisa ser implementado e provado no contrato/cotação versionados.

## Regra observada

`rosterSnapshot` conta pessoas únicas com inscrição `confirmed`, exclui reservas e produz um JSON canônico com identidade, status e pendência de pagamento de cada inscrição. O serviço calcula SHA-256 desse JSON. Categoria e dupla não entram no fingerprint porque a taxa é por pessoa. `prepareTournamentFee` exige elenco canônico, inscrição fechada (salvo recotação tardia específica), condições financeiras aceitas e pagamentos individuais resolvidos. A cotação vincula fingerprint, taxa por pessoa, total, voucher e revisão da taxa em `quoteId`; Pix informado ou tentativa de cartão pode impedir recálculo. Liquidação, estorno e publicação são estados separados.

`isFeeExempt` devolve verdadeiro se a taxa por pessoa é zero. Com taxa positiva, exige no máximo 16 pessoas e `registrationSettings` considerado não pago. A função `isPaidRegistration` considera a **configuração inteira**: basta qualquer categoria ter preço positivo ou `passServiceFeeToParticipant=true` para o torneio ser pago. `source:'external'` com `pricing:null` é considerado não pago porque não há preço armazenado nesse modo.

| Comportamento sintético observado no núcleo antigo, taxa fixa R$ 20/pessoa (não é preço aprovado) | Pessoas | Isenção | Total cotado |
| --- | ---: | --- | ---: |
| Inscrição externa, sem preço representado | 16 | Sim | R$ 0 |
| Mesma inscrição externa | 17 | Não | R$ 340 |
| Scoreplace, preço único zero | 16 | Sim | R$ 0 |
| Scoreplace, preço único positivo | 16 | Não | R$ 320 |
| Duas categorias, uma de preço zero e outra positiva, mesmo que os 16 inscritos sintéticos estejam na gratuita | 16 | Não | R$ 320 |
| Preço base zero com repasse da taxa ao inscrito | 16 | Não | R$ 320 |

Esses resultados saíram de `quote` e `isFeeExempt` no núcleo puro. A linha de categorias não passa categorias reais ao cálculo: ela demonstra precisamente que a elegibilidade usa a **tabela configurada**, não a distribuição dos inscritos. O modo externo não contém informação suficiente para distinguir um evento gratuito de um evento cobrado fora do Scoreplace. Logo, a isenção nesse modo é uma política assumida pelo código, não uma conclusão sobre o valor pago por participantes. É necessária decisão comercial explícita antes de mudar essa regra.

## Fronteira com o sorteio e mudança de elenco

`assertCanDraw` exige inscrição fechada; ela e `assertCanPublishPendingDraw` verificam pagamentos individuais sem pendência e quitação válida para o fingerprint vigente, salvo isenção aplicável. A guarda de publicação não repete, nesse núcleo, a verificação de inscrição fechada; a porta completa precisa ser examinada para afirmar esse requisito. O serviço contém `canRecoteAfterFreeDraw`: se um torneio com chave já gerada passou a pelo menos 17 pessoas, tinha cotação sem valor e não possui tentativa de cartão, Pix informado, estorno ou valor pago, permite nova cotação após a chave. O teste de serviço cobre a passagem sintética a 17 pessoas e cotação de R$ 340. Essa exceção não demonstra, sozinha, como a nova pessoa entrou nem quais ações esportivas ficam suspensas até a quitação; essas portas exigem auditoria separada.

## Contrato a decidir

1. Separar **origem da inscrição**, **se há cobrança ao participante** e **quem recebe**. Inscrição externa não fornece ao sistema prova de gratuidade. Definir se a isenção comercial depende da gratuidade declarada, da cobrança efetiva, de uma política independente ou apenas da origem.
2. Definir se o critério de torneio pago considera qualquer categoria configurada ou apenas inscrições efetivamente cobradas. A decisão precisa ser estável entre simulação, cotação, aceite financeiro e relatório.
3. Tratar a passagem da isenção à cobrança após sorteio como transição financeira e operacional explícita: cotação nova, ciência da organização, estado de bloqueio aplicável, quitação e recibo. Evitar que um `quoteId` antigo seja interpretado como pagamento da nova base.
4. Registrar versão da política de isenção no contrato/cotação para que mudanças comerciais futuras não reinterpretem torneios históricos. Não usar nome ou ID do evento para escolher a regra.

## Limite da prova

A tabela executa o núcleo em memória. A leitura de `tournament-billing-service.js`, das guardas de sorteio e dos testes existentes é estática; não houve emulador Firestore, Stripe, banco ou torneio real. Os valores da tabela são exemplos sintéticos, não preços aprovados para o produto.
