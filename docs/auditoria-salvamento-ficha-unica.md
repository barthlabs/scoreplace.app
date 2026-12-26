# Ficha única: significado do botão Salvar

Leitura do código local em 07/12/2026, após `fe7b5c0b0`. Foram examinados `js/views/create-tournament.js`, `js/views/tv-layout-editor.js`, `js/store.js`, `tests/l7-form-confirmation-browser.test.js` e os contratos de configuração. Nenhum torneio real foi consultado ou editado.

## Intenção e comportamento observado

O proprietário definiu criação e edição como a mesma ficha. “Salvar” precisa indicar quais decisões da ficha foram aceitas, quais foram recusadas por fatos já produzidos e quais continuam pendentes. A proteção da grade publicada é válida: a edição visual não deve reenviar sorteio nem placares.

Na edição, `_saveTournamentClickHandler` verifica primeiro alterações de identidade visual e da TV. Se houver qualquer uma, grava `brandingPatch` por `AppStore.addTournament`, depois chama `_tvEditorSaveChanges` quando necessário, mostra “Personalização salva” e **retorna antes de montar `tourData`**. Alterações simultâneas em formato, esporte, agenda, inscrição e demais campos da ficha não são enviadas nessa ação. A mensagem diz “Outras alterações da ficha não foram salvas”, mas o mesmo botão único conclui a ação com estado visual de sucesso. Quando não há mudança visual, o ramo amplo monta `tourData`, aplica as guardas de chave publicada e chama `AppStore.addTournament` uma vez.

O teste existente `tests/l7-form-confirmation-browser.test.js` afirma deliberadamente que salvar TV envia só nome e visual, sem grade, e que salvar logo envia só logo. Isso protege a grade contra reenvio, mas não cobre uma edição combinada de visual com decisão estrutural ainda válida. Na exceção por grade publicada, o `catch` também pode salvar só o nome ou só a TV e informar que o resto não foi salvo. São caminhos distintos que devem constar do contrato de um único comando visível.

## Contraexemplo executado

Extraí pelo AST e executei em VM o **handler real** com um torneio sintético. A ficha continha nome novo, `coverColor:'#123456'`, TV alterada e esporte mostrado como `Beach Tennis`; o torneio anterior tinha esporte `Tênis`. A execução fez duas chamadas simuladas: `AppStore.addTournament({id,coverColor,name})` e `_tvEditorSaveChanges()`. Nenhuma incluiu `sport`. O retorno mostrou “Personalização salva” e o campo de esporte permaneceu alterado na tela. O VM não exercita o servidor nem prova que essa alteração esportiva seria permitida no estado concreto do torneio; prova que ela sequer foi submetida à validação.

As duas gravações visuais também não são atômicas: a primeira pode confirmar e a segunda falhar. O handler então mostra erro geral, embora cor/nome já tenham sido gravados. Isso é inferido da ordem de `await` e das duas portas de escrita; não reproduzi uma falha de rede integrada. Uma tentativa posterior precisa distinguir o que já confirmou do que continua pendente.

O teste Chromium foi solicitado localmente, mas o processo do navegador não iniciou neste sandbox (`MachPortRendezvousServer: Permission denied`). A análise de fluxo e o contraexemplo em VM são as provas desta passagem; o teste de navegador não é declarado como aprovado.

## Contrato de aceitação a fechar

1. Um clique em “Salvar” deve produzir um recibo por decisão alterada: aplicada, recusada com motivo, ou ainda pendente. Alterações que a fase do torneio não permite devem ser identificadas antes ou durante a validação, não desaparecer por precedência da personalização.
2. Preservar a fronteira da grade publicada sem transformar visual e esporte em duas fichas implícitas. Se comandos técnicos separados forem necessários, coordenar sua ordem, resultado parcial, revisão do agregado e apresentação do estado final na mesma ficha.
3. Testar edição combinada antes da chave e após publicação: visual + formato, TV + agenda, nome + inscrição, apenas visual e apenas decisão esportiva. Comparar campos exibidos, patch enviado, resposta do servidor, reabertura e indicadores de pendência. Injetar falha entre as duas gravações visuais.
4. No futuro design system, decidir como se mostram seções expansíveis, alterações pendentes, restrições por fase e recibos; não inferir a ordem das decisões do formulário atual, cujo fluxo anterior foi rejeitado.

Esta auditoria não modifica produto nem escolhe a aparência do editor.

## Coordenação da ficha e da personalização

O editor compara o estado aberto dos controles e a configuração FORMAT2 normalizada com o rascunho atual. Quando há alterações esportivas ou de outras seções junto com a personalização, o comando principal é executado antes dos comandos visuais. Uma falha visual após o comando principal informa a gravação parcial e mantém a ficha aberta. A gravação exclusivamente visual conserva sua porta própria para proteger a grade publicada.

A visão geral sinaliza resumos que diferem da abertura e apresenta o erro na própria ficha. O teste Chromium dirigido cobre o envio conjunto e a falha da TV. A comparação de controles locais não certifica todos os efeitos do servidor. A atomicidade entre comandos e recibos completos por decisão continuam pendentes.

## Recibo de comandos

O editor registra a conclusão, falha e pendência dos comandos principal, de personalização e de TV em ordem. A TV pode retornar sem alteração. O recibo reflete a resolução dos comandos e não certifica por si só todos os efeitos persistidos. Não há transação distribuída nem repetição automática. Uma nova tentativa pode reenviar comandos já concluídos; a comparação do estado e os efeitos secundários ainda precisam de validação integrada.
