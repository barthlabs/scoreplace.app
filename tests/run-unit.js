/* Runner dos testes unitários headless — node tests/run-unit.js (ou npm test).
 * Roda cada suíte em processo próprio, mostra a saída e agrega o resultado.
 * Exit code != 0 se qualquer suíte falhar (serve pra CI / pre-deploy).
 * Desde 2.1.99 roda em PARALELO — o desenho e o porquê estão na nota do runner, no fim
 * deste arquivo, junto da lista de exclusivas.
 */
const path = require('path');

/* ── EMULADOR PENDURADO DERRUBA A SUÍTE SEGUINTE ─────────────────────────────────────
 * Quatro ciclos perdidos em 03/set/2026, sempre igual: uma suíte é interrompida (ou dois
 * gates rodam juntos) e o Firestore Emulator fica VIVO segurando a porta. A próxima
 * execução falha com `Could not start Firestore Emulator, port taken` — em suítes que não
 * têm defeito nenhum (`rules-contencao-avanco-de-fase`, `recuperar-fase2-no-emulador`,
 * `test-corrida-slot-emu`). O diagnóstico custa mais que o conserto: parece bug do código.
 *
 * Aqui a suíte começa limpando o que ficou pendurado de execuções ANTERIORES. Só mata
 * processo de emulador do Firebase — o padrão casa `firebase`+`emulator`/`firestore` na
 * linha de comando, então um java qualquer do dono não entra. Falhar aqui NÃO derruba o
 * runner: se não deu pra limpar, a suíte roda e a mensagem do emulador aparece como antes.
 * ⛔ Não é "matar o que atrapalha": é matar o que ESTA suíte deixou para trás e ninguém
 * mais usa. [[feedback_instrumentacao_nao_pode_cobrar_pedagio]] */
(function _limpaEmuladorPendurado() {
  try {
    const { execSync } = require('child_process');
    /* ⛔ CASAR O PROGRAMA, NÃO O TEXTO DA LINHA. A 1ª versão grepava `ps -Ao pid,command`
     * por 'firebase|firestore' — e casou com o PRÓPRIO SHELL que roda este comando, porque
     * essas palavras aparecem na linha de comando dele. Ou seja: mataria quem executa os
     * testes. Peguei no controle antes de rodar.
     * Agora o filtro é em DUAS partes: o executável (`comm`) tem que ser java/node E os
     * argumentos têm que citar o emulador do Firestore. Um shell tem `comm` = zsh e não
     * passa. [[feedback_never_invent_config_to_silence_error]] */
    const saida = execSync('ps -Ao pid=,comm=,args= 2>/dev/null || true', { encoding: 'utf8', timeout: 5000 });
    const pids = saida.split('\n').map(function (linha) {
      const m = linha.trim().match(/^(\d+)\s+(\S+)\s+([\s\S]*)$/);
      if (!m) return null;
      const pid = m[1];
      const exe = (m[2] || '').split('/').pop().toLowerCase();
      const args = m[3] || '';
      /* ⛔ SÓ JAVA. Quem segura a porta é o processo JAVA do emulador; o `node` que o
       * envolve (`firebase emulators:exec`) morre junto e matá-lo não libera nada.
       * E incluir `node` era perigoso pelo MESMO motivo da 1ª versão: qualquer script node
       * cujos ARGUMENTOS citem "firestore" casava — inclusive o controle que eu rodei pra
       * conferir este filtro. Java + o jar do emulador é assinatura que só ele tem. */
      if (exe !== 'java') return null;
      if (!/cloud[_-]?firestore/i.test(args)) return null;
      if (String(process.pid) === pid) return null;                      // nunca a si mesmo
      return pid;
    }).filter(Boolean);
    if (!pids.length) return;
    pids.forEach((pid) => { try { process.kill(Number(pid), 'SIGTERM'); } catch (e) {} });
    console.log('▸ emulador pendurado de execução anterior encerrado (' + pids.length + ') — a porta estava presa');
  } catch (e) { /* sem ps, sem permissão: segue o jogo */ }
})();

const ROOT = path.join(__dirname, '..');
const SUITES = [
  'tests/scoreplace-2027-statistics.test.js',
  'tests/scoreplace-2027-tokens.test.js',
  'tests/scoreplace-2027-notif-nomes.test.js',
  'tests/todos-torneios-legibilidade.test.js',
  'tests/todas-pessoas-progressivas.test.js',
  'tests/venues-disclosure.test.js',
  'tests/scoreplace-obscura-fetch.test.js',
  'tests/scoreplace-2027-knowledge.test.js',
  'tests/scoreplace-fs-jornada.test.js',
  'tests/scoreplace-formatos-conhecimento.test.js',
  'tests/dashboard-result-header.test.js',
  'tests/scoreplace-2027-lab-summary.test.js',
  'tests/scoreplace-2027-monitoramento.test.js',
  'tests/scoreplace-2027-voltar.test.js',
  'tests/scoreplace-2027-reversao.test.js',
  'tests/dashboard-novidades-resumo.test.js',
  // Executa o build reproduzível antes de qualquer emulador ou suíte pesada: ele monta
  // `www/` três vezes e pode demorar quando o host já está sob carga.
  'tests/build-www-deterministico.test.js',
  // Este teste de concorrência passou isolado, mas excedeu o prazo após a
  // sequência de emuladores E13–E15. Rode-o com o hub limpo, antes dos demais.
  'tests/e16-contrato-transversal-emulator.test.js',
  'tests/effective-schedule-slot.test.js',
  'tests/configurar-criterios-torneio.test.js',
  'tests/criteria-signature-update-emulator.test.js',
  'tests/formed-opening-config-summary.test.js',
  'tests/editor-draft-client-revision.test.js',
  'tests/ancora-entrada-jogo.test.js',
  'tests/entrada-ultimo-jogo.test.js',
  'tests/canonical-monarch-storage.test.js',
  'tests/cohost-historical-contact.test.js',
  'functions/test-placeholder-category-batch-core.js',
  'tests/placeholder-category-batch-emulator.test.js',
  'tests/placeholder-category-batch-client.test.js',
  'tests/e13-analise-ui.test.js',
  'tests/e13-atribuicao-emulator.test.js',
  'tests/e13-atribuicao-legado-emulator.test.js',
  'tests/e14-categories-ui.test.js',
  'tests/category-removal-core.test.js',
  'tests/e14-category-emulator.test.js',
  'tests/e15-late-emulator.test.js',
  'tests/e15-late-ui.test.js',
  'tests/e15-late-rules.test.js',
  'tests/e17-perfil-uid-ui.test.js',
  'tests/e18-identity-ui.test.js',
  'tests/modal-overlay-header-mask.test.js',
  'tests/public-canonical-roster-client.test.js',
  'tests/enrollment-report-current-categories.test.js',
  'tests/registration-settings.test.js',
  'tests/registration-payment-core.test.js',
  'tests/registration-payment-service.test.js',
  'tests/registration-payment-index-context.test.js',
  'tests/pro-checkout-core.test.js',
  'tests/deploy-functions-stripe-only.test.js',
  'tests/mirror-deploy-guard.test.js',
  'tests/rules-tournament-billing.test.js',
  'tests/tournament-contingency-protocol.test.js',
  'tests/tournament-contingency-db.test.js',
  'tests/tournament-contingency-sync.test.js',
  'tests/tournament-contingency-web.test.js',
  'tests/contingency-slot-wo-contract.test.js',
  'tests/tournament-contingency-integration.test.js',
  'tests/result-history-visibility-parity.test.js', // emulador 8134; política JS × Rules aninhadas
  'tests/result-visibility-write-plan.test.js', // E01: plano atômico, teto e prova de roster
  'tests/result-history-page-core.test.js', // paginação, filtragem e cursor opaco da 3.2.8
  'tests/result-history-page-emulator.test.js', // consulta Admin real por caminho, emulador demo
  'tests/result-history-client-page.test.js', // cliente junta páginas e propaga falha
  'tests/e05-canonical-history-record.test.js', // torneios do jogo físico, casuais separados
  'tests/e05-merge-sweeps-physical-only.test.js', // fusão de conta não regrava results
  'tests/e05-historico-aplicador.test.js', // backup e CAS do lote de histórico
  'tests/storage-payment-proof.test.js',
  'tests/pix-brcode.test.js',
  'tests/tournament-fee-simulator.test.js',
  'tests/tournament-billing-core.test.js',
  'tests/tournament-billing-transaction-guard.test.js',
  'tests/tournament-billing-service.test.js',
  'tests/sandbox-enrollment-route.test.js',
  'tests/neon-sandbox-guard.test.js',
  'tests/operation-day.test.js',
  'tests/operation-router-regions.test.js',
  'tests/placar-primeiro-clique-confirma-sem-salto.test.js',
  'tests/operation-router-v3.test.js',
  'tests/operation-router-central-actions.test.js',
  'tests/check-served-operation-revision.test.js',
  'tests/refresh-score-regions-rollback.test.js',
  'tests/refresh-score-regions-stage.test.js',
  'tests/draw-operation-audit.test.js',
  'tests/advance-legacy-native-operation.test.js',
  'tests/operation-regions-v3-config.test.js',
  'tests/operation-control-transaction.test.js',
  'tests/operation-queue-protocol.test.js',
  'tests/queued-score-idempotency.test.js',
  'tests/operation-receipt-core.test.js',
  'tests/operation-receipt-wo-handler.test.js',
  'tests/operation-probe-readonly.test.js',
  'tests/live-operation-readiness.test.js',
  'tests/arbitragem-na-ficha.test.js',
  'tests/tournament-claim-entry.test.js',
  'tests/team-enroll-consent.test.js',
  'tests/neon-painel-sorteio-safe.test.js',
  'tests/backend-targeted-publication.test.js',
  'tests/central-source-digest.test.js',
  'tests/end-court-readiness-core.test.js',
  'tests/end-court-refresh-contract.test.js',
  'tests/regulamento-neon.test.js',
  'tests/regulamento-cult.test.js',
  'tests/tournament-regulation-core.test.js',
  'tests/regulation-upload-policy.test.js',
  'tests/tv-result-visibility.test.js',
  'tests/tournament-regulation-db.test.js',
  'tests/tournament-regulation-emulator.test.js',
  'tests/tournament-regulation-browser.test.js',
  'tests/moveer-regulation-html.test.js',
  'tests/moveer-rotation.test.js',
  'tests/rotation-table-config.test.js',
  'tests/rotation-table-editor-browser.test.js',
  'tests/scoreplace-skills-catalog.test.js',
  'tests/tournament-form-overview.test.js',
  'tests/tournament-save-receipt.test.js',
  'tests/profile-disclosures-browser.test.js',
  'tests/venue-owner-disclosures.test.js',
  'tests/historicos-disclosure.test.js',
  'tests/progressive-filter-bar.test.js',
  'tests/design-system-navegacao.test.js',
  'tests/dashboard-entrada-simplificada.test.js',
  'tests/notificacoes-legibilidade.test.js',
  'tests/notificacoes-densidade-browser.test.js',
  'tests/notificacoes-placar-reflow-browser.test.js',
  'tests/divulgacao-progressiva-dashboard.test.js',
  'tests/moveer-tournament-draw.test.js',
  'tests/external-official-draw-core.test.js',
  'tests/cult-regulation-html.test.js',
  'tests/neon-sequencia-fotos.test.js',
  'tests/tournament-import.test.js',
  'tests/discovery-cache-account-scope.test.js',
  'tests/manual-name-unique-core.test.js',
  'tests/native-update-policy.test.js',
  'tests/native-release-candidate.test.js',
  'tests/format-intent-validation.test.js',
  'tests/test-mode-tournament.test.js',
  'tests/draw-checkpoint-emulator.test.js',
  'tests/draw-checkpoint-rules.test.js',
  'tests/test-mode-core.test.js',
  'tests/super8-game-duration-form-contract.test.js',
  'tests/tournament-titles.test.js',
  'tests/super-eight-core.test.js',
  'tests/rotation-category-rules.test.js',
  'tests/category-rotation-sliders.test.js',
  'tests/game-mode-selectors-browser.test.js',
  'tests/custom-scoring-options-browser.test.js',
  'tests/custom-scoring-engine-browser.test.js',
  'tests/custom-scoring-result-boundary.test.js',
  'tests/category-qualification-browser.test.js',
  'tests/editor-capacity-save-browser.test.js',
  'tests/category-rotation-sliders-browser.test.js',
  'tests/universal-phase-grid-emulator.test.js',
  'tests/canonical-draw-balance-emulator.test.js',
  'tests/category-rotation-sliders-emulator.test.js',
  'tests/group-category-rules.test.js',
  'tests/group-category-config-browser.test.js',
  'tests/group-category-config-emulator.test.js',
  'tests/super-eight-standings-presence.test.js',
  'tests/dupla-final-option.test.js',
  'tests/final-series.test.js',
  'tests/line-rank-ranges.test.js',
  'tests/best-next-by-group.test.js',
  'tests/draw-seed-core.test.js',
  'tests/draw-replay-name-independent.test.js',
  'tests/future-phase-config.test.js',
  'functions-autodraw/test-super-eight.js',
  'tests/format2-legacy-translation.test.js',
  'tests/migrar-fmt2-core.test.js',
  'tests/busca-nomes-sem-acento.test.js',
  'tests/asc-build-selection.test.js',
  'tests/bracket-policy.test.js',
  'tests/l7-surplus-decision-persistence.test.js',
  'tests/l7-elimination-policy-writes.test.js',
  'tests/l7-advance-phase-client-snapshot.test.js',
  'tests/l7-late-entry-active-phase.test.js',
  'tests/l7-surplus-late-entry.test.js',
  'tests/l7-administrative-result-reload.test.js',
  'tests/l7-surplus-position-in-bracket.test.js',
  'tests/l7-surplus-decision-receipt.test.js',
  'tests/l7-surplus-first-round-transaction.test.js',
  'tests/l7-policy-editor-transition.test.js',
  'tests/logo-local-no-cabecalho.test.js',
  /* ⛔ Bloco 7: as 61 linhas da planilha do dono, a política ausente e o redesenho nos três desenhos. */
  'tests/matriz-dos-tres-desenhos.test.js',
  'tests/politica-ausente-e-a-de-hoje.test.js',
  'tests/redesenhar-vale-nos-tres-desenhos.test.js',
  /* ⛔ Portões da ordem do dono: a política atravessa TODOS os caminhos, e o 3º lugar existe sempre. */
  'tests/nenhum-caminho-desenha-chave-sem-politica.test.js',
  'tests/terceiro-lugar-existe-sempre.test.js',
  'tests/third-place-optional-flow.test.js',
  'tests/nome-da-rodada-e-conceito.test.js',
  'tests/placar-aparece-sem-refresh.test.js',
  'tests/placar-nao-volta-a-zero-apos-eco.test.js',
  'tests/classificacao-nao-sai-com-repescagem-indefinida.test.js',
  'tests/classificacao-congelada-reidrata-o-nome.test.js',
  'tests/classificacao-chave-canonica.test.js',
  'tests/classificacao-repescagem-dupla-refeita.test.js',
  'tests/trofeu-podio-por-uid.test.js',
  'tests/trophies-disclosure-browser.test.js',
  'tests/trophy-writes-are-server-only.test.js',
  'tests/saldo-e-sempre-na-unidade-mais-rica.test.js',
  'tests/repescagem-decidida-nao-se-reescreve.test.js',
  'tests/vaga-carimbada-nao-muda-no-servidor.test.js',
  'tests/vaga-e-uid-nunca-so-nome.test.js',
  'tests/tela-nao-pinta-contradicao.test.js',
  'tests/ouvinte-de-partes-nao-desiste-calado.test.js',
  'tests/scripts-de-conserto-nao-gravam-torto.test.js',
  'tests/jogo-disputado-nao-mostra-data-marcada.test.js',
  'tests/decisao-do-tardio-na-folga-e-transacional.test.js',
  'tests/app-check-fecha-a-porta-publica.test.js',
  'tests/politica-da-chave-e-escolha-do-organizador.test.js',
  'tests/politica-chave-exige-escolha.test.js',
  'tests/casual-dupla-e-segundo-sacador.test.js',
  'tests/placar-melhor-de-3-nao-vira-um-set.test.js',
  'tests/l13-carimbo-de-sessao.test.js',
  'tests/l16-disponibilidade-deixa-rastro.test.js',
  'tests/ir-para-o-torneio-leva-ao-jogo.test.js',
  'tests/sessao-do-firebase-nao-da-falso-negativo.test.js',
  'tests/deploy-functions-nao-confirma-falha.test.js',
  'tests/deploy-functions-segredos-por-lote.test.js',
  'tests/zero-do-set-em-disputa-vira-travessao.test.js',
  'tests/placar-alinha-os-sets-em-coluna.test.js',
  'tests/placar-grade-canonica-todas-telas.test.js',
  'tests/regua-das-rodadas-nao-encavala.test.js',
  'tests/favicon-na-raiz-existe.test.js',
  'tests/prazo-se-corrige-com-chave-sorteada.test.js',
  'tests/icone-enche-o-espaco.test.js',
  'tests/hora-nao-perde-o-que-se-digita.test.js',
  'tests/coluna-do-tiebreak-nao-cola.test.js',
  'tests/wo-card-diz-de-onde-veio.test.js',
  'tests/wo-lista-ativa-canonica.test.js',
  'tests/wo-manual-identity.test.js',
  'tests/wo-uid-only-storage-contract.test.js',
  'tests/espera-usa-o-card-canonico.test.js',
  'tests/uma-barra-de-busca-por-lista.test.js',
  'tests/ir-para-o-jogo-monta-a-chave.test.js',
  'tests/novidades-le-o-espelho.test.js',
  'tests/grupo-do-whats-em-todo-card-da-tela-inicial.test.js',
  'tests/ir-para-o-jogo-espera-a-chave-nascer.test.js',
  'tests/ir-para-o-jogo-scroll-horizontal.test.js',
  'tests/next-game-card-focus-geometry.test.js',
  'tests/bracket-source-link-navigation.test.js',
  'tests/bracket-tree-zoom.test.js',
  'tests/bracket-round-toggle.test.js',
  'tests/cache-podre-do-firestore-se-joga-fora.test.js',
  'tests/sem-credencial-guardada-abre-o-seletor.test.js',
  'tests/mesmo-link-do-grupo-nao-avisa-de-novo.test.js',
  'tests/digest-nao-manda-a-mesma-novidade-duas-vezes.test.js',
  'tests/quem-cai-fica-no-fim-da-chave.test.js',
  'tests/abrir-o-torneio-cai-no-meu-jogo.test.js',
  'tests/nivel-do-aviso-de-placar-e-de-quem-recebe.test.js',
  'tests/liberar-versao-da-apple-nao-fica-parada.test.js',
  'tests/app-store-release-sempre-automatica.test.js',
  'tests/contador-de-trofeu-se-reconta.test.js',
  'tests/porta-de-email-de-conta-tem-limite.test.js',
  'tests/aviso-guardado-nao-diz-hoje-e-pronto.test.js',
  'tests/aviso-carrega-o-uid-de-quem-mandou.test.js',
  'tests/espelho-publico-nao-leva-email-nem-telefone.test.js',
  'tests/ver-a-chave-nao-baixa-a-ficha-de-ninguem.test.js',
  'tests/explorar-nao-baixa-ficha-privada.test.js',
  'tests/partner-picker-le-perfil-publico.test.js',
  'tests/enquete-contato-usa-elenco-restrito.test.js',
  'tests/contato-direto-do-torneio-e-restrito.test.js',
  'tests/email-do-organizador-so-para-o-elenco.test.js',
  'tests/aviso-exclui-por-uid-e-por-email.test.js',
  'tests/card-do-resumo-conta-pelo-contador.test.js',
  'tests/summary-v2-release-gate.test.js',
  'tests/omitir-nao-apaga-precisa-de-sentinela.test.js',
  'tests/convite-de-amigos-nao-baixa-contatos.test.js',
  'tests/analise-de-inscritos-usa-porta-restrita.test.js',
  'tests/fusao-do-login-usa-porta-restrita.test.js',
  'tests/foto-da-chave-nao-abre-a-ficha.test.js',
  'tests/presencas-de-amigos-nao-abrem-ficha-privada.test.js',
  'tests/contar-gente-nao-e-baixar-gente.test.js',
  'tests/saber-quem-e-nao-abre-a-ficha.test.js',
  'tests/convite-de-arbitro-nao-grava-contato.test.js',
  'tests/referee-score-card-permissions.test.js',
  'tests/trofeu-e-ranking-nao-abrem-a-ficha.test.js',
  'tests/cep-preferido-tem-uma-forma-so.test.js',
  'tests/parte-que-nao-chegou-nao-vira-lista-vazia.test.js',
  'tests/sorteio-nao-sorteia-meio-elenco.test.js',
  'tests/porta-de-wo-e-de-quem-joga.test.js',
  'tests/import-do-letzplay-sai-do-perfil.test.js',
  'tests/escrita-que-falha-nao-some.test.js',
  'tests/aviso-de-placar-diz-quem-lancou.test.js',
  'tests/inscricao-nao-usa-email-como-nome.test.js',
  'tests/telefone-repetido-nao-une-conta.test.js',
  'tests/erro-de-leitura-nao-vira-resposta.test.js',
  'tests/segunda-conta-explica-e-age.test.js',
  'tests/o-site-nao-publica-o-repositorio.test.js',
  'tests/fusao-tem-volta.test.js',
  'tests/fusao-e-volta-no-emulador.test.js',
  'tests/celular-do-casal-no-emulador.test.js',
  'functions/test-desfazer-fusao-core.js',
  // Formar/desfazer dupla altera a quantidade de registros físicos do elenco.
  // O marcador de partes precisa acompanhar essa transação ou a tela fica em
  // “Carregando…” mesmo com as pessoas já salvas na subcoleção.
  'functions/test-split-parts-marker.js',
  'functions/test-category-eligibility-core.js',
  'functions/test-legacy-category-definition-core.js',
  'tests/planejamento-fases-legadas.test.js',
  'tests/auditar-inscricoes-canonicas-core.test.js',
  'tests/migrar-fases-legadas-lote.test.js',
  'tests/aprovacao-fases-core.test.js',
  'functions/test-registration-lifecycle-core.js',
  'functions/test-registration-merge-core.js',
  'functions/test-push-token-core.js',
  'functions/test-blocked-users-core.js',
  'functions/test-phone-verification-attempt-core.js',
  'tests/no-magic-link-login.test.js',
  'tests/l7-canonical-registration-cf-only.test.js',
  'tests/canonical-roster-write-boundary.test.js',
  'tests/l7-category-definitions-cf-only.test.js',
  'tests/telefone-do-organizador-caduca.test.js',
  'tests/rules-mudou-tem-de-ser-testada.test.js',
  'tests/legacy-phase-projection-core.test.js',
  'tests/notification-authority-catalog.test.js',
  'tests/notification-authority-core.test.js',
  'tests/notification-client-callable-contract.test.js',
  'tests/legacy-phase-write-boundary.test.js',
  'tests/canonical-phase-read-boundary.test.js',
  'tests/migrar-fases-legadas-core.test.js',
  'tests/migrar-fases-legadas-cas-emulador.test.js',
  'tests/advance-decisions-contract.test.js',

  /* ⭐ AS 9 DO AUTODRAW SAÍRAM DO LIMBO "MANUAL" (13/set/2026).
   * Elas estavam num grupo do catálogo chamado `autodraw-manual`: existiam, tinham comando
   * escrito, e ninguém rodava. Conferi as 9 uma a uma — todas VERDES, todas em milissegundos
   * e NENHUMA precisa de emulador. Não havia motivo para ficarem fora; havia motivo para
   * apodrecerem, que é o mesmo que aconteceu com 4 das 14 suítes de regras.
   * ⚠️ Rodam da RAIZ: o require de draw-core delas é relativo ao ARQUIVO, não ao cwd.
   * ⛔ E sem citar o caminho entre aspas neste comentário: o catálogo varre este bloco
   * procurando strings terminadas em .js, e a minha citação virou "suíte fantasma". */
  'functions-autodraw/test-closeround.js',
  'functions-autodraw/test-closeround-authz.js',
  'functions-autodraw/test-drawinitial.js',
  'functions-autodraw/test-pending-overflow-window.js',
  'functions-autodraw/test-surplus-reconcile.js',
  'functions-autodraw/test-drawround-authz.js',
  'functions-autodraw/test-format2.js',
  'functions-autodraw/test-orphan-uid.js',
  'functions-autodraw/test-persist-boundary.js',
  'functions-autodraw/test-uid-identity.js',
  'tests/stb-aparece-para-quem-lancou.test.js',
  'tests/espera-e-fora-usam-a-grade-e-a-cor-canonicas.test.js',
  'tests/l16-auditor-nao-mente-quando-nao-consegue-olhar.test.js',
  'tests/l16-hidratacao-que-falha-nao-fica-calada.test.js',
  'tests/l4-inscricao-propria-nao-grava-email.test.js',
  'tests/balao-fica-junto-do-nome-em-duas-linhas.test.js',
  'tests/nome-curto-e-longo-usam-o-mesmo-box.test.js',
  'tests/titulo-torneio-nao-corta-no-dashboard.test.js',
  'tests/l4-desvincular-email-e-do-servidor.test.js',
  'tests/lista-de-pessoas-nao-entrega-a-ficha-inteira.test.js',
  'tests/limpeza-das-confirmacoes-expiradas-roda-o-que-promete.test.js',
  'tests/acesso-sem-senha-removido.test.js',
  'tests/l14-limitador-nao-se-derrota-sozinho.test.js',
  'tests/l4-sem-leitura-morta-de-admin-email.test.js',
  'tests/l8-escopo-da-hidratacao.test.js',
  'tests/l8-hydration-boundaries.test.js',
  'tests/l8-hydration-recovery.test.js',
  'tests/dashboard-resultados-tempo-real.test.js',
  'tests/l7-form-confirmation-browser.test.js',
  'tests/l7-creation-replay-emulator.test.js',
  'tests/decisao-do-tardio-na-folga-emulador.test.js',
  'tests/tardio-entra-em-torneio-dividido.test.js',
  'tests/torneio-nasce-dividido.test.js',
  'tests/l7-creation-replay-behavior.test.js',
  'tests/elimination-policy-config-core.test.js',
  'tests/limite-por-categoria.test.js',
  'tests/horarios-estimados-editor.test.js',
  'tests/category-allocation-grid.test.js',
  'tests/category-window-shift.test.js',
  'tests/analise-gap-apos-rolagem.test.js',
  'tests/analise-geometria-real.test.js',
  'tests/analise-header-compacto.test.js',
  'functions-autodraw/test-category-capacity-core.js',
  'functions-autodraw/test-category-window-core.js',
  'tests/test-utils.js',
  // A FAIXA da revisão do GPT (scripts/revisar-com-gpt.sh) é uma REGRA sobre os arquivos, e
  // os escapes só ELEVAM. O próprio revisor pediu este teste (parecer BLOQUEIO, 04/set/2026):
  // SP_GPT_FAIXA=trivial silenciava crítica, não rastreado não contava no teto, store.js
  // numa lista à mão caía em trivial, SP_SEM_GPT liberava sem motivo. Não chama o Codex.
  'tests/revisar-com-gpt-faixa.test.js',
  'tests/l9-censo-formatos-legados.test.js',
  'tests/l7-rename-participant-core.test.js',
  'tests/rename-canonical-participant.test.js',
  'tests/camis-manual-edit.test.js',
  'tests/camis-manual-name-ui.test.js',
  'tests/rename-canonical-participant-handler.test.js',
  'tests/edit-canonical-slot-core.test.js',
  'tests/direct-athlete-editor-browser.test.js',
  'tests/tiebreaker-scroll-browser.test.js',
  'tests/phase-grid-draft-browser.test.js',
  'tests/gender-draw-canonical-browser.test.js',
  'tests/phase-grid-operation-estimate.test.js',
  'tests/participant-swap-routing.test.js',
  'tests/edit-canonical-slot-emulator.test.js',
  'tests/l7-liga-availability-cf.test.js',
  'tests/l7-liga-availability-package-boundary.test.js',
  'tests/l7-host-organization-cf.test.js',
  'tests/l7-league-season-close-cf.test.js',
  // Um deploy com a mesma versão do release anterior é um deploy fantasma: o Service Worker
  // mantém a chave velha e o usuário continua rodando o JS anterior. A trava é dupla:
  // executor no deploy e instrução explícita para a revisão Claude.
  'tests/release-version-fresh.test.js',
  'tests/hosting-is-the-only-version-cut.test.js',
  // Cada FASE pode ter o seu formato de partida (1 set na classificatória, melhor de 3 com
  // super tie-break na eliminatória — pedido do dono com a Confra de exemplo). Guarda o
  // caminho INTEIRO, não o desenho: cfg.eliminatoria.scoring → compileToPhases →
  // phases[elim].scoring → window._effectiveScoring, que é quem o jogo consulta. O código
  // antigo carimbava `scoring: null` em toda fase e nada escrevia por cima.
  'tests/formato-da-partida-por-fase.test.js',
  // A fase 2 do Rei/Rainha forma Ouro/Prata DENTRO do grupo (1º+2º e 3º+4º), e isso tem de
  // sair dos SELETORES. O escopo por-grupo era `cfg.grupos > 1`, mas no R/R esse slider é
  // da Fase de GRUPOS e não fala do R/R — ele monta grupos de 4 sozinho. A Confra tem
  // `grupos:1` e 34 grupos na quadra, então o motor pareava o ranking GERAL plano (1º+2º
  // do TORNEIO) em vez de 1º+2º de cada grupo. Cobre as duas metades — o que os seletores
  // viram config, e o que o motor faz com ela — mais a semeadura por cabeça de chave.
  'tests/ouro-prata-sai-dos-seletores.test.js',
  // Duas funções respondem "quem classifica" — `selectQualifiers` (o pré-cheque do painel
  // "promover linha") e `buildPhaseBrackets` (quem MATERIALIZA a fase) — e montavam os opts
  // à mão, cada uma do seu jeito. Medido no Confra: o pré-cheque via Ouro=1/Prata=1 e a fase
  // nascia 35/35. Como o gate recusa `size<=1`, o painel NUNCA aparecia — e com 35/35 (dois
  // ímpares) ele DEVIA. O organizador perdia a decisão sem saber que existia.
  'tests/duas-portas-um-classificado.test.js',
  // O outro lado da mesma fronteira: um torneio com os grupos em DOIS estados (25 já
  // congelados, 10 não) passando pelo `_advanceMultiPhase` REAL. Quem tem retrato não é
  // reescrito nem "porque o sistema melhorou"; quem não tem é congelado pela classificação
  // que a TELA mostrava no instante anterior. Fecha no oráculo de produção da Confra:
  // 105 jogos na fase 0, 70 duplas, 100 jogos, 140 top-4, nenhum 5º, Rodada 2 e 0/100.
  'tests/congelada-nasce-no-avanco-e-nunca-muda.test.js',
  'tests/organizer-progressive-tools.test.js',
  // Havia DOIS "Avançar de fase" nas Ferramentas do Organizador, lado a lado, disparando a
  // MESMA _advanceMultiPhase (medido no render real: 2 botões). Este mede o HTML que
  // renderTournaments produz — e cobre as três formas, porque o _advBtn só existia dentro do
  // ramo isLigaAutoDraw: apagar só o duplicado deixaria duas delas SEM ação de avanço.
  'tests/avancar-de-fase-e-um-botao-so.test.js',
  'tests/uma-definicao-de-liga.test.js',
  'tests/current-phase-presence-gate.test.js',
  'tests/current-phase-round-engine.test.js',
  'tests/group-nav-current-phase.test.js',
  'tests/auto-draw-fase-atual.test.js',
  'tests/sorteio-da-fase-nao-e-do-torneio.test.js',
  'tests/rei-rainha-nao-se-pergunta-a-mao.test.js',
  'tests/identidade-manual-atravessa-a-dupla.test.js',
  'tests/dispensa-nao-vale-para-sempre.test.js',
  'tests/email-mora-so-no-perfil.test.js',
  'tests/campanha-do-rosto-nao-tranca-o-app.test.js',
  'tests/passkey-recusa-o-que-tem-que-recusar.test.js',
  'tests/passkey-nao-promete-o-que-nao-cumpre.test.js',
  'tests/uma-porta-para-chamar-a-cf.test.js',
  'tests/portas-que-o-app-chama-existem.test.js',
  'tests/sonda-callables-le-o-mesmo-contrato.test.js',
  'tests/aviso-ao-organizador-e-por-uid.test.js',
  // ⭐ E ele tem que aparecer TAMBÉM no sandbox do dono. Ali o atalho sumia porque o
  // torneio dividido chega com os grupos apontando pros jogos por `matchIds` e ninguém
  // religava DEPOIS da montagem — `_phasesPhaseComplete` respondia `false` pra sempre.
  // O torneio real disfarçava: o ouvinte reidrata a cada eco, e sandbox não ecoa.
  'tests/atalho-de-avancar-aparece-no-sandbox-do-dono.test.js',
  // A sincronização administrativa é uma fotografia parcial. No sandbox dividido ela
  // não pode recalcular as partes nem transformar ausência em delete de inscritos/jogos.
  'tests/sandbox-sync-nao-apaga-partes.test.js',
  // A tela de avanço falava só dos que se desativaram; quem levou W.O. também não entra no
  // sorteio e ficava invisível. Agora aparece — em VERMELHO, como nas listas onde já está —
  // mas como INFORMAÇÃO: virar uma terceira opção é o defeito da v2.0.36 (W.O. na lista de
  // espera). Mais Cancelar/Confirmar e Cancelar/Seguir em barra FIXA no topo dos dois painéis.
  'tests/quem-nao-entra-no-sorteio-aparece.test.js',
  // O sandbox no banco já era réplica fiel (CONFRA.QA.S1: 0 divergências) e a TELA mostrava
  // torneio vazio — o defeito era só o caminho de LEITURA: o ouvinte de `sandboxes` não
  // passava pela porta de hidratação que o de `tournaments` usa. Executa o `_sbIngest` REAL
  // e traz o da 2.1.88 pelo `git show` como controle vermelho.
  'tests/ouvinte-de-sandbox-hidrata-como-o-real.test.js',
  // Entrar no torneio cai no TOPO DO SEU GRUPO — não no topo da página. O alvo da rolagem
  // era o JOGO da pessoa; sem jogo pendente não havia alvo nenhum, e no render Rei/Rainha o
  // grupo dela nem se anunciava. Cobre as duas metades: o render MARCA (data-my-group) e o
  // alvo (window._bracketEntryTarget) PREFERE esse grupo, com a ordem de prioridade do dono.
  'tests/entrar-no-torneio-cai-no-meu-grupo.test.js',
  // Bloco CSS sem `}` engole o RESTO do arquivo, sem erro nenhum. Aconteceu em
  // layout.css e matou 11 regras — entre elas a safe-area do PWA (cabeçalho invadindo
  // relógio/ilha) e o @media mobile inteiro. Mesma classe do <script> sem fechamento.
  'tests/css-nao-perde-regra.test.js',
  // ⭐ A cor vive na TABELA (css/paleta.css), não no seletor. As ~1.943 regras
  // [style*="cor"] custavam 1.194ms de recálculo numa tela de 5.117 elementos; 18ms
  // depois. Este teste impede o padrão de voltar.
  'tests/cor-vive-na-tabela-nao-no-seletor.test.js',
  // ⭐ SÓ 2 temas (escuro e claro). sunset/ocean saíram da escolha na v2.6.27 e o código
  // deles ficou até a 2.0.94 — código morto não é só peso, ele MENTE (me fez reportar
  // "3 temas" ao dono).
  'tests/so-existem-dois-temas.test.js',
  // Mesma classe, no HTML: uma <div> sem fechar não dá erro de sintaxe — ANINHA o resto
  // dentro dela. Na 2.0.10 o </div> do #gender-ratio-box foi apagado, #tiebreaker-section
  // foi parar dentro do #fase1-box, e o reorder do setup passou a tentar enfiar o pai
  // dentro do filho: HierarchyRequestError derrubou setupCreateTournamentModal NO MEIO.
  // Tudo que ela define depois sumiu (openEditTournamentModal, openCreateTournament,
  // _ctSetRatio…) e CRIAR e EDITAR torneio pararam — em silêncio, sem erro no console.
  'tests/form-nao-perde-div.test.js',
  // O app foi escrito olhando o tema ESCURO: caixa se destaca CLAREANDO o fundo, recua
  // ESCURECENDO, e texto de destaque é pastel. Os três hábitos INVERTEM no tema claro —
  // por isso o dono via "fonte preta em box escuro" e placar da mesma cor do card.
  // Guarda o INVARIANTE (todo hábito tem tradução declarada no claro, e nenhuma toca o
  // escuro), não os mecanismos: forma nova de quebrar contraste entra NAQUELE arquivo.
  'tests/contraste-nos-dois-temas.test.js',
  'tests/bracket-ui-contrast.test.js',
  // Texto do usuário não pode ser CORTADO, e o encolhedor de nome (.sp-name-fit, feito
  // na v1.2.30) não pode virar enfeite — ficou em 2 usos porque nada cobrava. Trava as
  // duas causas reais: `overflow-wrap:break-word` (permite quebrar mas NÃO reduz a
  // largura mínima → vaza em flex) e restauração de cor presa a TAG em superfície
  // invertida (foi o `span[style*=…]` que deixou metade da previsão ilegível).
  'tests/texto-nunca-corta.test.js',
  'tests/indicadores-torneio-canonicos.test.js',
  // "Todos / Inscrições abertas / Encerrados" varrem a PLATAFORMA (outros organizadores
  // e ocultos incluídos); os ocultos aparecem na seção colapsável, em qualquer estado.
  // Cobre LISTA e CONTADOR juntos: na 1.8.89 consertei só a lista e o pill seguiu
  // dizendo "Todos 3" com 16 torneios na base — meia correção faz a tela se contradizer.
  'tests/filtros-varrem-a-plataforma.test.js',
  // Duas regras, a mesma armadilha: decidir por TIPO/RÓTULO quando o que importa é o
  // ESTADO. (a) o aviso marca como lido sozinho quando não há mais NADA A DECIDIR nele —
  // era barrado pelo tipo `match-pending-approval` mesmo já aprovado, e ficava não lido
  // pra sempre; (b) o botão de baixar só existe quando LEVA a algum lugar — nunca no
  // nativo, e só onde a ficha da loja está publicada de verdade (Play em 404 = sem botão).
  'tests/notificacao-lida-e-botao-da-loja.test.js',
  // A caixa de notificações não pode pesar megabytes, e CONTAR não pode ser BAIXAR.
  // Medido em 17/ago/2026: 476 avisos = 1,2 MB, com 95 KB de foto base64 em CADA aviso de
  // placar — e o badge do sino baixava toda não lida só pra escrever um número, na
  // abertura. Guarda os dois invariantes (nenhum caminho grava foto; contagem é agregação
  // no servidor, com fallback pra WebView de SDK velho).
  'tests/notificacao-nao-carrega-foto.test.js',
  // "Co-organizador(a)" pra quem TEM gênero declarado — a regressão que já voltou 2x. A
  // causa nunca foi a regra de português: o rótulo era texto CONGELADO no render, lido de
  // um cache de perfil que só esquenta depois, e o re-render que corrigiria morre no gate
  // de assinatura do detalhe. Guarda o invariante: rótulo que depende de perfil declara o
  // uid e as duas formas, e se cura sozinho na hidratação — como o NOME sempre fez.
  'tests/rotulo-de-papel-se-cura.test.js',
  // A bolinha da régua seguia os PONTOS do letzplay enquanto o rótulo ao lado saía do motor
  // de categoria — duas respostas pra mesma pergunta, e quem lê acredita no desenho: a
  // Bruna aparecia "D+" com a bolinha em B-. Guarda que a posição sai do RÓTULO, na mesma
  // escala em que as letras da régua são desenhadas.
  'tests/bolinha-no-ponto-do-rotulo.test.js',
  // O cabeçalho não invade relógio/ilha em NENHUM dos 4 contextos (navegador, PWA
  // instalado, nativo iOS, nativo Android). Complementa o teste de chaves: aquele garante
  // que a regra é ALCANÇÁVEL, este que ela EXISTE pra cada contexto.
  'tests/safe-area-cobre-todo-contexto.test.js',
  // Carregando é UMA tela só. Havia CINCO — e a que o dono via "no meio da experiência"
  // era o default do _renderBallLoader (bolinha + texto, sem barra). A do router (Entrar
  // → dashboard) tinha barra INDETERMINADA, e por isso nunca mostrava %.
  'tests/carregando-e-uma-tela-so.test.js',
  // a colocação do letzplay CHEGA na tela (o motor existia e estava mudo)
  'tests/lz-colocacao-na-tela.test.js',
  // nenhuma frase da leitura culpa o letzplay (regra do dono, 2 reincidências)
  'tests/lz-nao-culpa-o-letzplay.test.js',
  // nome de torneio repetido pela fonte é colapsado
  'tests/lz-nome-de-torneio-nao-repete.test.js',
  // no celular o toque explica que a leitura é no computador
  'tests/lz-celular-avisa-que-e-so-no-desktop.test.js',
  // loja atrás do mínimo → o app oferece o zip JUNTO da loja
  'tests/ext-loja-atras-manda-pro-zip.test.js',
  // reativar não é desfeito pelo guard do elenco
  'tests/reativar-nao-desativa-sozinho.test.js',
  'tests/toggle-liga-nao-sobrescreve-placar.test.js',
  'tests/reabrir-inscricoes-nao-sobrescreve-placar.test.js',
  'tests/dissolver-times-nao-sobrescreve-placar.test.js',
  'tests/cancelar-painel-nao-sobrescreve-placar.test.js',
  'tests/enquete-writers-sao-transacionais.test.js',
  'tests/l7-opinion-poll-cf-only.test.js',
  'tests/sorteio-vagas-nao-sobrescreve-elenco.test.js',
  'tests/categorias-escrevem-no-fresco.test.js',
  'tests/category-merge-entry-identity.test.js',
  'tests/maintenance-writers-sao-transacionais.test.js',
  'tests/status-writers-sao-transacionais.test.js',
  'tests/edicao-torneio-escreve-no-fresco.test.js',
  'tests/remover-marca-legada-do-torneio.test.js',
  'tests/inscritos-escrevem-no-fresco.test.js',
  'tests/mescla-inscrito-escreve-no-fresco.test.js',
  // W.O. sempre desativa; a fila é ato da própria pessoa
  'tests/wo-sempre-desativa.test.js',
  // o suplente do W.O. respeita a proporção de gênero (o homem fura a fila de um grupo
  // 0/100 em 25/75 — ordem do dono, W.O. da Glauce no R1 Grupo R)
  'tests/wo-substituto-respeita-proporcao.test.js',
  // ⛔ PLACAR LANÇADO NUNCA É REESCRITO. Apliquei W.O. num grupo com os 3 jogos JÁ
  // lançados: o _rewriteSlot trocou o nome de quem jogou pelo do suplente DENTRO dos
  // jogos e o clearResults zerou placar e vencedor. Só o resultAt sobreviveu — foi ele
  // que provou que ali havia resultado. Regra do dono: quem sai mantém o que fez, quem
  // entra herda a POSIÇÃO. Passado é de quem jogou; futuro é de quem entra.
  'tests/placar-lancado-nunca-e-reescrito.test.js',
  // ⭐ W.O. PÓS-JOGOS (2.0.50, caso Adele): o botão de Aplicar W.O. continua pro
  // ORGANIZADOR mesmo com o grupo terminado; placar e nome de quem jogou ficam; a
  // suplente herda a vaga no elenco E a posição no retrato congelado (classifCongelada) —
  // sistemática da Juliana Reis. E a rota canônica Rei/Rainha ganha a MESMA fronteira
  // (jogo com placar não se renomeia).
  'tests/wo-pos-jogos-herda-posicao.test.js',
  // ⭐ Jogador X ocupa a VAGA na tabela do grupo, ZERADO (2.0.52, G2 do Confra) — a
  // linha aparece mas o ghost segue sem pontuar (jogo e PA), mesmo quando joga.
  'tests/jogador-x-ocupa-a-vaga-zerado.test.js',
  // ⭐ TODOS os W.O.s do grupo indicados (2.0.53) — o estado é slot único; a lista
  // completa (traces + cadeia + estado) sai de _ligaGroupWoList.
  'tests/todos-os-wos-do-grupo-indicados.test.js',
  'tests/wo-fica-no-grupo-onde-aconteceu.test.js',
  'tests/nome-do-grupo-de-whats-diz-qual-grupo.test.js',
  'tests/grupo-de-whats-e-um-link-pequeno.test.js',
  'tests/doc-publico-nao-carrega-email.test.js',
  'tests/placar-sem-sinal-vai-pra-fila.test.js',
  'tests/ouvinte-nunca-entrega-torneio-sem-jogos.test.js',
  'tests/torneio-dividido-nao-volta-pro-documento.test.js',
  'tests/conferidor-fase2-segue-a-fonte-canonica.test.js',
  'tests/conferidor-espelho-resultados.test.js',
  'tests/espelho-results-segue-jogo-dividido.test.js',
  'functions/test-match-result-mirror-core.js',
  'tests/torneio-novo-nasce-inteiro.test.js',
  'tests/gravar-torneio-dividido-roda-de-verdade.test.js',
  'tests/todo-js-que-vai-ao-ar-parseia.test.js',
  'tests/quem-esta-entrando-nao-volta-pra-landing.test.js',
  'tests/landing-tutorial-thumbnail.test.js',
  'tests/abertura-web-reserva-cabecalho.test.js',
  'tests/encerrados-em-lista-com-dobra.test.js',
  'tests/acoes-do-card-ficam-a-direita-mesmo-quebrando.test.js',
  'tests/card-de-inscrito-tem-um-dono-so.test.js',
  'tests/dupla-categoria-do-torneio.test.js',
  // Os dois hotfixes da rota de inscritos (29/ago/2026), que ficaram parados em worktree:
  // callback tardio repintava inscritos por cima do detalhe do torneio, com a URL dizendo
  // `#tournaments/<id>`. Um cobre a ENTRADA do render, o outro o callback da gravação.
  // A busca da chave casava por TRECHO contíguo: "ana r" sumia com tudo. O teste de
  // navegador que a exercita só usava consulta de UMA palavra, então ficou verde.
  'tests/busca-casa-por-palavra.test.js',
  // A busca da chave apagava tudo: `_chaveMontaTudo` montava só a camada de FORA, e os
  // cards viviam num lote DENTRO de outro — nunca entravam no DOM. Nos inscritos não há lote.
  'tests/busca-monta-lote-aninhado.test.js',
  // E a causa REAL da tela branca: `data-players` nasce sem o nome (stripado por ter conta)
  // e a cura só agia no rótulo de órfão. O filtro varria palheiro sem o nome da pessoa.
  'tests/busca-acha-nome-stripado.test.js',
  // E o caso que o dono mediu ('ro mostra, mo não'): grupo ADIADO entra no DOM só na busca,
  // com os spans de nome VAZIOS, e ninguém pedia os perfis — o nome não existia pra achar.
  'tests/busca-puxa-nome-de-grupo-adiado.test.js',
  'tests/detail-route-never-renders-participants.test.js',
  'tests/match-route-cold-depth.test.js',
  'tests/match-phase-index.test.js',
  'tests/phase-index-certificate-core.test.js',
  'tests/phase-certificate-client-write.test.js',
  'tests/phase-games-read-core.test.js',
  'tests/phase-games-read-client.test.js',
  'tests/phase-preview-route.test.js',
  'tests/auditar-indice-fases.test.js',
  'tests/auditar-reconciliacao-espelhos.test.js',
  'tests/planejar-reconciliacao-espelhos.test.js',
  'tests/planejar-fonte-unica-e05.test.js',
  'tests/migrar-uid-jogos-e05.test.js',
  'tests/traduzir-resultado-pareado-e05.test.js',
  'tests/e29-ordem-confra.test.js',
  'tests/planejar-jogos-inline-e05.test.js',
  'tests/planejar-sandbox-e05.test.js',
  'tests/planejar-indice-canonico-e08.test.js',
  'tests/aplicar-indice-canonico-e08.test.js',
  'tests/e08-fase-loc-especial.test.js',
  'tests/e08-fase14-emulator.test.js',
  'tests/aplicar-pares-e05.test.js',
  'tests/check-e05-mirror-functions.test.js',
  'tests/retirar-writers-e20.test.js',
  'tests/rules-e20-old-web-compat.test.js',
  'tests/e05-jogos-embutidos-tradutor.test.js',
  'tests/e05-jogos-embutidos-split-parts.test.js',
  'tests/e05-aplicador-jogos-inline.test.js',
  'tests/e05-web-canonical-result-reader.test.js',
  'tests/e05-confirmacao-fisica-web.test.js',
  'tests/result-history-callable-errors.test.js',
  'tests/backfill-indice-fases.test.js',
  'tests/callback-tardio-nao-troca-detalhe-por-inscritos.test.js',
  'tests/remover-inscrito-declara-a-intencao.test.js',
  'tests/torneio-dividido-chega-inteiro-na-tela.test.js',
  'tests/expandir-demais-jogos-para-no-primeiro.test.js',
  'tests/ver-menos-acompanha-a-rolagem.test.js',
  'tests/ouvinte-de-jogos-segue-a-tela-aberta.test.js',
  'tests/podio-concorda-com-a-classificacao.test.js',
  'tests/quem-saiu-por-wo-mostra-onde-joga-agora.test.js',
  'tests/odometro-do-carregando-mostra-um-numero.test.js',
  'tests/classificacao-nao-balanca.test.js',
  'tests/classificacao-e-derivada-nao-vai-pro-banco.test.js',
  'tests/inscricao-em-torneio-dividido.test.js',
  'tests/elenco-hidratado-nas-portas-de-contato.test.js',
  'tests/lista-de-pesados-nao-vaza.test.js',
  'tests/porta-unica-de-escrita-fina.test.js',
  // ⛔ E o gate que essa suíte acima NÃO conseguia dar: ela lia o index.js como TEXTO e casava
  // com /db\.batch\(\)/ — casou e ficou VERDE por meses, enquanto `db` não existia em escopo
  // nenhum e `aplicarNoTorneio` morria em ReferenceError desde 97b10a48. Casar com a LETRA de
  // uma variável não prova que ela EXISTE. Aqui a prova é resolução de escopo por AST, e o
  // controle vermelho é o próprio commit do bug, trazido do git.
  'tests/variaveis-livres-gate.test.js',
  'tests/gravacao-so-na-subcolecao-toca-o-doc.test.js',
  'tests/congelada-viaja-ate-o-render.test.js',
  'tests/congelada-manda-no-avanco.test.js',
  'tests/classificacao-anterior-fica-compacta.test.js',
  'tests/fase-anterior-grupos-e-resultados.test.js',
  'tests/fase-historica-grupos-externos.test.js',
  'tests/cabecalho-e-busca-fixos-no-celular.test.js',
  'tests/pwa-ios-sem-faixa-escura-nem-blur.test.js',
  'tests/hidratacao-nao-congela-no-primeiro-quadro.test.js',
  'tests/resultados-espelhados-hidratam-telas.test.js',
  'tests/rodada-tem-numero-global-no-torneio.test.js',
  'tests/aborto-da-transacao-nao-vira-sucesso.test.js',
  'tests/confirmar-so-com-placar-escrito.test.js',
  'tests/busca-abre-o-mostrar-mais.test.js',
  'tests/queda-do-placar-nao-e-silenciosa.test.js',
  'tests/presenca-nao-cai-na-chave-nome.test.js',
  'tests/ouvinte-das-partes-divididas.test.js',
  'tests/grupo-e-documento.test.js',
  'tests/sw-cache-name-acompanha-a-versao.test.js',
  'tests/cache-quente-nao-esconde-parte-que-falta.test.js',
  'tests/teste-nao-recorta-por-tamanho-fixo.test.js',
  'tests/identidade-e-uid-nunca-email.test.js',
  'tests/atribuicao-categoria-uid-only.test.js',
  // ⛔ A máscara do celular do perfil mora no MARKUP (2.0.54, caso Vanessa) —
  // addEventListener se perde em re-render e deixava campo cru + Verificar apagado.
  'tests/mascara-do-celular-mora-no-markup.test.js',
  // ⛔ O SLOT SE DECIDE POR UID (2.0.56): render posicional preserva o buraco do uid
  // null (Jogador X não rouba o nome do parceiro) e _rewriteSlot troca por uid mesmo
  // com rótulo envelhecido (jogos não jogados SEMPRE recebem o substituto).
  'tests/slot-se-decide-por-uid.test.js',
  // ⛔ "É O MEU JOGO?" TEM UMA PORTA SÓ (04/set/2026, relato do dono: o toggle "Só meus
  // jogos" não mostrava nada). `_userTeamInMatch` lia o slot CRU enquanto o card já
  // desenhava a pessoa pelo leitor que RECUPERA o uid — o mesmo jogo era "meu" pra desenhar
  // e "não meu" pra filtrar. E a cura não conhecia o ELENCO, então só funcionava onde algum
  // outro jogo já tivesse o par nome+uid gravado.
  'tests/meu-jogo-uid-do-slot-se-recupera.test.js',
  // ⛔ APAGADO É APAGADO (04/set/2026): um torneio que o dono tinha apagado VOLTOU sozinho —
  // `set(merge:true)` num doc inexistente CRIA, e o tick do prazo de inscrição gravava o `t`
  // que estava na memória da aba. A trava é o `allow create` FECHADO ao cliente (`if false`),
  // sem guardar defunto nenhum; a exclusão só deixa uma LINHA DE LOG, que ninguém consulta.
  'tests/rules-torneio-apagado-nao-volta.test.js',
  // ⭐ Jogador X é escolha de PRIMEIRA CLASSE no ato do W.O. (2.0.61, caso Fábio/E2).
  'tests/jogador-x-e-escolha-de-primeira-classe.test.js',
  // ⛔ OS CRITÉRIOS DE DESEMPATE E A ORDEM DO ORGANIZADOR MANDAM — SEMPRE, EM TODO CAMINHO.
  // O ranking de derrotados que decide a REPESCAGEM era a QUARTA cópia da lista de critérios
  // e a classificação dos não-classificados a QUINTA. Na quarta: um critério FANTASMA
  // (lastScoreDiff) decidia antes da lista, `pontos_avancados` nem existia no switch, e
  // `buchholz`/`sonneborn_berger` eram case VAZIOS — de 8 critérios configurados, 4 não
  // faziam nada. Reordenar ou excluir na tela não mudava nada. O teste prova o contrário:
  // trocar a ordem TEM de trocar o resultado, e nenhuma régua paralela pode existir.
  'tests/criterios-do-organizador-mandam.test.js',
  // ⛔ CLASSIFICAÇÃO JÁ PUBLICADA NÃO MUDA, nem quando a régua melhora. A chave grava as
  // duplas dentro do jogo, então é imutável — mas a classificação do grupo NÃO era gravada
  // e era recalculada a cada render. Melhorar o desempate (como na 2.0.18) reordenava a
  // tela e ela passava a discordar da dupla que a pessoa já tinha visto. O avanço passa a
  // congelar a ordem no grupo; a tela lê o retrato. Congela a ORDEM, não as estatísticas.
  'tests/classificacao-publicada-nao-muda.test.js',
  // Buscar quem levou W.O. tem de achar o GRUPO dele. Quem leva W.O. sai dos jogos (o
  // substituto ocupa o slot), então o nome some do data-players dos cards e o filtro
  // escondia o box inteiro — sobrava só o chip solto na caixa "W.O.", que não diz de qual
  // grupo era nem quem entrou. A pílula "🔁 Fulana W.O. → Beltrana" e a linha da
  // classificação passam a se declarar; a linha cobre o torneio já encerrado, em que a
  // pílula não é renderizada.
  'tests/busca-acha-o-grupo-de-quem-tomou-wo.test.js',
  'tests/classificacao-do-grupo-sobrevive-a-busca.test.js',
  'tests/avanco-de-fase-nao-enfileira.test.js',
  'tests/identidade-por-uid-no-avanco-e-no-wo.test.js',
  'tests/ver-menos-de-novidades-acompanha-a-rolagem.test.js',
  'tests/selos-das-lojas-do-mesmo-tamanho.test.js',
  'tests/trava-de-cache-buster-nao-fica-vazia.test.js',
  'tests/regressiva-e-da-rodada-nao-da-fase.test.js',
  // A rodada eliminatória anuncia a janela configurada, sem inventar datas pelo ritmo dos placares.
  'tests/prazo-da-rodada-eliminatoria.test.js',
  'tests/prazo-do-card-sem-round-usa-o-id.test.js',
  'tests/troca-de-versao-nao-apaga-a-tela.test.js',
  'tests/atualizacao-so-com-versao-comprovada.test.js',
  'tests/presenca-so-quando-o-jogo-e-iminente.test.js',
  // A chamada no card é individual: uma dupla parcial precisa mostrar quem chegou.
  'tests/bolinha-presenca-individual.test.js',
  'tests/inscritos-abas-categoria.test.js',
  'tests/sugestao-casual-nao-aponta-para-quem-ja-joga.test.js',
  // o cronômetro da Liga mira o fim da rodada
  'tests/liga-countdown-round-end.test.js',
  // o relógio do meio (RODADA e TORNEIO COMPLETO) vira REGRESSIVA quando há fim programado
  'tests/progresso-regressiva-fim-programado.test.js',
  'tests/neon-progress-before-first-game.test.js',
  'tests/neon-progress-two-days.test.js',
  'tests/e05-third-place-only-elimination.test.js',
  'tests/evento-concentrado-regressiva.test.js',
  'tests/barras-de-progresso-mostram-o-percentual.test.js',
  'tests/relogio-cor-do-ritmo-e-centrado.test.js',
  'tests/foto-do-card-aparece-nos-dois-temas.test.js',
  'tests/consenso-na-dashboard.test.js',
  'tests/aprovar-no-feed-a-tela-muda.test.js',
  'tests/realce-do-toque-chega-a-pintar.test.js',
  'tests/nome-nasce-cabendo-nao-cortado.test.js',
  'tests/resumo-do-torneio.test.js',
  'tests/duracao-por-set.test.js',
  'tests/previsao-conta-fase-nao-sorteada.test.js',
  'tests/cartao-le-resumo-ou-documento.test.js',
  'tests/nome-para-uid-e-indice-nao-varredura.test.js',
  'tests/travada-ao-rolar-se-reporta.test.js',
  'tests/instrumento-enxerga-callback-assincrono.test.js',
  'tests/novidades-so-monta-o-que-aparece.test.js',
  'tests/perfilador-tem-dois-niveis.test.js',
  'tests/janela-so-nasce-quando-chamada.test.js',
  'tests/historico-so-monta-quando-aberto.test.js',
  'tests/chave-monta-os-demais-grupos-ao-abrir.test.js',
  'tests/traducao-do-torneio-nao-perde-nada.test.js',
  'tests/cartao-do-resumo-e-igual-ao-completo.test.js',
  'tests/busca-acha-e-mostra.test.js',
  'tests/resumo-avisa-quem-pede-pesado.test.js',
  // ⭐ "Meus torneios" lê o ÍNDICE (2.0.95): 518 KB → 25 KB no organizador da Confra.
  // O risco tem nome — torneio sem resumo SOME da lista — então a rede (cai no caminho
  // antigo) e a sentinela são obrigatórias, e é isso que o teste trava.
  'tests/meus-torneios-le-o-indice.test.js',
  'tests/meus-torneios-resumo-dividido.test.js',
  // ⭐ FASE 2a — o leitor sabe montar o torneio das SUBCOLEÇÕES. Ainda não muda nada:
  // enquanto o documento carregar os jogos, é dele que saem. É o que permite tirar os
  // jogos do documento torneio a torneio, sem release — e é isso que remove o TETO de 1 MB.
  'tests/abrir-torneio-monta-das-subcolecoes.test.js',
  'tests/montagem-de-partes-destrava.test.js',
  'tests/uid-sem-conta-mostra-nome-gravado.test.js',
  'tests/limpeza-nao-apaga-a-lapide.test.js',
  'tests/wo-chega-nas-subcolecoes.test.js',
  // ⛔ O BOTÃO QUE NASCE DEPOIS DO RENDER (2.0.96). A montagem preguiçosa de "Meus
  // Resultados" (2.0.86) deixava o botão de aprovar sem ouvinte: aparecia e o clique
  // não fazia NADA — sem erro, sem aviso, sem Sentry. Travou o jogo 63 do Confra.
  'tests/botao-inserido-depois-continua-clicavel.test.js',
  // ⛔ E A REGRA GERAL: ninguém liga CLIQUE elemento a elemento. Vale pro app inteiro —
  // montagem preguiçosa e redesenho matam esse padrão, e ele falha em SILÊNCIO.
  'tests/clique-nao-se-liga-por-elemento.test.js',
  // ⛔ ABRIR O TORNEIO BUSCA O FRESCO. "Não é resumo" nunca quis dizer "está atualizado":
  // o cache entrega documento COMPLETO de até 24h, e ele passava no teste de "já carregado".
  // Sintoma: aprovou o placar, abriu de novo e estava pendente; reiniciar corrigia.
  'tests/abrir-torneio-nao-usa-o-cache.test.js',
  'tests/proposta-nao-apaga-resultado.test.js',
  'tests/historico-remonta-pelo-tempo.test.js',
  'tests/ordem-dos-grupos-por-quem-olha.test.js',
  'tests/filtro-nao-esconde-quem-nao-tem-o-dado.test.js',
  'tests/detalhe-nao-morre-por-funcao-ausente.test.js',
  'tests/numero-de-inscricao-sobrevive-a-dupla.test.js',
  'tests/gravou-repinta-a-tela.test.js',
  'tests/set-parcial-confirmado-aparece-imediatamente.test.js',
  'tests/previsao-conta-times-e-o-terceiro-lugar.test.js',
  'tests/previsao-neon-grade-por-categoria.test.js',
  'tests/neon-quatro-rodadas-planejadas.test.js',
  // ⭐ FASE 2b — o jogo espelhado diz QUEM JOGA (insumo de autorização da CF).
  'tests/jogo-espelhado-diz-quem-joga.test.js',
  'tests/historico-e-log-nao-se-apaga.test.js',
  'tests/poda-do-historico-nao-perde-linha.test.js',
  // ⭐ E o FECHO DE RODADA vai pra CF em todo formato — pré-requisito da trava das rules
  // (09/set/2026): enquanto o cliente gera a rodada seguinte, fechar a rule quebra o ciclo.
  'tests/fecho-de-rodada-vai-pra-cf.test.js',
  // ⭐ A dashboard é o CÍRCULO da pessoa; o Explorar abre a plataforma.
  'tests/dashboard-mostra-o-meu-circulo.test.js',
  'tests/dashboard-participants-by-day.test.js',
  // ⛔ A modalidade gravada é o valor CANÔNICO — o emoji é rótulo. O botão padronizava
  // a string errada e a base tinha 6 grafias pra 4 modalidades.
  'tests/modalidade-e-valor-canonico.test.js',
  // nome não é cortado na tela
  'tests/nome-nunca-e-cortado.test.js',
  // repescagem: melhor derrotado pelos critérios do organizador
  'tests/repechage-best-loser.test.js',
  // fase anterior conserva o lançamento autorizado e o consenso entre os times
  'tests/fase-anterior-permite-correcao-com-consenso.test.js',
  'tests/editar-placar-parcial.test.js',
  // MOTOR DE CHAVES determinístico (js/views/chaves.js): a chave é função pura de
  // (N, formato). Trava os invariantes que quebraram AO VIVO no torneio de casais
  // (1.5.2→1.5.5): auto-confronto Time X vs X, tardio derrubando confronto já
  // sorteado, tardio sem jogo, perdedor sem pouso na inferior. Se estas duas
  // ficarem vermelhas, alguém reintroduziu patch incremental na chave.
  'tests/chaves-aceite.test.js',
  'tests/chaves-stress.test.js',
  // JOGA a chave inteira até o campeão com o _advanceWinner REAL (não simulação).
  // Foi este que pegou os 3 bugs do adapter que os testes de estrutura não viam:
  // double-book do perdedor em fonte de repescagem (auto-confronto), cadeia
  // travada por jogo com os dois lados mortos, e placar recolado em confronto
  // diferente ao cruzar potência de 2.
  'tests/chaves-adapter.test.js',
  'tests/growth-frozen-prefix.test.js',
  // O AVISO da chave cheia ("2 novas equipes para novo confronto") derivado do MESMO estado
  // que faz o motor recusar com 'falta-par'. Existe pra tela nunca prometer o que o motor
  // não fará — e pra o organizador parar de depender de um toast que some.
  'tests/late-growth-gap-banner.test.js',
  // Dupla tardia virando "#10" na chave (bug ao vivo 26/jul): rótulo pela fonte única de
  // nome (uid→perfil) e identidade pelos DOIS uids da dupla — nos dois carimbos do adapter
  // (sorteio e crescimento) — mais a cura do doc já gravado.
  'tests/late-entry-slot-label-uid.test.js',
  // Desfazer dupla: ENTRADA ÚNICA que roteia (roster → splitPair, espera → splitLatePair,
  // lugar nenhum → AVISA). O `return` mudo do roster era o "desfazer não funciona mais" —
  // clique sem toast e sem NENHUMA invocação da CF nos logs.
  'tests/split-dupla-routing.test.js',
  // BYE nunca vira card de jogo — a rodada mostra só confrontos VERDADEIROS e quem passou
  // leva a tag na rodada seguinte. A regra era canônica mas vivia presa no renderer de FASE;
  // a Dupla Eliminatória retorna antes dele e desenhava o "PARTIDA vs BYE (Avança Direto)".
  'tests/bye-never-a-card.test.js',
  'tests/folga-nao-rebatiza-fase-da-dashboard.test.js',
  'tests/folga-nao-entra-no-historico-do-jogador.test.js',
  // "JOGO N" tem UM contador só. Regressão vista ao vivo: número da chave superior
  // repetido na inferior, porque um 2º contador dentro de renderDoubleElimBracket
  // sobrescrevia a fonte única sem pular BYE e sem deduplicar por id.
  'tests/game-number-single-counter.test.js',
  // A única inversão que existe: FINAL é o último jogo do torneio, 3º/4º um número
  // abaixo (mesmo a final aparecendo ACIMA do 3º na tela). Pegou 2 furos: a Dupla
  // Eliminatória não numerava o 3º lugar, e t.thirdPlaceMatch (que mora fora de
  // t.matches) não era visitado por ninguém, em nenhum formato.
  'tests/game-number-final-last.test.js',
  // O TESTE DO FIASCO: torneio em andamento, com placar lançado, recebe dupla tardia.
  // Prova que o placar sobrevive no MESMO jogo, o tardio ganha jogo de verdade (com
  // pouso na inferior, na dupla), nenhum confronto existente muda, e a chave ainda
  // fecha com campeão. Substitui as ~1.250 linhas de cirurgia incremental.
  'tests/late-entry-recalc.test.js',
  'tests/bracket-logic.test.js',
  // Folga sem identidade não nasce. Medido contra o doc real: com os rótulos
  // apagados o motor gerava uma folga fantasma (p1 undefined, sem uid) que nada
  // conseguia remover depois. Com o guard, a rodada sai IDÊNTICA com e sem rótulo.
  'tests/folga-sem-identidade.test.js',
  // Trava a canonização: o cliente NÃO sorteia a Liga agendada (fim da corrida
  // cliente×CF). Se alguém religar o poller, esta suíte fica vermelha.
  'tests/liga-autodraw-server-only.test.js',
  // Cânone da LISTA DE ESPERA no AMBIENTE DO SERVIDOR (CF). Falha se alguém devolver
  // as funções pro store.js (não vendorado) — o tardio voltaria a ficar preso na espera.
  'tests/waitlist-core-server.test.js',
  'tests/roster-state-core.test.js',
  // PORTA DE ENTRADA da espera: fase SORTEADA → lista de espera, nunca o roster. Roda o doc
  // REAL do Confra (111 inscritos, 27 grupos, 83 jogos) pelo computeEnroll da CF e pelo
  // _toggleLigaActive real. Falha se alguém deixar Liga com temporada aberta voltar a
  // empurrar inscrito tardio pra participants — o inscrito fantasma de 02/ago/2026.
  'tests/inscricao-pos-sorteio-vai-pra-espera.test.js',
  // ORDEM do box "📋 Ficaram de fora desta rodada": Lista de espera LOGO ABAIXO dos
  // Desativados, no seu box âmbar, DENTRO do <details>. Roda a IIFE real do bracket.js.
  'tests/ficaram-de-fora-ordem.test.js',
  // W.O. DO ORGANIZADOR: destino do ausente (desativados × fim da fila) + o PRIMEIRO da
  // fila assume a vaga e entra no ELENCO (fica até o fim do torneio). Roda a IIFE real do
  // liga-substitution.js contra o grupo real do Confra. Falha se o substituto voltar a
  // entrar só no grupo (sumiria no sorteio da rodada seguinte).
  'tests/wo-destino-e-suplente.test.js',
  // O diálogo "Substituto" TEM que listar a lista de espera. Bug ao vivo (Confra, 02/ago):
  // dizia "ninguém ficou de fora" com 2 pessoas na fila — lia 1 dos 3 storages e casava
  // por NOME (que vem strippado). Falha se alguém voltar a ler a espera fora do _getWaitlist.
  'tests/wo-fila-aparece-no-substituto.test.js',
  // ESCOLHA 1×2 do destino do ausente + NOTIFICAÇÃO no fim do ciclo, disparadas pelo
  // caminho REAL (wo-claim → _ligaPickFill). Falha se alguém mover a decisão de volta pra
  // _ligaAbsentFlow (que nada chama) ou deixar o ciclo fechar em silêncio.
  'tests/wo-destino-ciclo-notifica.test.js',
  // Quem levou W.O. tem CAMINHO DE VOLTA (o toggle aparece pra quem está na fila) e a
  // busca da chave acha quem está em Desativados / Lista de espera / W.O.
  'tests/wo-volta-e-busca.test.js',
  // Toast de push em foreground: campos vêm de payload.data (contrato DATA-ONLY da CF).
  // Falha se alguém voltar a ler só payload.notification → toast 'scoreplace.app' vazio.
  'tests/fcm-foreground-toast.test.js',
  // Busca nas CHAVES: filtro DOM dos cards de jogo (acento-insensitive, membro de dupla,
  // coluna vazia some, limpar restaura). Verificado também no navegador real.
  'tests/bracket-search.test.js',
  'tests/dashboard-search-focus.test.js',
  'tests/barra-global-competidores.test.js',
  'tests/barra-global-browser.test.js',
  // Com teclado virtual aberto, busca deve usar o viewport VISÍVEL, não o layout inteiro.
  'tests/busca-rola-no-viewport-visivel.test.js',
  // Snapshot parcial não pode derrubar o detalhe ao encontrar um participante nulo.
  'tests/participante-nulo-nao-derruba-detalhe.test.js',
  // Globais das views existem DEPOIS do load. Pega definição presa dentro de template
  // literal (vira texto) — que o `node --check` NÃO pega, porque string é sintaxe válida.
  'tests/view-globals-smoke.test.js',
  // "Deixar inscritos ficarem de fora": rodada única é DEFAULT desligado, não cadeado —
  // escolha explícita do organizador vence nos dois sentidos.
  'tests/allow-self-deact-default.test.js',
  // Contexto da TRANSIÇÃO DE FASE sobrevive ao snapshot do Firestore (que substitui os
  // objetos). Sem isso, clicar no painel de pow2 dispara o sorteio da FASE 0.
  'tests/phase-res-info-survives-snapshot.test.js',
  // Destaque VERDE do próprio usuário na classificação: resolve por UID, nunca por nome —
  // senão pinta a linha de um homônimo/dupla alheia.
  'tests/classif-highlight-me.test.js',
  // Busca na CLASSIFICAÇÃO: UMA barra por render (no 1º bloco, sem id duplicado) e o
  // filtro cobrindo as linhas de TODOS os blocos.
  'tests/classif-search.test.js',
  'tests/phase-transition-matrix.test.js',
  'tests/phase-adversarial.test.js',
  'tests/phase-lifecycle.test.js',
  'tests/phase-lifecycle-formats.test.js',
  'tests/phase-chaining.test.js',
  'tests/phase-inactive-include.test.js',
  'tests/phase-promote-line.test.js',
  'tests/phase-tie-core.test.js',
  'tests/phase-tie-choice-refresh.test.js',
  'tests/format2-referee-roundtrip.test.js',
  'tests/automatic-phase-tie-after-score.test.js',
  'tests/final-classification-tie-flow.test.js',
  'tests/phase-advance-choice.test.js',
  'tests/phase-pending-irrelevant.test.js',
  'tests/phase-tie-to-bracket.test.js',
  // A promoção entre linhas compara o desempenho COMBINADO da dupla e obedece a
  // ordem de desempate do organizador; não pode escolher o melhor indivíduo isolado.
  'tests/promocao-da-melhor-dupla.test.js',
  // Cabeças de chave Ouro/Prata usam a campanha COMBINADA da dupla (inclusive saldo
  // de games) e o espelho real da árvore afasta 1ª e 2ª até a final.
  'tests/cabecas-de-chave-por-dupla.test.js',
  'tests/advanced-points-dedup.test.js',
  'tests/pa-uid-identity.test.js',
  'tests/uid-name-display.test.js',
  'tests/standings-uid-identity.test.js',
  'tests/native-canonical-roster-echo.test.js',
  'tests/h2h-uid-identity.test.js',
  'tests/h2h-matrix-uid.test.js',
  'tests/standings-tiebreakers.test.js',
  'tests/team-competition.test.js',
  'tests/team-tie-draw-order.test.js',
  'tests/seed-pairing.test.js',
  'tests/grandfinal-lines.test.js',
  'tests/category-transition.test.js',
  'tests/double-elim.test.js',
  'tests/draw-category-guard.test.js',
  'tests/repechage.test.js',
  'tests/live-scoring-resolve.test.js',
  'tests/live-scoring-window.test.js',
  'tests/sport-rules-canonical.test.js',
  'tests/advantage-sport-derived.test.js',
  'tests/sport-scoring-rules.test.js',
  'tests/result-approval-gate.test.js',
  'tests/draw-schedule.test.js',
  'tests/wa-group-link.test.js',
  'tests/wa-group-copy-open-app.test.js',
  'tests/dashboard-proximo-jogo-agendado.test.js',
  // O grupo de WhatsApp é DO GRUPO. Reproduz o incidente do Confra (03/ago/2026):
  // identidade lida por NOME (que o strip do save apaga) → chave de irmãos vazia →
  // o link de UM grupo espelhado nos 81 jogos dos 27 grupos.
  'tests/wa-group-por-grupo.test.js',
  // um "Reverter" para CADA W.O. do grupo (o botão era um só e desfazia sempre o do
  // estado), a lista sem a pílula duplicada, e o chip do grupo de WhatsApp na mão do
  // ORGANIZADOR — que quase nunca joga o grupo que precisa montar.
  'tests/um-reverter-por-wo-e-whats-do-organizador.test.js',
  // o HISTÓRICO de W.O. é gravado (t.woLog), não deduzido do estado. Trava o contrato que
  // custou 4 consertos em 4 dias: aplicar grava, reverter marca (não apaga), a tela lê, e
  // mexer no estado — marcador, rastro, slot do grupo, ir pra espera — não muda o passado.
  'tests/wo-log-o-historico-e-gravado.test.js',
  // Os DOIS chips do rodapé do card ("Combinar jogo" + grupo de whats) são irmãos
  // com GATE COMUM: quebrar o gate derruba os dois DE UMA VEZ e EM SILÊNCIO (todo
  // call site é guardado por `typeof === 'function'`). Nasceu de um relato de
  // regressão na 1.7.76 que a medição não confirmou — o que faltava era o teste.
  'tests/chips-do-card-do-jogo.test.js',
  // "Propor datas" (2.0.75, ex-"Combinar jogos"): a grade que o sistema CALCULA e GRAVA
  // em torneio de 1 a 3 dias, a origem da data (estimate/organizer/consensus) e a
  // ⛔ invariante que segura tudo — recálculo do sistema NUNCA pisa em data que gente
  // marcou. Cobre também o buraco do Rei/Rainha, que aparecia SEM data nas Novidades.
  'tests/grade-estimada-e-propor-datas.test.js',
  'tests/schedule-organizer.test.js',
  'tests/initial-draw-result.test.js',
  'tests/tournament-roster-history.test.js',
  'tests/initial-draw-pdf-browser.test.js',
  'tests/draw-result-after-publish.test.js',
  'tests/monarch-court-series.test.js',
  'tests/camis-monarch-interleave.test.js',
  'tests/camis-interleaved-plan.test.js',
  'tests/universal-phase-grid-browser.test.js',
  'tests/category-allocation-grid-browser.test.js',
  'tests/universal-phase-grid.test.js',
  'tests/phase-grid-plan.test.js',
  'tests/scheduled-elimination-preview.test.js',
  'tests/monarch-predraw-grid.test.js',
  'tests/phase-call-order.test.js',
  'tests/category-display-format.test.js',
  'tests/camis-category-advance.test.js',
  'tests/phase-bracket-prepared.test.js',
  'tests/formed-crossovers-config.test.js',
  'tests/formed-opening-elimination-at-draw.test.js',
  'tests/structured-opening-auto.test.js',
  'tests/dashboard-nome-sem-vinculo.test.js',
  'tests/rr-format-reuse.test.js',
  'tests/official-groups-editor-browser.test.js',
  'tests/crossovers-editor-browser.test.js',
  'tests/official-groups-core.test.js',
  'tests/official-groups-rules.test.js',
  'tests/official-group-slot-emulator.test.js',
  'tests/organizer-distribution-emulator.test.js',
  'tests/organizer-distribution-grid.test.js',
  'tests/formed-opening-detail-browser.test.js',
  'tests/camis-large-monarch-visibility.test.js',
  'tests/propor-datas-organizador-ve-todos-os-grupos.test.js',
  'tests/data-proposta-organizador-celular.test.js',
  // 2.1.98 — o gate dos DOIS chips deixou de ser "é a rodada atual?" e passou a ser "as
  // duas duplas existem?". Medido em produção: com o gate de rodada, 0 dos 99 jogos da
  // Fase 2 da Confra passavam, e nenhum participante via botão nenhum. Este teste roda o
  // `_getUnifiedRounds` DE VERDADE com o shape gold/silver/bronze — se alguém reintroduzir
  // o gate de rodada, ele cai na hora.
  'tests/botoes-do-card-liberam-com-a-dupla-definida.test.js',
  // 2.1.98 — o relógio da regressiva trocava o innerHTML do box inteiro a cada tick e
  // roubava o toque: o nó sumia entre o touchstart e o touchend, o clique caía no card e
  // o torneio abria sozinho. Exercita o mecanismo (document falso + ouvintes reais),
  // porque um teste de regex passaria com o bug de pé.
  'tests/o-ticker-nao-redesenha-debaixo-do-dedo.test.js',
  // 2.1.98 — o "✓ Confirmar" aparecia com o placar em 0-0 no card da dashboard, ao lado do
  // "📡 Ao Vivo". A regra (`_syncConfirmBtn`) já era canônica e já rodava ali; faltavam as
  // duas amarras que ela procura no DOM. Metade comportamento, metade fiação — de propósito.
  'tests/ao-vivo-e-confirmar-sao-excludentes-na-dashboard.test.js',
  // 2.1.98 — divisão das rodadas: dia igual é o PADRÃO, o slider é ajuste fino. A asserção
  // que importa é a ⑤: arranjo que não descreve mais a fase (mudou data, mudou nº de
  // rodadas) volta sozinho pra divisão igual — nunca vira rodada que começa depois de
  // terminar. O que se guarda é a intenção; a validação é toda na leitura.
  'tests/divisao-das-rodadas-e-ajuste-fino.test.js',
  // Fechadas não oferece uma escolha impossível de entradas tardias; e os prazos
  // por rodada são opt-in, inclusive no retorno da rota de edição.
  'tests/phase-controls-opt-in.test.js',
  'tests/round-bounds-domain-build.test.js',
  'tests/participant-identity-domain.test.js',
  'tests/participant-name-lookup-cache.test.js',
  'tests/explore-participant-identity.test.js',
  'tests/account-merge-uid-identity.test.js',
  'tests/waitlist-domain.test.js',
  'tests/divisao-rodadas-por-fase.test.js',
  // 2.1.99 — o runner passou a rodar em PARALELO. Três suítes corrompem arquivo do repo
  // de propósito (store.js, index.html) e precisam rodar SOZINHAS; quem ler esses arquivos
  // ao mesmo tempo falha ao acaso, e gate intermitente é pior que gate lento. Este teste
  // VARRE as suítes atrás de escrita em caminho do repo e cai se achar alguma fora da
  // lista de exclusivas — a rede E a busca.
  'tests/o-runner-paralelo-nao-mistura.test.js',
  // 2.1.99 — o "✏️ Editar" do card morria calado: `openEditTournamentModal` nasce DENTRO
  // de `setupCreateTournamentModal`, e a 2.0.84 tirou o modal do arranque. Antes de alguém
  // abrir "criar torneio", a função não existia e o `typeof` engolia o clique. Guarda as
  // duas metades: montar pela porta única, e FALAR se ainda faltar.
  'tests/editar-do-card-monta-o-modal-antes.test.js',
  'tests/editar-rota-direta-inicializa-modal.test.js',
  // 2.1.99 — o 💬 de contato passou a aparecer em TODO card de jogo (organizador vê todos,
  // participante só onde joga). Guarda duas coisas: a decisão continua numa PORTA SÓ
  // (`_contactPersonIconHtml`), e o chip fica FORA da `.sp-mc-box` — dentro dela mudaria a
  // fonte de todos os nomes, e a geometria do card é cânone.
  'tests/balaozinho-do-whats-em-todo-card-de-jogo.test.js',
  'tests/baloes-agenda-concentrada.test.js',
  // 2.1.99 — a busca da chave voltava VAZIA (e vazio esconde tudo, então a tela ficava
  // preta) quando o nome visível do card vinha da hidratação e o `data-players`, escrito no
  // render, ainda tinha o rótulo provisório. O filtro passou a casar também com o texto do
  // card. Roda a função REAL contra um DOM de mentira e CONTA quem ficou visível.
  'tests/busca-da-chave-acha-o-que-esta-na-tela.test.js',
  // 2.1.101 — o número do placar tinha TRÊS tamanhos no caminho de sets (número lê a
  // escada, "0" pendente cravado em 1rem, campo cravado em 0,9rem), enquanto o caminho de
  // 1 set já usava 1,45rem. Avançar de fase (1 set → melhor de 3) encolhia o placar quase
  // pela metade. Guarda a régua ÚNICA e que cada degrau ainda cabe 2 dígitos na coluna.
  'tests/o-numero-do-placar-tem-uma-regua-so.test.js',
  'tests/grupos-em-ordem-cronologica.test.js',
  'tests/countdown-de-rodada-nao-volta-pra-tela.test.js',
  'tests/todos-os-torneios-da-plataforma.test.js',
  'tests/o-voce-nao-volta-pros-cards-de-jogo.test.js',
  'tests/pessoas-amigos-e-explorar.test.js',
  'tests/explorar-resultados-browser.test.js',
  'tests/lancar-placar-nao-rola-a-tela.test.js',
  'tests/ir-para-o-grupo-clicado.test.js',
  'tests/o-checkout-principal-anda-junto.test.js',
  'tests/trava-de-alinhamento-barra-deploy.test.js',
  'tests/conferidor-sobrevive-a-rede.test.js',
  'tests/conferidor-entrega-o-veredito.test.js',
  'tests/transporte-tem-deadline-real.test.js',
  'tests/email-secundario-server-only.test.js',
  'tests/convite-de-torneio-server-only.test.js',
  'tests/parte-incompleta-conta-como-faltando.test.js',
  /* R1.0 — integridade de publicação. Sem estes dois, o híbrido shell/JS volta calado:
   * o de navegação roda o sw.js REAL, o da dashboard roda o _buildMyResultsHtml REAL. */
  'tests/navegacao-nao-mistura-versoes.test.js',
  'tests/dashboard-nao-afirma-vazio.test.js',
  /* R1.1 — a ORIGEM: leitura incompleta apresentada como fato. Roda o AppStore real. */
  'tests/inscrito-continua-inscrito-com-parte-atrasada.test.js',
  /* R1.1.1 — depois do teto: erro visível e recuperável, nunca "Carregando" eterno. */
  'tests/falha-de-partes-tem-saida.test.js',
  /* R1.1.2 — o card do TOPO tinha a própria leitura e dizia "você não está inscrito". */
  'tests/card-do-topo-nao-diz-nao-inscrito-sem-saber.test.js',
  /* R1.3 — a assinatura de conjunto congelava o 1º quadro; e a vitrine morria no log. */
  'tests/dashboard-repinta-quando-a-parte-chega.test.js',
  /* L1.1 — convite de dupla e de co-organização saem do cliente; /mail segue aberto. */
  'tests/convites-dupla-e-coorg-server-only.test.js',
  'tests/convites-links-retomada.test.js',
  'tests/convite-equipe-resultado-browser.test.js',
  /* L1.1.1 — o convite só é anunciado depois de estar GRAVADO. */
  'tests/convite-so-anuncia-depois-de-gravar.test.js',
  'tests/convites-amigos-ficha.test.js',
  'tests/convite-telefone-campo-unico.test.js',
  'tests/convites-amigos-emulador.test.js',
  /* L15.P2 — era headless, passava, e NENHUM comando o alcançava (medido na L15.P0).
   * Registrado aqui pelo gate `check-test-catalog`. */
  'tests/perfil-mesclado-hidrata-na-chave.test.js',
  'tests/versao-nativa-e-a-da-web.test.js',
  'tests/amigo-nao-e-convite-pendente.test.js',
  'tests/secoes-dobraveis-com-memoria.test.js',
  'tests/nota-de-versao-e-cobrada-onde-tem-git.test.js',
  'tests/elim-seed.test.js',
  'tests/elim-reirainha-opening.test.js',
  'tests/elim-opening-configurable.test.js',
  'tests/chave-label-default.test.js',
  'tests/letzplay-verdict-color.test.js',
  'tests/letzplay-global-scan-suspenso.test.js',
  'tests/classificacao-nome-por-linha.test.js',
  'tests/tiebreak-nao-entra-no-placar.test.js',
  'tests/motor-velho-nao-e-leitura-completa.test.js',
  'tests/leitura-longa-conclui.test.js',
  'tests/regua-intercalada-unica.test.js',
  'tests/sinal-e-semantico.test.js',
  'tests/letzplay-level-bar.test.js',
  'tests/org-gender-label.test.js',
  'tests/letzplay-game-cards.test.js',
  'tests/match-history-uid-reader.test.js',
  'tests/field-vitals.test.js',
  'tests/scoreplace-2027-compressao.test.js',
  'tests/ajuda-teclado.test.js',
  'tests/presence-chart-disclosure.test.js',
  'tests/presence-modalidades-browser.test.js',
  'tests/quick-create-presets-browser.test.js',
  'tests/quick-create-template-account-cache.test.js',
  'tests/scoreplace-2027-rotas.test.js',
  'tests/inscritos-categoria-compacta.test.js',
  'tests/historico-filtros-progressivos.test.js',
  'tests/tournaments-analytics-uid-reader.test.js',
  'tests/match-replay-uid-reader.test.js',
  'functions/test-casual-match-history-core.js',
  'functions/test-identity-state-core.js',
  'tests/identity-state-server-only.test.js',
  'functions/test-own-library-core.js',
  'tests/own-library-server-only.test.js',
  'functions/test-letzplay-write-core.js',
  'tests/letzplay-open-profile.test.js',
  'tests/person-gender-not-misto.test.js',
  'tests/rr-gender-balance.test.js',
  'tests/auto-draw-balance-choice.test.js',
  // O "equilibrado" só equilibra se o app SOUBER o gênero: 105 inscritos, gênero
  // conhecido de 4 (o resto estava no PERFIL). Reproduz a falha do Confra e trava
  // a hidratação perfil→inscrito — inclusive com o cache vazio, que é o servidor.
  'tests/draw-gender-hydration.test.js',
  'tests/lz-label-equals-bar.test.js',
  'tests/ext-version-single-source.test.js',
  'tests/lz-list-date.test.js',
  'tests/lz-incremental-history.test.js',
  'tests/lz-id-survives-rounds.test.js',
  'tests/lz-batched-requests.test.js',
  'tests/dialog-fits-screen.test.js',
  'tests/lz-round-chaining.test.js',
  'tests/lz-nunca-regride.test.js',
  'tests/lz-agent-path.test.js',
  'tests/lz-api-index.test.js',
  'tests/lz-contagem-unica.test.js',
  // O caso REAL da Kelly: leitura COMPLETA (160 de 160 ids) que ficava violeta. Duas causas:
  // o veredito lia `li.tournaments` (campo que o normalize nunca devolve — a evidência mora
  // no footprint) e a completude exigia contagem de PÁGINAS mesmo com o índice provando
  // cobertura id por id. Falha se alguém voltar a ler competição fora do footprint.
  'tests/kelly-verde.test.js',
  // PLACAR AO VIVO EM RETRATO: uma paleta só (medida — 4,10:1 no gelo E no escuro), a
  // placa dimensionada A PARTIR do número (o número não muda de tamanho quando ela
  // encolhe) e a folga abaixo dela pra o conjunto subir. Falha se alguém reintroduzir
  // cor de número solta ou fizer o retrato limitar o número pela altura.
  'tests/live-score-retrato.test.js',
  'tests/meu-card-no-topo.test.js',
  // o espelho do roster (a rede contra perda de inscrito) não cobria a lista de espera,
  // não escrevia na 1ª gravação da sessão e nem era chamado pelo caminho de inscrição.
  'tests/espelho-do-roster-cobre-a-espera.test.js',
  // O CICLO INTEIRO da espera de ponta a ponta (inscrever → desativar → reativar → W.O.
  // → reverter → formar), pelo código real. Cada transição já tinha dono; ninguém rodava
  // a cadeia — e é ENTRE uma e a seguinte que some gente.
  'tests/ciclo-espera-desativado-wo.test.js',
  // quem reativou e foi pra fila não pode seguir na lista "⚠️ W.O." (caso Carol Moresco,
  // 24/ago/2026): com a vaga preenchida o marcador de folga 'wo' sai no mesmo ato; com a
  // vaga aberta ele fica (é dele que saem os 0 pts e a punição). A história do grupo
  // (g.woAbsent/g.subName) não se toca em cenário nenhum.
  'tests/wo-na-fila-nao-esta-na-lista-de-wo.test.js',
  // o card do topo NUNCA pode contradizer o torneio: quem está na lista de espera,
  // desativado ou com W.O. lia "você não está inscrito" (dado REAL do Confra).
  'tests/meu-card-nunca-contradiz.test.js',
  // a espera formava ZERO grupo com 3 homens + 3 mulheres e a proporção 25/75 travada,
  // porque a fila se partia pela categoria da INSCRIÇÃO e não pela da rodada.
  'tests/espera-forma-grupo-por-ordem.test.js',
  // Depois de COLOCADA no sorteio, sair não é remover — é desativar. A Juliana Reis saiu de
  // `participants` e continuou no R1 Grupo M com 3 jogos pontuados: 136 vagas pra 135
  // inscritos, contagem ímpar, e a fase 2 (dupla dentro do grupo) sem como fechar o grupo.
  // Trava também a PARIDADE cliente × CF por matriz: se as duas pontas divergirem, o cliente
  // remove, o onSnapshot traz de volta e a pessoa pisca saindo e voltando na tela.
  'tests/nao-se-desinscreve-do-sorteio.test.js',
  // a busca da Análise existia no código e nunca chegava à tela (função órfã).
  'tests/analise-barra-de-busca.test.js',
  'tests/analise-marca-dupla-3.test.js',
  'tests/analise-ficha-vaga-manual.test.js',
  'tests/analise-categorias-configuradas.test.js',
  'tests/duplas-rehydrate-drag-ghost.test.js',
  'tests/jogo-so-com-placar.test.js',
  'tests/apagar-torneio-nao-deixa-orfao.test.js',
  'tests/torneio-abandonado.test.js',
  // Tag "Misto" no card do torneio: obrigatório sempre; senão, só com 1:1 EXATA de
  // gênero entre os inscritos. Trava o caso real do "Confra BT Alta da Clínica 2026"
  // (8 inscritas, zero homens, e o card dizia "Misto").
  'tests/misto-tag-so-com-1-1.test.js',
  'tests/convite-data-multifase.test.js',
  'tests/data-sem-ambiguidade.test.js',
  'tests/rules-letzplayscans-whitelist.test.js',
  'tests/lz-parcial-nao-e-oficial.test.js',
  'tests/letzplay-pace.test.js',
  'tests/letzplay-model.test.js',
  'tests/letzplay-eta.test.js',
  'tests/letzplay-scan-order.test.js',
  // Núcleo puro do autopreenchimento pelo scan do letzplay (categoria apurada
  // corrigindo a declarada). Ainda SEM chamador: a ligação é do bloco 2 da reforma.
  'tests/marca-da-categoria-nao-sobrevive.test.js',
  'tests/portas-aposentadas-nao-voltam.test.js',
  'tests/genero-do-organizador-vale-no-torneio.test.js',
  // O ORGANIZADOR passa a ver o par de conta duplicada do elenco dele. A detecção já
  // existia e só falava com o atleta; quem enxerga as duas inscrições lado a lado não
  // era avisado — foi por isso que a mesclagem falhou em todos os incidentes.
  'tests/duplicata-no-elenco-do-organizador.test.js',
  // A análise de UM torneio não pode pintar na tela de OUTRO: estado global fazia os
  // nomes e as pistas mascaradas do torneio A aparecerem dentro do torneio B.
  'tests/duplicata-nao-vaza-entre-torneios.test.js',
  // Ninguém varre a si mesmo: o scan do letzplay é atestado de TERCEIRO, e varrer-se seria
  // auto-atestar categoria. O filtro fica na fronteira de lote, antes de qualquer efeito.
  'tests/letzplay-ninguem-varre-a-si-mesmo.test.js',
  // Leitura de perfil GRANDE do letzplay, ponta a ponta com o content.js REAL da extensão
  // num Chromium contra um letzplay sintético. Trava o que quebrava no perfil da Camila
  // (472 jogos): rodada time-boxed em 240s pra um trabalho de ~9 min, etapa dos jogos
  // nunca alcançada, parciais regravando o histórico inteiro (24.656 escritas) e doc
  // estourando 1MiB. Roda 5 cenários, inclusive "letzplay pediu pausa no meio".
  'tests/letzplay-big-profile.test.js',
  'tests/phase0-elim.test.js',
  // Item 10: TODO slot do sorteio carrega uid EXPLÍCITO (team*Uids/p*Uid) — R1 inclusive.
  // Antes a R1 saía só com team1Obj (undefined uid). Roda o motor REAL (draw-core → storePhase).
  'tests/slot-uid-on-draw.test.js',
  'tests/phase0-monarch.test.js',
  'tests/phase0-monarch-duplas.test.js',
  'tests/phase-complete-tagged.test.js',
  'tests/games-plan-multiphase.test.js',
  'tests/liga-phase0-rounds-cap.test.js',
  'tests/phase0-groups-canonical.test.js',
  'tests/phase-identity.test.js',
  'tests/no-format-regression.test.js',
  'tests/area-scaling-canon.test.js',
  'tests/duplas-teams-enrollmode.test.js',
  'tests/analise-duplas-arrastaveis.test.js',
  'tests/rei-rainha-48-individuais-analise.test.js',
  'functions/test-monarch-pair-policy.js',
  'tests/analise-cabecalho-soma-categorias.test.js',
  'tests/chaves-abas-categoria.test.js',
  'tests/chaves-abas-estaveis.test.js',
  'tests/bracket-agenda-order.test.js',
  'tests/superficies-abas-resize-observer.test.js',
  'tests/bracket-geral-agenda.test.js',
  'tests/fase-historica-abas-nao-ocultam-jogos.test.js',
  'tests/bracket-operations-strip.test.js',
  'tests/bracket-detail-tab-order.test.js',
  'tests/monarch-category-heading-order.test.js',
  'tests/bracket-operations-simulate.test.js',
  'tests/bracket-avatar-presence.test.js',
  'tests/bracket-avatar-no-jump.test.js',
  'tests/bracket-sem-painel-presenca.test.js',
  'tests/tv-live-snapshot.test.js',
  'tests/reconcile-external-official-schedule.test.js',
  'tests/external-schedule-queue.test.js',
  'tests/classificacao-final-categorias.test.js',
  'tests/tv-live-monitor-picker.test.js',
  'tests/tv-sponsor-rotation.test.js',
  'tests/tv-layout.test.js',
  'tests/tv-layout-editor.test.js',
  'tests/tv-content-density.test.js',
  'tests/tv-content-density-rules.test.js',
  'tests/tv-editor-controls-style.test.js',
  'tests/tv-camis-series-fit.test.js',
  'tests/tv-live-box-layout.test.js',
  'tests/tv-open-page.test.js',
  'tests/court-occupancy.test.js',
  'tests/borda-verde-apos-ok.test.js',
  'tests/controle-relogio-quadra.test.js',
  'tests/neon-agenda-categoria-contract.test.js',
  'tests/prepared-phase-third-place.test.js',
  'tests/dashboard-atalho-aba-e-agenda.test.js',
  'tests/confra-jogo-pendente-na-dashboard.test.js',
  'tests/rodada-antecipada-regressiva.test.js',
  'tests/apply-result.test.js',
  'tests/apply-round-close.test.js',
  'tests/apply-wo.test.js',
  // W.O. declarado pela organização roda o motor vendored na CF; a tela só envia intenção.
  'tests/wo-server-core.test.js',
  'tests/wo-organizer-actions.test.js',
  'tests/wo-claim-server-core.test.js', // consenso de W.O. é puro e roda antes da gravação da CF
  'tests/wo-claim-fase-canonica.test.js', // o W.O. de jogo consulta a fase do confronto, não o rótulo do torneio
  'tests/wo-team-choice.test.js', // W.O. de dupla mista valida IDs e fecha o jogo sem suplente
  'tests/wo-team-modal.test.js', // diálogo de W.O. mostra as duas atletas e um botão por dupla
  'tests/wo-sandbox-route.test.js', // roteamento e autorização de W.O. preservam produção e sandbox
  'tests/wo-declare-cf-only.test.js',
  'tests/wo-individual.test.js',
  'tests/wo-availability-canonical.test.js',
  'tests/wo-outcome-wiring.test.js',
  'tests/wo-auto-do-proprio-jogador.test.js',
  'tests/wo-outcome-negotiation.test.js',
  'tests/late-enrollment-switch-canonical.test.js',
  // Visibilidade usa a mesma régua explícita: Privado ← switch → Público.
  'tests/visibilidade-explicita-no-form.test.js',
  // Acesso do local segue a mesma régua: Restrito ← switch → Aberto ao público.
  'tests/acesso-local-explicito-no-form.test.js',
  'tests/late-enroll-inherit.test.js',
  'tests/late-enroll-window-r2-result.test.js',
  'tests/dash-enroll-late-window.test.js',
  // 📣 Novidades no seu torneio: a MESMA grade de "Seus últimos resultados", sandbox fora
  // dos feeds (o clone duplicava tudo e roubava vaga na lista que corta em 3) e lançamento
  // PENDENTE entrando com o carimbo do proposedAt — sem ele o topo mostrava "há 18h" com o
  // torneio andando hoje. O feed é somente leitura (o organizador via "Editar" fora da chave).
  'tests/novidades-grade-ordem-e-sem-repeticao.test.js',
  'tests/espera-legivel-sobre-foto.test.js',
  'tests/notificacao-lida-por-permanencia.test.js',
  'tests/notificacao-lida-nao-desce-para-antigas.test.js',
  'tests/celular-registrado-pelo-organizador.test.js',
  'tests/previsao-tempo-agora-hoje-proximos.test.js',
  'tests/x-da-busca-alvo-de-toque.test.js',
  'tests/azul-e-slots-fixos.test.js',
  // 🏅 Seus últimos resultados: FECHADA NÃO É VAZIA. O corpo inteiro sumia (`display:none`)
  // e a seção fechada não mostrava nada — "discreto demais". Agora o card mais recente fica
  // à vista e os anteriores somem por CSS, igual às Novidades; havendo pendência, quem
  // aparece é ela (é a que pede ação).
  'tests/ultimos-resultados-mostra-o-ultimo.test.js',
  // 📐 As duas seções FECHADAS preenchem a LINHA: a grade abre 2, 3 ou 4 colunas em tela
  // larga e a prévia mostrava 1 card só, deixando o buraco do print do dono. A prévia agora
  // vai até o nº de colunas MEDIDO (nada de breakpoint chutado) e o convite conta o que
  // REALMENTE sobrou — botão que promete contagem errada é pior que o buraco.
  'tests/previa-fechada-preenche-a-linha.test.js',
  'tests/round-display-no-r0.test.js',
  'tests/result-approval-uid.test.js',
  'tests/tiebreak-set-score.test.js',
  // Lista de espera present-first é uid-only: homônimo presente (uR2) vem antes; sort por-nome
  // casaria o 1º homônimo (uR1) e erraria. Trava o cânone "uid only" do painel de check-in.
  'tests/waitlist-present-first-uid.test.js',
  // Write do check-in é uid-only: marcar homônimo presente COM o uid grava a chave certa (uR2);
  // sem uid o nome cai no 1º homônimo (uR1) e marca a pessoa errada. Trava o toggle por uid.
  'tests/checkin-toggle-uid.test.js',
  // Chamada de DUPLAS aparece direto no detalhe: _buildDoublesInscritosSection só mostra os
  // toggles quando recebe o factory _rollCallPresenceCtx (reusado nas 2 telas). Sem ele, sem toggle.
  'tests/detail-doubles-rollcall.test.js',
  // Presença verde (presente) vs azul (confirmado remoto, NÃO presente); verde vence azul.
  'tests/presence-green-blue.test.js',
  // Card de autopresença do participante no detalhe: inscrito comum vê o toggle (→ _applySelfPresence);
  // autoridade não (marca pela chamada). No código velho o participante não tinha entry point pré-sorteio.
  'tests/my-presence-card.test.js',
  // Autopresença via presença de LOCAL: check-in confirmado no local do torneio, na janela
  // [início−2h, fim] → vira PRESENTE (verde) sozinho. Sem GPS silencioso; respeita "ausente" do org.
  'tests/auto-presence-venue.test.js',
  // "Iniciar" pelo RELÓGIO: a escolha do 1º sacador feita no relógio é aplicada e a tela
  // "Quem saca primeiro?" do celular é CONFIRMADA — senão a partida não começa (serveOrder
  // vazio ⇒ sem sacador ⇒ sem a bolinha no nome). Dirige o js/watch-bridge.js REAL.
  'tests/watch-start-serve.test.js',
  // Incidente de 13/ago/2026 (torneio ao vivo): relógio preso no fim de set (o guard de
  // seq descartava a carga nova da WebView — agora há ÉPOCA de sessão no snapshot) e o
  // Desfazer que não retomava o jogo terminado (a tela de fim não oferecia o botão e o
  // resultado auto-gravado nunca seria regravado — agora o undo rearma o save com id
  // estável de histórico). + ♥ FC máxima do perfil sobrepondo 220−idade nas faixas.
  'tests/watch-epoca-e-desfazer-pos-fim.test.js',
  // Caminho B (Leva 1): os vetores de paridade gravados em tests/watch-engine/vectors/
  // são a referência dos motores nativos do relógio. Este teste re-dirige o motor GSM
  // REAL (bracket-ui.js no harness, Chromium) e exige que ele reproduza os vetores —
  // mudança de comportamento fica vermelha até regravar (--write) E re-validar o nativo.
  'tests/watch-engine-vectors.test.js',
  // Caminho B (fiação): o celular RECEBE o diário de eventos do relógio e o reproduz no
  // motor JS canônico (de onde saem placar oficial/Firestore/histórico). Trava ordem por
  // `n`, idempotência do reenvio (dedup deviceId#n), época nova zerando o dedup e o
  // receptor não reimplementando nada de placar.
  'tests/watch-diario-de-eventos.test.js',
  // A notificação de placar segue o JOGO, não o retrato de quando foi criada: aprovado o
  // resultado, somem Confirmar/Contestar e sobra só Editar. Roda o renderNotifications
  // REAL com Firestore falso; a régua é a MESMA do card da chave (pendingResult && !winner).
  'tests/notificacao-de-placar-segue-o-jogo.test.js',
  // O placar por sets precisa manter sua estrutura até o destinatário: app, fila e
  // e-mail não podem transformar Set 1/2/STB em uma sequência ambígua de números.
  'tests/notificacao-placar-estruturado.test.js',
  // O botão de dar W.O. fica na MESMA PONTA da linha com e sem W.O. aplicado, e diz o
  // que faz ("Aplicar W.O.") — "W.O." pelado lê como selo de estado, que é o que a
  // tabela do grupo usa. A posição já regrediu 2x (1.7.90 e 1.7.93, ambas verificadas
  // só no navegador): esta é a trava.
  'tests/wo-botao-aplicar-na-ponta.test.js',
  // CRASE dentro de template literal derruba a tela e o `node --check` NÃO pega (tela
  // preta da 1.8.72, em produção). Varre js/ atrás de comentário HTML com crase E
  // AVALIA o template do hero da dashboard de verdade.
  'tests/template-literal-nao-quebra.test.js',
  'tests/template-fmt2-canonical.test.js',
  'tests/usuario-sempre-time-azul.test.js',
  'tests/relogio-tres-chaves.test.js',
  // Sandbox (SB) do dev — rede de isolamento: notif mudas, stats/resultados não vazam, invisível
  // pra não-dev. Trava _statsEligibleTournaments + getVisibleTournaments/getMyParticipations +
  // ENTREGA (memberUids do SB = só o dev, senão o Firestore entrega o doc pra todo participante).
  'tests/sandbox-isolation.test.js',
  // Sandbox — espelho one-way no cliente: a MESMA AppStore.mutate roda o MESMO mutator no SB.
  // Guardas: só dev, mão única (nada volta), só enquanto o SB não foi sorteado.
  'tests/sandbox-mirror-mutate.test.js',
  // Sandbox — Resetar re-sincroniza com o original AGORA (dropa adições de teste), preservando
  // a identidade/isolamento do SB. "SB tal qual o original no momento do reset."
  'tests/sandbox-reset-resync.test.js',
  // Convite pro grupo de WhatsApp (org notifica inscritos c/ o link): type wa_group fundamental
  // + CTA _notifCta abre o link do grupo. Sem o caso, cairia no "Ver torneio" genérico.
  'tests/wa-group-notify.test.js',
  'tests/uid-poison.test.js',
  // Mesmo veneno, porta dos INSCRITOS (store.js — o uid-poison só carrega js/views/*).
  // Identificar inscrito por nome/e-mail (era o caso do organizador) fica VERMELHO aqui.
  'tests/uid-poison-inscritos.test.js',
  // A lista de inscritos chega em FATIAS (1ª pintura 34,5ms → 11,1ms no Confra). Guarda o
  // invariante: pode chegar em pedaços, mas nunca falta card, nunca há branco onde a
  // pessoa olha e a tela não pula. Sobe um Chromium com o app real + o Confra de 111.
  'tests/inscritos-em-fatias.test.js',
  // Nº de inscrição é da PESSOA: formar/desfazer dupla NÃO mexe; só a saída renumera.
  'tests/enroll-number-canon.test.js',
  // Foto do Neon: seis blocos na ordem das fotos, 64 duplas e 128 pessoas.
  'tests/duplas-foto-ordem.test.js',
  // Planilha final: 64 duplas e os dois membros de cada dupla em sequência exata.
  'tests/neon-planilha-ordem-core.test.js',
  'tests/tournament-sumula.test.js',
  'tests/dupla-presenca-alinhada.test.js',
  'tests/participants-route-canonical-load.test.js',
  'tests/neon-roster-single-source.test.js',
  // Flexibilizar equilíbrio: forma duplas mesmo-gênero da sobra em vez de deixar gente de fora.
  'tests/flexibilize-balance.test.js',
  // Flexibilizado não mira pow2: o resto vira só o avulso (3→1); pow2 é a próxima tela.
  'tests/flexibilize-remainder.test.js',
  // Flexibilizar como DECISÃO replicada na CF (_applyDrawDecisions forma as duplas do zero).
  'tests/flexibilize-decision-cf.test.js',
  // Nome da dupla tardia vem do uid ao vivo (nunca a string "undefined").
  'tests/late-join-name-uid.test.js',
  'tests/pair-side-no-third-line.test.js',
  // Excluir inscrito num roster SÓ-UID (o ✕ do card individual): solo sem nome gravado e
  // membro de dupla. Os dois eram no-op silencioso — o clique "não fazia nada". v1.4.2.
  'tests/remove-participant-uid.test.js',
  // Selo verde de diagnóstico do sorteio: só pode existir em rota de torneio SANDBOX —
  // estava sobrevivendo à navegação e aparecendo por cima da dashboard. v1.4.5.
  'tests/draw-trace-badge-route.test.js',
  // Novos confrontos só existem com inscrições abertas; dentro dessa janela,
  // a eliminatória tem sua própria escolha entre suplentes e novos jogos.
  'tests/new-matchups-elim-independent.test.js',
  // Resumo da config indica ONDE o tie-break entra (5-5 / 6-6), pela MESMA fonte do placar
  // ao vivo (_tbLoserGames) — antes só dizia "tiebreak 7pts". v1.4.7.
  'tests/config-summary-tiebreak-at.test.js',
  'tests/wo-slot-uid-identity.test.js',
  'tests/wo-claim-uid-por-estrutura.test.js',
  'tests/elenco-nunca-encolhe.test.js',
  // Irmão do de cima: aquele trava o que SUMIU de um save atrasado; este trava o que
  // VOLTOU NO TEMPO (mesmos jogos, conteúdo antigo — a substituição desfeita sozinha).
  // Roda as DUAS portas de escrita juntas, que é onde o buraco estava. v1.7.91.
  'tests/save-atrasado-nao-desfaz-troca.test.js',
  // Escolher/remover quadra é alteração de um jogo; nunca pode regravar o snapshot
  // antigo do torneio e apagar o resultado que outro aparelho acabou de registrar.
  'tests/atribuir-quadra-nao-sobrescreve-placar.test.js',
  'tests/chamada-quadra-sandbox.test.js',
  'tests/end-court-remaining-emulator.test.js',
  'tests/postpone-next-match.test.js',
  'tests/tie-card-uses-match-card.test.js',
  'tests/operation-regions-mixed.test.js',
  'tests/operation-regional-sync.test.js',
  'tests/operation-recovery-gate.test.js',
  'tests/operation-recovery-targeted.test.js',
  'tests/operation-gate-sync.test.js',
  'tests/operation-gate-check-live.test.js',
  'tests/sync-operation-legacy-gate-targeted.test.js',
  'tests/verify-function-source.test.js',
  'tests/next-match-available.test.js',
  'tests/fast8-category-court-queue.test.js',
  'tests/interleaved-capacity-result.test.js',
  'tests/placar-sandbox-isolado.test.js',
  'tests/publicar-sorteio-nao-sobrescreve-resultado.test.js',
  'tests/avanco-eliminatoria-nao-sobrescreve-placar.test.js',
  // Varredura do doc inteiro: grupo formado e registro de "já avisei" também não somem. v1.8.0.
  // CONFRA.MOBILE.P1: chave de torneio DIVIDIDO não pinta área vazia — mostra carregamento,
  // monta pela porta canônica e não roda lógica de chave (nem grava) com as partes fora.
  // CONFRA.MOBILE.P1: o AVANÇO de fase é a data de início da fase seguinte (carimbo em
  // storePhase) e nenhuma fase posterior herda a janela da fase inicial.
  'tests/avanco-de-fase-e-o-inicio-da-fase.test.js',

  /* ── LEVA 2.2: o avanço de fase vira Cloud Function ────────────────────────────────
   * ⛔ Esta lista é À MÃO: teste que não está aqui NUNCA roda no gate, e ninguém percebe.
   * As duas de emulador prendem porta FIXA, mas cada uma a SUA (8134, 8106/8107), então não
   * disputam entre si nem com as de PRENDEM_PORTA — podem rodar em paralelo. */
  'tests/avanco-de-fase-e-deterministico.test.js',          // ids/pares idênticos no retry
  'tests/avanco-instante-estavel-e-id-duplicado.test.js',   // os 2 defeitos que o revisor achou
  'tests/mapa-de-perfis-e-isolado-por-invocacao.test.js',   // AsyncLocalStorage sob concorrência
  'tests/recuperar-fase2-no-emulador.test.js',              // emulador 8134 — ordem do dono
  'tests/rules-contencao-avanco-de-fase.test.js',           // emulador 8106/8107, com controle
  'tests/rules-letzplayscan-nao-e-proprio.test.js',      // emulador 8101, com controle

  /* ── LEVA 2.2: o link do grupo de WhatsApp passa a ser gravado pela CF ─────────────── */
  'tests/link-do-grupo-do-jogo-persiste.test.js',            // 1 link POR JOGO, em dividido e não dividido
  'tests/o-cliente-dispara-a-porta-do-grupo.test.js',        // o cliente CHAMA; quem grava é o servidor
  'tests/l7-format2-page-cf-only.test.js',                 // Format 2 só declara intent para a CF
  'tests/l7-vip-cf-only.test.js',                          // VIP só muda pelo servidor
  'tests/l7-profile-propagation-server-only.test.js',       // perfil não regrava torneio no browser
  'tests/l7-profile-update-cf-only.test.js',                // dados canônicos do próprio perfil só passam pela Function
  'tests/propor-datas-persiste-no-dividido.test.js',        // a porta setMatchSchedule grava na subcoleção
  'tests/rechavear-nao-apaga-o-grupo-de-whats.test.js',      // rechavear não leva o link junto
  'tests/chave-magra-nao-desenha-vazia.test.js',
  'tests/save-atrasado-nao-apaga-grupo.test.js',
  // CAUSA-RAIZ do inscrito invisível: o push otimista da inscrição não pode ser persistido
  // por um save de outra coisa quando a resposta do servidor nunca chega. v1.8.1.
  'tests/inscricao-otimista-nao-persiste.test.js',
  'tests/monarch-wo-uid-identity.test.js',
  'tests/monarch-wo-identity-gate.test.js',
  'tests/liga-wo-invite.test.js',
  // A fronteira browser→Callable do W.O. resolve o ausente e os convidados por ID;
  // nomes só voltam como rótulos derivados no servidor. Impede homônimo de receber
  // W.O. ou substituição por acidente.
  'tests/liga-wo-identity-gate.test.js',
  'tests/swiss-to-elim-transition.test.js',
  'tests/phase0-swiss-elim.test.js',
  // Ferramentas da organização obedecem à fase atual; o rótulo histórico suíço
  // não pode reabrir ações de rodada depois que a eliminatória começou.
  'tests/organizer-tools-current-phase.test.js',
  'tests/partial-group-schedule.test.js',
  'tests/swiss-draw-via-cf.test.js',
  'tests/swiss-close-via-cf.test.js',
  'tests/dupla-repechage-full.test.js',
  'tests/late-dupla-tier2.test.js',
  // Gap (dono, 17/jul): dupla FORMADA na lista de espera entra na Eliminatória Simples também.
  'tests/late-dupla-single-elim.test.js',
  // PLAY-THROUGH completo da integração tardia (dono, 20/jul): joga a chave INTEIRA com o motor
  // real (_advanceWinner) e exige que FECHE num campeão — pega BYE travado, repescado não-atribuído,
  // 3º lugar apagado, presença. É o gate que faltava (os testes antigos "jogavam" sem _advanceWinner).
  /* ⛔ Certificação exaustiva do MOTOR (N=3..300, ~20 min nesta máquina). Não roda
   * em lote de UI/persistência: execute explicitamente ao alterar eliminatória com
   * `npm run test:elim-formula`. [[project_elim_formula_certificacao_isolada]] */
  ...(process.env.SP_RUN_ELIM_FORMULA === '1' ? ['tests/minimal-elim-formula.test.js'] : []),
  /* ⛔ Os varrimentos do MOTOR de sorteio executam todas as combinações de formatos/N e
   * podem levar muitos minutos. Não são reexecutados por alterações de tela, dados ou
   * publicação web: execute `npm run test:draw-engine` ao mudar draw-core, eliminatória,
   * BYE, integração tardia ou transição classificatória. [[project_draw_engine_sweeps_isolados]] */
  ...(process.env.SP_RUN_DRAW_ENGINE === '1' ? [
    // O painel de resolução deve usar a mesma fórmula da árvore real, nunca superestimar jogos.
    'tests/painel-resolucao-conta-como-o-sorteio.test.js',
    'tests/bye-elim-formula.test.js',
  ] : []),
  'tests/late-integration-fullplay.test.js',
  'tests/draw-preserve-waitlist-presence.test.js',
  // v1.3.82: overlay de presença pendente sobrevive a snapshot stale do Firestore (aparece/apaga).
  'tests/pending-presence-overlay.test.js',
  // v1.3.87: 2 duplas pré-formadas ausentes→presentes (uma de cada vez) → a 2ª PREENCHE o "a definir"
  // da 1ª (não abre jogo novo). Reproduz o bug do SB Casais (só _lateJoin entrava).
  'tests/late-dupla-fills-adefinir-separate.test.js',
  ...(process.env.SP_RUN_DRAW_ENGINE === '1' ? [
    // v1.3.88: SWEEP — todo formato × config × N pelo motor canônico (draw-core), joga a chave inteira.
    'tests/draw-sweep-all-formats.test.js',
  // SWEEP de INTEGRAÇÃO TARDIA (formato × config × N): dupla formada de solos, dupla pré-formada
  // ausente que chega, solo tardio → tem que entrar na chave (não ficar órfão) e jogar até campeão.
  // Pegou o gap: Dupla Elim pow2 sem repescagem não integrava tardio (fix: re-sorteio Tier-1). v1.3.x.
    'tests/late-integration-sweep.test.js',
  // SWEEP FASE CLASSIFICATÓRIA → ELIM (fmt2): todo N × grupos × classificados joga a classificatória,
  // avança (materializeNextPhase) e fecha a elim num campeão; + integração tardia na classificatória.
  // Individual e duplas, Grupos e Suíço. Pegou o gap: tardio não integrava em grupos/Suíço (fix redraw). v1.3.x.
    'tests/classificatory-phase-sweep.test.js',
  ] : []),
  // BUG DO DONO: "formei dupla e nada dela entrar na chave". Dupla formada pós-sorteio funde em
  // participants (fora da espera) → ficava órfã. Fix: integrateLateEntries detecta órfão de roster
  // e re-sorteia (todo formato, incl. Elim Simples) + _triggerLateIntegration(force) + form dispara.
  'tests/form-pair-integration.test.js',
  // E2E "TUDO NA CF": dirige as funções de CLIENTE REAIS (_formDuplaByUids/_splitDupla) pelo
  // dispatch real → CF formPair/splitPair (pair-core) → CF integrateLateEntries (draw-core).
  // Prova que forma/desfaz dupla entra/sai da chave SEM o cliente gravar (saveTournament=0).
  'tests/e2e-form-pair.test.js',
  // TIE-BREAK configurável por torneio (5-5 vs 6-6) — gatilho por regra/esporte. v1.3.x.
  'tests/tiebreak-trigger.test.js',
  // O gatilho do TB não pode depender da GRAFIA do esporte: "🎾 Beach Tennis"
  // (quick-create) tem que abrir o campo no 6-5 igual a "Beach Tennis". v1.8.41.
  'tests/tiebreak-sport-com-emoji.test.js',
  // REGRA DO DONO: o gatilho segue a CONFIGURAÇÃO do torneio (5-5 → 6-5, 6-6 → 7-6),
  // vence o padrão do esporte nos dois sentidos, escala com gamesPerSet e nunca é
  // cravado. Inclui a ESCRITA: o que a tela destaca é o que fica gravado. v1.8.42.
  'tests/tiebreak-segue-a-config.test.js',
  // O campo do TB tem que existir em TODOS os caminhos de lançamento (organizador E
  // participante). O relato foi no card com PROPOSTA PENDENTE — o único ramo que nunca
  // renderizou tb1/tb2, então _highlightWinner virava no-op silencioso. v1.8.43.
  'tests/tiebreak-em-todos-os-caminhos.test.js',
  // UMA forma de gravar o tie-break ({pointsP1,pointsP2}) + o subplacar sobrevive do
  // lançamento até a tela (o `sets` no pendingResult é o que faltava). v1.8.44.
  'tests/tiebreak-uma-forma-de-gravar.test.js',
  // GOLDEN MASTER DO MOTOR: congela a saída (classificação + rodada gerada) contra os
  // docs REAIS de produção, anonimizados. Existe pra a ordem do dono — "consertar o motor
  // sem mudar o que já temos" — ser PROVÁVEL e não uma promessa: qualquer diferença na
  // saída reprova, mesmo que pareça melhoria. Regravar exige --gravar e explicação no
  // commit. Cobre 118 jogos gerados (inclui Rei/Rainha do Confra) e 291 linhas de
  // classificação. v1.8.50.
  'tests/motor-golden-master.js',
  // GOLDEN MASTER DA ELIMINATÓRIA: a metade que o de cima NÃO alcança. O motor-golden
  // congela a fase CLASSIFICATÓRIA e a leitura viva, mas nunca roda o AVANÇO DE FASE —
  // e é exatamente a eliminatória do Confra que ainda não aconteceu e que o dono liberou
  // pra mexer. Roda `_advanceMultiPhase` sobre o SANDBOX do Confra (137 inscritos, 33
  // grupos, 104 jogos) com a R1 completada de forma determinística, e congela os 98
  // confrontos gerados + a classificação por grupo que os alimentou. A cobertura dos
  // degraus de desempate está MEDIDA no cabeçalho do arquivo (4 dos 9, e por quê).
  'tests/eliminatoria-golden-master.js',
  // O SLOT DA ELIMINATÓRIA NASCE COM UID. Medido no sandbox do Confra: os 98 jogos saíam
  // com team1Uids vazio — a chave que decide o campeão nasceria presa ao rótulo do dia do
  // sorteio. Causa: a chave da linha de classificação resolvia o uid por 3 fontes e o campo
  // `uid` da MESMA linha por 2. Trava identidade + propagação de nome, e a exceção legítima
  // (fictício sem conta continua pelo nome). v1.8.55.
  'tests/eliminatoria-nasce-com-uid.test.js',
  // GOLDEN MASTER DO CONSTRUTOR: congela em que FASES cada configuração de torneio compila.
  // Cobre as formas que o dono definiu como modelo (só eliminatória · eliminatória que abre
  // com Rei/Rainha · classificatória + eliminatória · só classificatória por rodadas ou por
  // datas · dupla eliminatória · linhas Ouro/Prata · classificatória + rodada de formação).
  // É a trava que permite MOVER configuração de lugar sem mudar o torneio que ela produz —
  // e ela pegou, na hora, um erro de escopo no primeiro refactor. v1.8.56.
  'tests/construtor-golden-master.js',
  // "ONDE ESTÃO OS JOGOS DESTA FASE" é UMA pergunta só. phaseComplete (segura o avanço) e
  // pendingMatches (lista o que falta) varriam os 3 storages CADA UMA — o comentário do
  // código chamava a segunda de "espelho" da primeira. Agora as duas leem por phaseGames.
  // Trava o invariante que elas deviam cumprir juntas: fase completa ⟺ zero pendentes,
  // nos três storages, com BYE/folga não segurando e grupo vazio segurando. v1.8.57.
  'tests/fase-uma-leitura-so.test.js',
  // A TABELA E A CHAVE USAM A MESMA ORDEM. Havia duas respostas pra "quem está na frente":
  // a cadeia longa da tabela (bracket-logic) e uma cadeia CURTA própria da transição de fase
  // (phases-engine._globalStandings), que parava em saldo de pontos e, empatando, mantinha a
  // ordem de varredura dos grupos. MEDIDO no sandbox do Confra: 132 classificados e 80
  // posições em que as duas discordavam. Agora as duas chamam _standingsCompare. v1.8.59.
  'tests/classificacao-uma-regra-so.test.js',
  // O domínio tipado preserva todos os desempates e viaja igual ao motor de sorteio.
  'tests/standings-domain.test.js',
  'tests/autodraw-standings-bootstrap.test.js',
  // OS CRITÉRIOS DE DESEMPATE SÃO OS QUE O ORGANIZADOR CONFIGUROU — em qualquer fase.
  // Duas das quatro funções de classificação ignoravam `t.tiebreakers` (a tabela do
  // Rei/Rainha e a ordem de quem sobe de fase). E `antiguidade`/`juventude` NUNCA
  // funcionaram em lugar nenhum: o parser de nascimento só lia dd/mm/aaaa e o perfil grava
  // ISO. Trava tirar/trocar/reordenar critério, confronto direto por uid, e o princípio de
  // que critério sem dado é NEUTRO (nunca chute). v1.8.60.
  'tests/desempate-do-organizador-vale.test.js',
  // OS DOIS STORAGES DA FASE CLASSIFICATÓRIA DESENHAM IGUAL — e torneio NOVO nasce no
  // canônico (`t.matches` taggeado), enquanto o legado (o Confra, único no storage antigo)
  // fica onde está. O que bloqueava isso era o RENDER: um Rei/Rainha em t.matches caía no
  // builder de CHAVE e saía com 4.815 bytes sem os jogadores, contra 33.401. Trava leitura,
  // render, o ciclo completo de um torneio novo e o legado não mudar de lugar. v1.8.63.
  'tests/dois-storages-desenham-igual.test.js',
  // O CICLO DE RESULTADO PELO PARTICIPANTE (propor → adversário aprova → contestar →
  // organizador resolve), com e sem tie-break. Nasceu do R1 Grupo S do Confra, onde uma
  // participante tentou lançar o mesmo jogo 5 vezes em 2 minutos. v1.8.51.
  'tests/participante-lanca-e-aprova.test.js',
  'tests/dois-lancam-juntos-um-so-vence.test.js',
  'tests/tiebreak-desempata-dentro-do-saldo.test.js',
  'tests/tiebreak-display-persist.test.js',
  'tests/criterio-nao-perde-o-flex-ao-reaparecer.test.js',
  'tests/progress-third-place-nodouble.test.js',
  // Melhor derrotado pega a vaga com MENOS jogos (repescagem 1 linha) — regra do dono. v1.3.x.
  'tests/repechage-best-loser-advancement.test.js',
  // v1.3.89: SWEEP W.O. + integração tardia (motor _applyWO real + CF integrateLateEntries), joga até fechar.
  'tests/draw-sweep-wo-late.test.js',
  'tests/present-only-no-lost-entries.test.js',
  // Gap (dono, 17/jul, screenshot): dupla ímpar no repGame ("VS A definir") recebe a dupla tardia.
  'tests/late-dupla-repgame-fill.test.js',
  // Gap (dono, 17/jul, torneio REAL): dupla formada entra no lugar do repescado (chave playin).
  'tests/late-dupla-repfill-playin.test.js',
  // Bug (dono, jul/2026): Dupla Elim playin, repescado JÁ definido (frozen) + dupla formada à mão
  // (órfão de roster) → entra CIRURGICAMENTE, sem redraw, preservando o congelado.
  'tests/late-dupla-orphan-frozen-rep.test.js',
  // Bug (dono, torneio AO VIVO 25/jul/2026 — SB Casais): dupla tardia PRESENTE com a R1 sup já com
  // placar não ganhava jogo (ficava presa na espera) e o "a definir" do tardio virava BYE em vez de
  // puxar o MELHOR DERROTADO da R1. Regras 1 e 2 do dono, ponta a ponta.
  'tests/late-pair-repechage.test.js',
  // Bug (dono, jul/2026): "Presentes chega em 24, cai e dá pulinhos" — doc stale da CF trocava o
  // torneio inteiro e engolia a presença otimista recém-marcada.
  'tests/cf-doc-clobbers-presence.test.js',
  // CÂNONE de cores de presença (dono, jul/2026): presente=VERDE, ausente=AZUL; dupla=tom escuro,
  // individual=tom claro. Trava pra não regredir em nenhum renderer.
  'tests/presence-color-canon.test.js',
  'tests/manual-presence-toggle.test.js',
  // Bug (dono, jul/2026): no meio do sorteio a tela voltava pro detalhe (cards) por baixo do
  // "Sorteando…" — a tela de processamento global faltava na safe-list do _softRefreshView.
  'tests/loading-blocks-softrefresh.test.js',
  // Bug (dono, jul/2026, print "JOGO 7"): dupla tardia entrou na chave contra SI MESMA (dos 2
  // lados). Trava: dedup por identidade nos 2 stores + guard anti-auto-confronto no "a definir".
  'tests/late-dupla-no-self-match.test.js',
  // Bug (dono, jul/2026): "continua diminuindo os presentes depois de 24 presenças" — doc da CF
  // lido ANTES das últimas marcações sobrescrevia checkedIn. Eco de CF nunca regride presença.
  'tests/cf-doc-no-presence-regress.test.js',
  // Desastre (dono, jul/2026, SB Casais): integração tardia RE-SORTEAVA a chave publicada
  // ("mudou tudo, dupla virou individual, criou jogo 8"). Entrada tardia é SEMPRE aditiva.
  'tests/late-entry-never-redraws.test.js',
  // Idempotência da integração tardia (dono: "criou 2 jogos em vez de 1"): registro POR ENTRADA
  // (t.lateIntegrated), NUNCA "nome na chave" — senão inviabilizaria a REPESCAGEM (ressalva do dono).
  'tests/late-entry-idempotent.test.js',
  // Instabilidade da chamada (dono: "presença pulando e regredindo depois de 24"): a integração era
  // disparada 1× por toggle → enxurrada de docs+re-render. Rajada agora coalesce numa chamada.
  'tests/late-integration-debounce.test.js',
  // Torneio AO VIVO (dono, 25/jul/2026): marcou presença pós-sorteio e NÃO gerou jogo. Duas causas —
  // disparo ENGOLIDO quando havia chamada em voo (sem fila, sem retry) e coletor CEGO pra quem ficou
  // em `participants` fora da chave (só espera + dupla 'formada' entravam).
  'tests/late-integration-never-dropped.test.js',
  // Dados REAIS do SB (dono): mesmo par de uids em 2 jogos com NOMES diferentes ("Jogador sem
  // perfil (aL7U)…" vs "Marcello/Karla") — guards por NOME não casavam. Membership é por UID.
  'tests/late-entry-uid-identity.test.js',
  // Seletor de tie-break 5-5/6-6 sumia na config (dono): _reSyncTbAt tinha lógica própria de
  // "usa sets"; tem de usar a FONTE CANÔNICA _scoringUsesSets (a mesma do placar).
  'tests/tiebreak-at-visibility.test.js',
  // CAUSA-RAIZ do "presença pulando e desmarcando depois de ~16" (dono): o mutator era um TOGGLE e
  // roda MAIS DE UMA VEZ (local+fresco, retry da txn) → nº par de aplicações desmarcava. Idempotente.
  'tests/presence-mutator-idempotent.test.js',
  'tests/presence-field-write.test.js',
  'tests/self-presence-cf-only.test.js',
  'tests/draw-scope-all-ignores-presence.test.js',
  'tests/dupla-elim-minimal-tree.test.js',
  'tests/late-entry-door-closes.test.js',
  'tests/late-entry-upper-grows-lower.test.js',
  // Chave SEM bye (pow2 4/8/16) + 2 duplas formadas → PAREAM num jogo novo e ENTRAM (cresce a
  // chave, sem slot morto). Trava o "formei dupla e não entrou" reportado pelo dono em pow2.
  'tests/late-dupla-pow2-grow.test.js',
  'tests/match-identity-dedup.test.js',
  'tests/late-entry-recompute-n.test.js',
  // _syncLowerBracket (dona única da 1ª inferior): cenário do dono (1ª sup jogada ANTES do
  // tardio — repescado na hora, inferior não cresce, 2º tardio toma a vaga) + varredura
  // N=3..20 × 0/1/2 tardios do mesmo fluxo. O 1.3.163 falha esta suíte.
  'tests/sync-lower-bracket.test.js',
  // Dupla Elim (dono): dupla PRÉ-FORMADA na espera, ao receber presença, ia pro LIMBO — o placer
  // exigia _lateJoin (flag que só dupla formada TARDE tem). Entra na R1 da chave SUPERIOR.
  'tests/late-dupla-elim-r1-entry.test.js',
  // TRAVA ESTRUTURAL (dono: "faça de forma robusta"): TODO mutator que roda em AppStore.mutate/
  // commitTournamentTx é IDEMPOTENTE (N× ≡ 1×). Mutator novo nascendo como toggle fica VERMELHO.
  'tests/mutators-idempotent-canon.test.js',
  // VARREDURA Dupla Elim × TODOS os N (2..24) com integração tardia + playout até o campeão.
  // A Simples entra como CASO DERIVADO (= a Dupla sem a linha inferior).
  'tests/dupla-elim-late-sweep.test.js',
  // Bug (dono, 17/jul): contagem INSCRITOS/EQUIPES pulava dupla só-uid (nome stripado) — 8/4 vs 26/13.
  'tests/count-competitors.test.js',
  'tests/monarch-late-roster.test.js',
  'tests/phase-repechage-lines.test.js',
  'tests/reset-tournament.test.js',
  'tests/torneio-concluido-publico.test.js',
  'tests/dupla-elim-render.test.js',
  'tests/monarch-render.test.js',
  'tests/game-numbering.test.js',
  'tests/cancel-x-canon.test.js',
  'tests/groups-render.test.js',
  'tests/grupos-tabela-avanco-paridade.test.js',
  'tests/group-standings-integrity.test.js',
  'tests/phase-group-standings-snapshot.test.js',
  'tests/dashboard-card-opens-next-game.test.js',
  'tests/liga-render.test.js',
  'tests/liga-countdown.test.js',
  'tests/sched-config-coherent.test.js',
  'tests/swiss-render.test.js',
  'tests/match-roster-uid.test.js',
  'tests/fairness-uid-identity.test.js',
  'tests/rei-rainha-folga-sorteada.test.js',
  'tests/ranking-folga-pontuacao.test.js',
  'tests/entrada-tardia-decisao-dependente.test.js',
  'tests/delete-account-dupla-orphan.test.js',
  'tests/delete-account-tournament-transaction.test.js',
  'tests/merge-federated-wins.test.js',
  // A decisão do AUTO-MERGE consulta o AUTH (incidente 02/ago/2026: perfil de junho sem
  // createdAt no doc PERDIA pra perfil de julho com createdAt — o Auth sempre soube a idade).
  // Reproduz o caso real e trava o await nos dois call sites do index.js.
  'functions/test-merge-winner.js',
  // FUNDIR EXIGE CREDENCIAL AUTENTICADA — E NOS DOIS CAMINHOS. A regra existia desde
  // 11/ago mas só dentro do trigger; a varredura diária (a outra porta) seguia fundindo
  // pelo `phone` DIGITADO no perfil e, em 19/ago às 04:45, fundiu duas pessoas diferentes
  // (Confra) porque um dos perfis carregava, digitado, o celular da outra.
  // A decisão da varredura virou módulo puro (merge-sweep-core) só pra este teste poder
  // exercitá-la de verdade — antes só dava pra checar o texto do index.js, que é teatro.
  'functions/test-merge-proof.js',
  // NADA SE PERDE: o merge passou a absorver o PERFIL do drop (antes copiava ZERO campos —
  // a Silvia perderia 44 campos pra uma conta de 17). Varredura genérica com lista de
  // exclusão: campo novo no perfil é preservado sem ninguém lembrar de atualizar lista.
  'functions/test-profile-merge-core.js',
  // A ANÁLISE NUNCA grava na pessoa errada. O `parts[order-1]` fazia a edição pousar em
  // OUTRA pessoa (medido: Vivi Hirata e Vivian gravadas no mesmo segundo com valores
  // trocados). Resolução SÓ por uid; sem casar, PULA.
  'tests/analise-nunca-grava-na-pessoa-errada.test.js',
  // O NOME EXIBIDO sai do PERFIL (uid), nunca do rótulo gravado no sorteio. Print do dono:
  // a mesma pessoa como "Fabi2401@" na classificação e "Dani Bataglia" nos jogos.
  'tests/nome-vem-do-perfil-nao-do-sorteio.test.js',
  // Nome com UID abre a ficha/estatísticas em toda tela; o balão mantém WhatsApp → e-mail.
  'tests/nome-sempre-abre-estatisticas.test.js',
  'tests/numero-de-inscricao-conta-a-espera.test.js',
  'tests/pontos-frageis-tem-anotacao.test.js',
  'tests/runner-timeout-nao-pendura.test.js',
  'tests/reprocessar-resumos.test.js',
  'tests/porta-unica-do-papel.test.js',
  'tests/coroa-organizador-uid-only.test.js',
  'tests/servidor-e-app-respondem-o-mesmo-papel.test.js',
  'tests/listas-derivadas-batem-com-os-fatos.test.js',
  'tests/fantasma-do-wo-mostra-o-rotulo.test.js',
  'tests/erro-temporario-nao-e-bounce.test.js',
  'tests/descoberta-publica-sem-queda-silenciosa.test.js',
  'tests/rotacao-nao-faz-o-trabalho-duas-vezes.test.js',
  'functions/test-merge-collections-core.js',
  // v2.1.48 — a autoridade da amizade (fechou a escalada de privilégio da 2.1.47)
  'functions/test-amizade-authority-core.js',
  // v2.1.48 — a fiação: merge/exclusão/varredura/backfill (P0-2, P0-3, P0-4 da auditoria)
  'functions/test-amizade-ciclo-de-vida-uid.js',
  // v2.1.48 — writers únicos (profile-merge + sweep) e rollback da UI, ambos funcionais
  'functions/test-amizade-writers-unicos.js',
  // v2.1.48 — o gate de writers tem que DETECTAR aliases (6ª auditoria, ponto 1)
  'tests/gate-amizade-detecta-alias.test.js',
  'tests/amizade-ui-rollback.test.js',
  // O espelho do roster saiu do cliente (onde nunca funcionou — sem regra, sempre negado)
  // e virou responsabilidade do gatilho `syncMatchRosters`. v1.7.99.
  'functions/test-roster-mirror-core.js',
  // Apagar o torneio apaga as CÓPIAS dele nas pessoas (`users/{uid}/matchHistory`) — que
  // o delete do cliente nunca tocou, deixando o torneio vivo na ficha da própria pessoa e
  // morto na de todos os outros. Trava também o `t_<tid>_<matchId>` contra bracket-ui.js
  // e o fato de `participants` ser CF-only (sem regra → cliente negado). CF-only, 12/ago/2026.
  'functions/test-tournament-purge-core.js',
  // "Esta pessoa já não está inscrita com OUTRA conta?" — os sinais que o dono aprovou
  // (celular INTEIRO, nome idêntico, letzplay só corroborando) e, metade das asserções,
  // os que ele PROIBIU: subconjunto de nome (30% de acerto) e nascimento+1º nome.
  // Trava também o "não sou eu" lembrado — o caso das duas contas "Nelson Barth".
  'functions/test-duplicate-person-core.js',
  // Trocar displayName não pode regravar torneios: uid resolve o perfil vivo
  // na leitura, e snapshots legados nunca decidem identidade.
  'tests/profile-name-never-writes-tournaments.test.js',
  // Arrays pareados nome[i] ↔ uid[i]. A exclusão de conta filtrava SÓ o lado dos
  // uids e deixava o nome (caso Denise Mamesso, 08/ago/2026) — na 1ª posição isso
  // faria cada nome apontar pro uid do vizinho.
  'functions/test-uid-sweep-pares.js',
  // Jogo pendente BLOQUEIA apagar a conta (caso Denise Mamesso). Metade do teste
  // trava o que NÃO pode bloquear — folga, BYE, sem sorteio, torneio encerrado.
  'functions/test-delete-account-guard.js',
  // HOMÔNIMO AVISA, POSSE AUTORIZA: o botão de unir contas não funde nada — pede uma prova
  // (link no e-mail da OUTRA conta). Trava que o cliente não recebe uid/contato cheio, que o
  // alvo é resolvido no servidor (senão vira porta de spam) e que há rate limit.
  'tests/name-conflict-merge-proof.test.js',
  'tests/login-redirect.test.js',
  // Item 9: a FUSÃO agora POPULA loginRedirects (antes só a resolveLoginRedirect lia → redirect
  // nunca disparava). Chave = e-mail minúsculo / telefone E.164, igual ao que o reader lê.
  'tests/login-redirect-write.test.js',
  'tests/uid-sweep.test.js',
  // "Não deveria gravar nada além do uid em torneios." O cliente já stripava no save,
  // mas a CF não passa por lá e três construtores copiavam o perfil na mão — 2 entradas
  // sujas medidas em produção, de uid com perfil VIVO. Cópia de perfil é um segundo
  // lugar onde o dado da pessoa vive, fora do alcance do "apagar do perfil".
  'tests/uid-entry-no-profile-copy.test.js',
  'tests/reset-phone-reachable.test.js',
  // Apagar campo do perfil TEM que valer (relato da Ana Paula: a data de
  // nascimento voltava). O payload "só com campos não-vazios" da v0.16.9
  // protegia contra race mas tornava impossível apagar qualquer coisa — o
  // baseline do formulário dá a diferença: apagado pela pessoa × não hidratado.
  'tests/profile-erase-field.test.js',
  // Ocultar e-mail/telefone é privacidade perante os OUTROS — mas quem oculta
  // tem que ter nome de exibição, senão vira "Usuário" pra todo mundo (o guard
  // v2.4.4 só pegava o nome que ERA o contato). Trava junto a fiação do
  // "Vincular Google/Apple no mesmo uid", que é o que evita a conta duplicada
  // do e-mail oculto da Apple (caso Fernando Cerri, 03/ago/2026).
  'tests/omit-exige-display-name.test.js',
  'tests/delete-account-canon.test.js',
  'tests/dupla-detection-uid.test.js',
  'tests/draw-name-by-uid.test.js',
  'tests/name-to-uid-live-resolution.test.js',
  'tests/strip-rehydrate-identity.test.js',
  'tests/letzplay-rating.test.js',
  'tests/letzplay-import.test.js',
  'tests/letzplay-extract.test.js',
  // FONTE ÚNICA: as libs do letzplay têm UMA cópia (extension/lib) e os testes executam ELA.
  // Havia uma 2ª cópia morta em js/views/ que o index.html nunca carregou; ela drifou e a
  // distância CRESCEU (no import, 10 linhas na 1.6.5 → 16 na 1.7.12: ficou sem lzId e sem
  // dateISO), enquanto os 3 testes acima executavam a cópia morta e seguiam verdes.
  'tests/letzplay-single-source.test.js',
  'js/views/phases-engine.test.js',
  'js/views/team-formation.test.js',
  'js/views/phase-brick4.test.js',
  'tests/venue-geo-core.test.js',                 // L6.R2.1: tipo canônico do local + espelho do resolvedor
  'tests/aviso-fuso-na-ficha.test.js',            // L6.R2.2: o aviso de fuso na FICHA (organizador)
  'tests/deploy-liga-firebase-admin.test.js',     // L6.R2.2: "PULADA" não é aprovação no deploy
  'tests/primary-operation-readiness.test.js',
  'tests/hosting-rollout-state.test.js',
  'tests/cult-group-labels.test.js',
  'tests/preflight-antes-do-push.test.js',        // L6.R2.3: gates ANTES do push (repo e remoto reais)
  'tests/hosting-prerequisites.test.js',          // recibos de convite e trava regional antes da suíte
  'functions-autodraw/test-agenda-core.js',       // L6.R1: fuso do evento, janela de 1 min, trava de slot
  'functions-autodraw/test-match-ready-notifications.js', // avisos de confronto definido e prazo configurado
  'functions-autodraw/test-autodraw-dividido.js', // L6.R1: sorteio agendado em torneio DIVIDIDO
  'functions-autodraw/test-corrida-slot-emu.js',  // L6.R1.1: a corrida manual × automático no EMULADOR real
  'functions-autodraw/test-tournament-summary-reconcile.js', // projeção read-only, versão e retomada após teste
  'tests/tournament-date-range.test.js', // data final sem horário é estimada até o fim do dia civil
  'functions-autodraw/test-draw.js',
  'functions-autodraw/test-rebase.js',
  'functions-autodraw/test-groupsby.js',
  // SORTEIO AUTOMÁTICO MANDA E-MAIL (bug ao vivo 02/ago: sorteio do Confra criou as
  // notificações in-app e ZERO e-mail — a CF só escrevia um dos dois canais que o
  // cliente escreve). Trava a fila canônica, os opt-outs e a fiação dos 2 pontos.
  'functions-autodraw/test-draw-email.js',
  // CF aplica o pacote de decisões do organizador ao elenco (sem-dupla, resto). v1.2.29.
  'functions-autodraw/test-draw-decisions.js',
  // PORTÃO da migração sorteio client→CF (item #2): pacote ≡ core puro para odd/incomplete/
  // scope/absentees/p2 + regressão do loop infinito de _applyRemainderRemoval. v1.3.x.
  'functions-autodraw/test-draw-decisions-parity.js',
  // L7: prévia de preparação não restaura nem persiste elenco; drawRound decide no fresco.
  'tests/draw-client-restore-original.test.js',
  // Integração de tardios no servidor (draw-core.integrateLateEntries) — v1.2.57.
  'functions-autodraw/test-integrate-late.js',
  // Cenário do dono (SB Casais): dupla ausente na espera → marca presente → CF forma o
  // confronto (o bug era o CLIENTE nunca disparar a CF; o toggle in-place suprimia o gatilho).
  'functions-autodraw/test-late-present-fills-adefinir.js',
  // v1.7: QUEM pode lançar placar passa a ser decidido no SERVIDOR (resultEntry por fase,
  // lado do jogador por uid, fase da negociação). Antes existia só no navegador, com as
  // rules liberando `matches` pro participante — regra sem autoridade nenhuma.
  'functions-autodraw/test-result-core.js',
  // S1: registro de histórico nasce apenas de jogo canônico, com destinatários UID-only.
  'functions-autodraw/test-match-history-core.js',
  'tests/l8-ficha-results-fallback.test.js', // L8: ficha usa porta autorizada e não esconde falha
  'tests/l8-limpeza-orfaos-falha-fechada.test.js', // L8: limpeza só após prova canônica e pós-condição
  'tests/l9-aliases-mortos-removidos.test.js', // L9: aliases sem chamadores não retornam
  'tests/close-round-promise-handled.test.js', // aprovação aguarda closeRound; demais chamadores consomem erro
  'tests/l7-consenso-placar-cf-only.test.js',
  'tests/l7-auto-repairs-cf-only.test.js', // L7: reparos automáticos só despacham a CF // L7: proposta/contestação só despacham a CF
  'tests/l7-pending-draw-cf-only.test.js', // L7: sorteio em revisão só despacha a CF
  'tests/pending-draw-review-controls.test.js', // revisão: Ver/Anular/Publicar não dependem do snapshot atrasado
  'tests/l7-default-scoring-cf-only.test.js', // L7: formato padrão só despacha a CF
  'tests/l7-group-config-draw-cf.test.js', // L7: grupos entram pela CF de sorteio
  'tests/l7-close-enrollment-draw-cf.test.js', // L7: fechamento entra pela CF de sorteio
  'tests/l7-advance-phase-cf-only.test.js', // L7: avanço de fase só despacha a CF
  'tests/l7-enrollment-no-direct-fallback.test.js', // L7: inscrição sem fallback direto
  'tests/l7-server-owned-tournament-writes.test.js', // L7: navegador não grava inscrição/chave
  'tests/l7-reopen-tournament-cf-only.test.js', // L7: reabertura pela CF
  'tests/l7-tournament-branding-cf-only.test.js', // L7: metadados de apresentação pela CF
  'tests/l7-category-config-cf-only.test.js',
  'tests/l7-participant-skill-cf-only.test.js', // L7: card de nível só despacha a atribuição server-side
  'tests/l7-tournament-lifecycle-cf-only.test.js', // L7: início e limpeza de chamada só despacham Functions
  'tests/l7-enrollment-assignments-cf-only.test.js', // L7: configuração de categorias pela CF
  'tests/atribuicao-categoria-identidade-estrutural.test.js', // homônimos nunca são alvo de alteração por nome
  'tests/l7-draw-balance-cf-only.test.js', // L7: equilíbrio do sorteio só despacha a Function
  'tests/l7-phase-late-enrollment-cf-only.test.js',
  'tests/l7-extra-round-cf-only.test.js', // L7: entrada tardia da fase só despacha a Function
  'tests/l7-orphan-label-heal-cf-only.test.js', // L7: cura da chave só é persistida pela Function
  'tests/l7-undo-merge-cf-only.test.js', // L7: desfazer mesclagem só é persistido pela Function
  'tests/l7-draw-dedup-cf-only.test.js', // L7: deduplicação corre no drawRound canônico
  'tests/l7-draw-schedule-cf-only.test.js', // L7: grade estimada nasce no drawRound
  'tests/l7-pair-invite-cf-only.test.js', // L7: convite de dupla só nasce na CF
  'tests/l7-placeholders-cf-only.test.js', // L7: placeholders só nascem na CF
  'tests/fill-placeholder-capacity.test.js',
  'tests/fill-placeholder-callable.test.js',
  'tests/fill-placeholder-projections.test.js',
  'tests/placeholder-panel-keeps-tournament-context.test.js', // reservas não mudam a rota do detalhe
  'tests/placeholders-analise-realtime.test.js', // retorno da CF atualiza Análise no mesmo instante
  'tests/l7-organizer-roster-cf-only.test.js', // L7: remoção administrativa só na CF
  'tests/l7-reset-enrollment-cf-only.test.js', // L7: reset de chave só é persistido pela Function
  'tests/l7-profile-category-cf-only.test.js', // L7: categoria de perfil só é decidida pela Function
  'tests/l7-expired-enrollment-cf-only.test.js', // L7: prazo de inscrição pela CF
  'tests/l7-expired-enrollment-store-cf-only.test.js',
  'tests/l7-placeholder-cf-only.test.js',
  'tests/l7-participant-merge-cf-only.test.js', // L7: render não fecha localmente
  'tests/l7-tournament-config-cf-only.test.js', // L7: ficha só despacha configuração declarativa
  'tests/l7-close-round-no-client-write.test.js', // L7: fecho não tem persistência local
  'tests/l7-client-writer-census.test.js', // L7: novos writers do navegador exigem classificação explícita
  'tests/cancelar-preparo-sorteio-cf-only.test.js', // L7: cancelar preparação do sorteio só despacha a Function
  'tests/decisoes-fase-cf-only.test.js', // L7: inativos/W.O. e promoção entre fases só despacham Functions
  'tests/decisao-entrada-tardia-cf-only.test.js', // L7: regra de tardios só é decidida pela Function
  'tests/equipes-incompletas-cf-only.test.js', // L7: reabertura e dissolução de equipes só usam Functions
  'tests/fechar-enquete-cf-only.test.js', // L7: fechamento de enquete só despacha a Function
  'tests/voto-enquete-cf-only.test.js', // L7: voto de enquete só despacha a Function
  'tests/aviso-enquete-cf-only.test.js', // L7: leitura de aviso de enquete só despacha a Function
  'tests/apurar-enquete-cf-only.test.js', // L7: apuração de enquete só despacha a Function
  'tests/reabrir-enquete-cf-only.test.js', // L7: reabertura e aviso de enquete só passam pela Function
  'tests/criar-enquete-cf-only.test.js', // L7: criação e aviso de enquete só passam pela Function
  'tests/reabrir-vagas-cf-only.test.js', // L7: meta de vagas só passa pela Function
  // L7: encerramento manual só passa pela Function
  'tests/encerrar-torneio-cf-only.test.js',
  'tests/inscricoes-e-sorteio-vagas-cf-only.test.js', // L7: encerramento manual só passa pela Function
  'tests/atualizado-em-nunca-data-invalida.test.js', // ficha omite carimbo legado sem instante válido
  'tests/tournament-date-action.test.js',
  'tests/tournament-card-date-and-countdown-contract.test.js', // datas+logo e uma única regressiva
  'tests/tournament-invite-actions-contract.test.js', // voltar e compartilhar no convite
  // Joga o torneio INTEIRO lançando só pelo servidor: 8 jogos (escada + 3º lugar), campeão,
  // zero slot TBD. É o "jogar até o campeão" antes de mexer no caminho mais quente do app.
  'functions-autodraw/test-result-playthrough.js',
  // Gate do DETALHE (#tournaments/:id) não pula ao marcar presença: _tournamentDetailSig é
  // determinística (sem updatedAt) → o eco do próprio write vê "igual". v1.3.96.
  'tests/tournament-detail-sig.test.js',
  'tests/tournament-open-realtime.test.js',
  'tests/torneio-aberto-feed-ausente.test.js',
  // Card da dashboard abre a ficha; a chamada é exclusiva de #participants/:id. v2.1.49.
  'tests/detalhe-abre-detalhe-nao-chamada.test.js',
  // Inscritos (individual E duplas) usam GRID responsivo — várias colunas em tela larga, nunca
  // coluna única. Trava contra regressão (dono: "não pode regredir"). v1.3.101.
  'tests/inscritos-grid-canon.test.js',
  'tests/barra-ficha-inscritos-canon.test.js',
  // v1.7.2: a Análise enxerga a LISTA DE ESPERA (desde a 1.6.86 quem entra pós-sorteio sai
  // de participants) e grava no storage dela por UID — o fallback posicional gravaria a
  // categoria em outra pessoa, em silêncio.
  'tests/analise-inclui-lista-de-espera.test.js',
  // v1.7.3: grupo NOVO formado da lista de espera não fecha com mais de 1 HOMEM (regra do
  // dono: evitar que atrasados formem um grupo mais forte). Vale no cliente E na CF — o
  // _generateNextRound do servidor chama a mesma _tryFormMonarchWaitlistGroups.
  'tests/grupo-espera-max-1-homem.test.js',
  'tests/proporcao-genero.test.js',
  // Tema mostrava "🌙🌙 Noturno" / "☀️☀️ Claro": o botão prefixava o emoji e a string de
  // i18n já trazia o dela. A i18n é a DONA do emoji; o botão não repete. v1.7.7.
  'tests/tema-um-emoji.test.js',
  // Botões CANCELAR do fluxo de sorteio são VERMELHOS (#dc2626), nunca transparentes. v1.3.103.
  'tests/draw-cancel-red-canon.test.js',
  // FANTASMA DE ARRASTE (bug ao vivo 26/jul): card de inscrito flutuando preso sobre a
  // lista, só sumia fechando o app — o clone morava no <body> e os listeners que o
  // matavam morriam com o container no re-render. Trava a rede única de aborto
  // (data-drag-ghost + _activeDragReset + vigia). Comportamento: tests/e2e/drag-ghost.spec.js.
  'tests/drag-ghost-canon.test.js',
  'functions/test-match-roster.js',
  // Formar/desfazer dupla manual → CF (roster→CF): lógica pura de pair-core (espelha
  // _formDuplaByUids/_splitDupla). A replicação sandbox roda no emulador (test-pair-replicate.js). v1.3.x.
  'functions/test-pair-core.js',
  'functions/test-placeholder-pair-core.js',
  'functions/test-reservation-withdraw-core.js',
  // Inscrição/desinscrição no servidor (CF) — espelha a transação do cliente.
  'functions/test-enroll-core.js',
  'functions/test-tournament-final-report-core.js',
  'functions/test-tournament-report-delivery.js',
  'functions/test-tournament-report-pdf.js',
  'functions/test-tournament-report-highlights-core.js',
  'functions/test-canonical-enrollment-core.js',
  'functions/test-registration-core.js',
  'functions/test-registration-migration-core.js',
  'functions/test-registration-mutations-core.js',
  'functions/test-registration-gender-core.js',
  'functions/test-canonical-registration-boundary-core.js',
  'functions/test-registration-claim-core.js',
  'functions/test-published-claim-core.js',
  'functions/test-published-slot-edit-core.js',
  'tests/canonical-participant-claim.test.js',
  'tests/canonical-participant-claim-ui.test.js',
  'tests/manual-claim-link-core.test.js',
  'tests/historical-athlete-claim-core.test.js',
  'tests/historical-athlete-claim-handler.test.js',
  'tests/firestore-backup-codec.test.js',
  'tests/manual-claim-link-emulator.test.js',
  'tests/canonical-registration-reclassify.test.js',
  'tests/canonical-sandbox-reclassify-isolation.test.js',
  'tests/canonical-category-manager-route.test.js',
  'tests/canonical-category-secondary-routes.test.js',
  'tests/canonical-manual-category-selection.test.js',
  'tests/canonical-organizer-removal.test.js',
  'tests/e11-recibo-ui.test.js',
  'tests/e11-recibo-functions-emulator.test.js',
  'tests/e12-dupla-ui.test.js',
  'tests/e12-duplas-emulator.test.js',
  'tests/e12-pedido-dupla-emulator.test.js',
  'tests/e12-pair-rules.test.js',
  'tests/canonical-legacy-admin-barrier.test.js',
  // VIP é uma decisão de identidade (UID ou vaga manual), nunca uma decisão por nome.
  // Mantê-lo no runner evita que a rota callable volte a aceitar homônimos em silêncio.
  'functions/test-tournament-vip-core.js',
  'tests/materializacao-inscricoes-organizador.test.js',
  'tests/credencial-persistente-censos.test.js',
  'tests/materializacao-nao-diverge-roster-legado.test.js',
  'functions/test-registration-roster-core.js',
  'tests/format2-novo-sem-suico.test.js',
  'tests/format2-legacy-config.test.js',
  'tests/migrar-fases-legadas-censo.test.js',
  'tests/registro-canonico-dry-run-cf.test.js',
  'tests/auditoria-inscricoes-canonicas.test.js',
  'functions/test-registration-batch-plan-core.js',
  'functions/test-registration-batch-apply-core.js',
  'tests/registration-migration-batch-cf.test.js',
  'tests/planejamento-materializacao-inscricoes.test.js',
  'functions/test-profile-preferences-core.js',
  'functions/test-profile-update-core.js',
  'tests/disponibilidade-perfil-proposta.test.js',
  'functions/test-profile-name-claim-core.js',
  'functions/test-profile-eligibility-core.js',
  'functions/test-profile-locations-core.js',
  'functions/test-profile-notifications-core.js',
  'functions/test-profile-presence-core.js',
  'functions/test-profile-terms-core.js',
  'functions/test-profile-session-core.js',
  'functions/test-profile-tournament-preferences-core.js',
  'functions/test-profile-friend-requests-core.js',
  'functions/test-profile-contact-privacy-core.js',
  'functions/test-profile-live-alerts-core.js',
  'functions/test-casual-room-pointer-core.js',
  'functions/test-live-score-preferences-core.js',
  'functions/test-casual-last-preferences-core.js',
  'functions/test-casual-scoring-preferences-core.js',
  'tests/watch-serve-confirmation-sync.test.js',
  'tests/interface-preferences-server-only.test.js',
  // Item 7: janelas do lembrete de torneio (7d/2d/0d) ESPELHAM o cliente; data-only BRT.
  // Se o servidor contar em UTC ou disparar em dia errado, sai fora. (Entrega = emulador.)
  'functions/test-reminder-core.js',
  'functions/test-abandon-core.js',
  'functions/test-abandon-run.js',
  // Convite de co-organização/transferência → CF. TRAVA a regressão real (Sentry
  // SCOREPLACE-WEB-6R): o aceite MUDA adminUids, o que estourava a regra antiga e dava
  // permission-denied em TODO convidado com conta. Também trava a identidade SÓ-UID e a
  // escalada da transferência (terceiro assumindo organização alheia).
  'functions/test-cohost-core.js',
  'tests/team-email-invite-core.test.js',
  'functions/test-digest-core.js',
  // Nome de exibição ÚNICO entre uids checado no SERVIDOR (registerPhonePassword).
  // Trava o incidente de 02/ago/2026: segunda "Gabriela Ferreira" criada por
  // celular+senha porque a regra só existia no cliente. Conflito = already-exists
  // com e-mail mascarado — NUNCA auto-sufixo silencioso.
  'functions/test-name-unique-core.js',
  // Perfis legados viram reservas ativas ou conflitos explícitos; a migração
  // jamais escolhe dono, renomeia ou mescla contas por conta própria.
  'functions/test-display-name-claim-migration-core.js',
  // CONTA NO AUTH SEM PERFIL NO FIRESTORE. Medido em 22/ago/2026: 236 contas no Auth ×
  // 248 docs em users/ → 2 órfãs, ambas Apple com e-mail oculto, ambas com
  // lastSignIn == creation. Sem doc a pessoa não existe pro app (busca, lista de espera,
  // inscrição) e o organizador vê "Jogador sem perfil". O teste do cliente dirige o
  // simulateLoginSuccess REAL e injeta as 4 falhas de rede que produziam a órfã em
  // silêncio; o do servidor trava a regra da varredura — em especial NÃO criar perfil de
  // quem tem loginRedirects (isso prenderia a pessoa numa conta vazia).
  'tests/apple-nao-deixa-conta-orfa.test.js',
  // Cadastro e-mail só confirma depois de a Function transacional reservar o nome;
  // homônimo remove a credencial recém-criada, não deixa Auth sem perfil.
  'tests/cadastro-email-reserva-nome.test.js',
  'tests/celular-botao-verificar-acende.test.js',
  'functions/test-orphan-profile-core.js',
  'functions/test-roster-watch.js',
  // As dicas sobrepostas não são mais carregadas em nenhuma tela.

  // O GATE DE TERMOS não pode carimbar quem acabou de nascer. Relato do dono: "o modal
  // de termos nunca aparece pra ninguem" — MEDIDO: 188 de 202 aceites eram grandfather
  // automático, 187 deles a menos de 10s do nascimento da conta (a Paula levou 318 ms).
  // A lista de "evidência de uso" contava campos que o PRÓPRIO cadastro escreve
  // (createdAt, notifyLevel, acceptFriendRequests). Roda a expressão REAL do auth.js
  // contra o perfil REAL da Paula recém-criada.
  'tests/gate-de-termos-nao-carimba-conta-nova.test.js',

  // QUEM ACABOU DE CRIAR CONTA consegue entrar e se inscrever. Dois defeitos medidos no
  // Confra: (1) a busca do torneio só olhava listas em MEMÓRIA — conta nova não é membro
  // de nada e o discovery é assíncrono, então a inscrição era recusada no cliente sem a CF
  // ser chamada nem uma vez; (2) o auto-reload não reconhecia 'Database deleted by request
  // of the user' (IndexedDB apagado), que mata a sessão e impede gravar o perfil no login.
  'tests/conta-nova-consegue-entrar-e-inscrever.test.js',

  // A SAFE AREA É MEDIDA, NUNCA ESTIMADA. Dois defeitos que só existem NO APARELHO
  // (no navegador env() é 0 e eles somem): faixa morta no cabeçalho — 37px no iPhone,
  // porque o padding usava `inset - 12px`, um desconto no olho — e a placa do ponto
  // por cima do Desfazer, porque a reserva de altura era o número fixo `56 * escala`
  // enquanto o botão cresce com `env(safe-area-inset-bottom)`. A invasão é do tamanho
  // do inset: 49px no Android com 3 botões, o pior caso. Vale pros dois sistemas —
  // o projeto está em targetSdk 36 e o edge-to-edge lá é obrigatório.
  // Junto: o picker do sacador que cabia numa barra só, em duas colunas.
  'tests/safe-area-medida-nao-estimada.test.js',

  // O RELÓGIO ACOMPANHA O SACADOR E O ENCERRAR DELE ENCERRA. Dois relatos do dono,
  // ambos valendo pros DOIS sistemas (mesmo contrato, mesmo snapshot, mesmo botão):
  // a escolha do 1º sacador no celular não viajava (o campo saía de `serveOrder`,
  // que na tela do 1º sacador está vazia), e o "Fechar" do relógio só mexia em
  // estado LOCAL — a ponte não tinha intenção de encerrar, então a ordem não tinha
  // por onde chegar ao celular e o relógio ficava preso na tela de resultado.
  'tests/relogio-sacador-e-encerrar.test.js',
  // AMISTOSO É PARTIDA. O índice do letzplay enumera partidas avulsas
  // (`matchable_type: "User"`, card sem link de competição) e o extrator as descartava —
  // o acervo ficava devendo um id PARA SEMPRE, a barra parava em 98% e o verde virava
  // violeta. Junto: "concluí" virou verificação contra o índice, não impressão de página.
  'tests/lz-amistoso-fecha-a-conta.test.js',
  'tests/lz-posicao-de-grupo-nao-e-podio.test.js',
  'tests/lz-colocacao-final.test.js',
  'tests/duplas-mistas-consistencia.test.js',
  'tests/lz-contador-nunca-abaixo-do-acervo.test.js',
  'tests/volta-da-ficha-pro-torneio.test.js',
  // O Salvar da Análise fica cinza + "Salvando…" até o trabalho terminar, nos DOIS botões
  // (o da matriz não recebia nada), e repintar no meio do save não apaga o feedback.
  'tests/analise-botao-salvando.test.js',
  // "Juliana Dal+Sasso" — o `+` do form-encoding da Apple chegava GRAVADO no banco
  // (e no displayName_lower, quebrando a busca); e a faixa do slider morava em 4
  // lugares e 2 unidades, fazendo o mesmo teto ser lido ora como 130%, ora 169%.
  // O splash só sai quando os dados carregaram — o teto por tempo revelava tela vazia
  // e o app travava ao primeiro toque. v1.8.12.
  'tests/boot-libera-quando-carregou.test.js',
  // O PWA abre sem tela branca: o topo do sw.js não pode depender da rede (era
  // importScripts do Firebase por outra origem, bloqueando TODO fetch) e o shell
  // sai do cache sem esperar round-trip. Roda o sw.js de verdade. v1.8.35.
  'tests/sw-abre-sem-tela-branca.test.js',
  // Entrar na lista de espera passa pelo SERVIDOR (enrollParticipant), nunca por
  // saveTournament do doc inteiro — incidente da Mariana no Confra, 12/ago. v1.8.36.
  'tests/inscricao-na-fila-passa-pelo-servidor.test.js',
  // v1.8.40 — a leva do login/inscrição (13/ago/2026):
  // "inscrições abertas" é UMA regra (paridade cliente×servidor por matriz; era o
  // bloqueio indevido de Liga aberta pré-sorteio com prazo vencido)
  'tests/inscricao-aberta-uma-regra.test.js',
  'tests/inscricao-janela-programada.test.js',
  // o resultado da inscrição tem UM leitor — waitlisted/closed/dupSuspect nunca mais mudos
  'tests/inscricao-outcomes-um-leitor.test.js',
  // modal com Google/Apple no topo + "último usado" + linking sem API morta +
  // corrida do resgate fechada + hint precoce + pedido de celular
  'tests/login-um-caminho-so.test.js',
  // e-mail de consolidação da conta (assinatura anti-spam, conteúdo, gatilho, backfill)
  'functions/test-account-email-core.js',
  // Eventos enviados ao Sentry passam por uma barreira que remove payloads e identificadores.
  'tests/sentry-privacy-filter.test.js',
  // Uma reentrega das filas de e-mail usa o mesmo documento de outbox: após
  // criar a mensagem, falhar ao marcar a pendência como sent não dobra o envio.
  'tests/pending-email-outbox-idempotent.test.js',
  'tests/notification-outbox-index.test.js',
  // O "Entrar" da landing responde ao PRIMEIRO toque mesmo com o JS ainda na rede —
  // era isso que ficava mudo logo depois de uma atualização (cache zerado). v1.8.37.
  'tests/entrar-nunca-fica-mudo.test.js',
  // Nome de 1 token: sugere sobrenome no perfil e vira sinal de duplicata quando o
  // token é RARO e não é sobrenome. Trava a paridade cliente×servidor. v1.8.38.
  'tests/sobrenome-e-raridade.test.js',
  // Script que chega TRUNCADO (medido no Sentry: EOF no meio de um arquivo íntegro no
  // servidor) limpa cache, tira o SW e recarrega uma vez. v1.8.39.
  'tests/js-truncado-se-conserta.test.js',
  'tests/nome-e-escala-sem-lixo.test.js',
  // Exclusão de conta manda comprovante (titular + dono, CC barthlabs) por gatilho —
  // qualquer origem, inclusive script de admin e console. Trava o caso que dói:
  // FUSÃO não é exclusão (o cleanupAbandonedAuth apaga o doc do merge-ghost 7 dias
  // depois, e quem uniu contas não pode receber "sua conta foi excluída").
  'functions/test-account-deletion-email-core.js',
  // O ✅ Confirmar tem que CHEGAR na tela de quem pode homologar. Incidente do "jogo 74"
  // (Confra, 17/ago): no Rei/Rainha as duplas rodam, então quando as duas pessoas ativas
  // do grupo caem no MESMO time não sobra ninguém do lado adversário pra aprovar — e o
  // organizador não tinha botão, só "Editar". Junto disso, o gate de re-render lia
  // `score1/score2` (campo inexistente) e ignorava `pendingResult`, então a proposta
  // chegava pela rede sem acordar a tela de quem já estava olhando. v1.9.21.
  'tests/confirmar-placar-chega-na-tela.test.js',
  // A fusão NÃO apaga a conta absorvida — deixa uma LÁPIDE (mergedInto) com o MESMO
  // telefone/e-mail/nome do sobrevivente. Das 36 buscas amplas em users/, 30 pegavam
  // `snap.docs[0]` sem olhar isso: transferir organização, convidar co-organizador, avisar e
  // casar conta no login podiam AGIR SOBRE O UID MORTO. Guarda os dois lados: o resolvedor
  // único (corrente, ciclo, órfã, colapso lápide+vivo) e o INVARIANTE de que nenhuma busca
  // nova escapa da porta. v1.9.33.
  'tests/lapide-nunca-vence-a-conta-viva.test.js',
  // A MESMA regra, do lado do SERVIDOR — que a do cliente não alcança. Quem manda o
  // comunicado do organizador, quem resolve o login por e-mail/telefone vinculado e quem
  // escolhe o alvo da prova de fusão são Cloud Functions. 4 buscas agiam sobre o uid morto,
  // e 2 caminhadores de corrente escritos à mão SAÍAM COM A LÁPIDE além do 5º salto (o
  // resolveMergedLogin chegava a emitir custom token com ela). A varredura aqui é mais
  // ampla que a do cliente de propósito: pega campo DINÂMICO (`where(t.f, ...)`), que no
  // servidor é a forma comum e a regex de literais não veria.
  'tests/user-vivo-no-servidor.test.js',
  // "Jogador sem perfil (XXXX)" ocupando o lugar de gente que TEM perfil: o rótulo neutro é
  // truthy e vencia fonte boa (folga com nome gravado) no cache frio, e ainda ia CONGELADO
  // pro HTML — sem [data-uid-name] o hidratador não tinha o que curar e o repaint morre no
  // gate de assinatura do detalhe. Medido no doc real do Confra: 7 chips na tela + 142 de
  // 142 linhas da classificação geral.
  'tests/rotulo-orfao-nao-vence-o-nome.test.js',
  // a dashboard piscando PRETO depois de carregada: o gate por assinatura estava sempre
  // aberto porque o lado que CARIMBA e o lado que COMPARA usavam formatos diferentes —
  // re-render a cada snapshot, sem nem passar pelo debounce.
  'tests/dashboard-nao-repinta-sozinha.test.js',
  'tests/transicao-nao-bloqueia-cliques.test.js',
  // de onde sai a LETRA (medalha, nome da competição como reserva) e o "+" de quem está
  // no pódio do ranking da própria categoria — a regra por fração era inerte sem o
  // tamanho do campo, que o footprint não traz.
  'tests/categoria-letra-fontes.test.js',
  // 🔴 "Ao vivo agora": quando a vitrine existe, em que ordem, quem é convidado a
  // assistir — e a trava estrutural de que quem assiste NÃO escreve no placar alheio.
  'tests/ao-vivo-agora.test.js',
  'tests/live-match-card.test.js',
  // a chave pinta em DUAS tacadas (topo agora, corpo no quadro seguinte). O risco da
  // técnica é entregar meia tela — este teste guarda a rede dupla de agendamento (rAF
  // NÃO dispara em aba de fundo), a ordem dos blocos e que o filtro só roda no fim.
  // as dicas voltaram a aparecer (1.9.41) e trouxeram junto dois defeitos que estavam
  // escondidos: medir layout a cada evento de scroll (trava a rolagem) e o balão
  // engolindo o toque mirado no card (o "triplo clique").
  // a resposta ao toque no card de torneio nasceu na 1.9.46 DENTRO do handler da
  // dashboard — e a LISTA de torneios, que tinha cópia própria da navegação, ficou sem
  // feedback nenhum. Guarda a PORTA ÚNICA (todo card abre por `_openTournamentCard`) e
  // o realce `:active`, que é o único que responde sem depender de JS rodar.
  'tests/card-de-torneio-responde-ao-toque.test.js',
  'tests/navegacao-preserva-tela-na-troca.test.js',
  // MEDIDO nos docs de produção: logo+capa em base64 são 62% do peso dos torneios (num
  // doc, 305 KB de 311). Como o save mandava o objeto inteiro, um placar de ~50 bytes
  // reenviava ~147 KB de imagem e devolvia isso a cada listener. Trava que imagem só
  // viaja quando é ELA que mudou — e que `merge:true` continua, pois é ele que faz
  // omitir ≠ apagar.
  'tests/imagem-nao-viaja-com-placar.test.js',
  // a mesma base64 que pesava na ESCRITA pesava no RENDER: o card a concatenava dentro
  // do HTML (até ~100 KB por card), e o parser mastigava isso na thread principal.
  // Trava que a imagem é pintada DEPOIS do card, do dado já em memória.
  'tests/imagem-do-torneio-fora-do-html.test.js',
  // a Sônia confirmou placar pela notificação, o app disse confirmado e no torneio o jogo
  // seguia PENDENTE: o toast de sucesso saía ANTES da gravação, e a persistência era uma
  // promessa sem `.catch` — a rejeição virava unhandled e sumia. Trava que o aviso é
  // CONSEQUÊNCIA da gravação, nos dois caminhos (commitTournamentTx e _closeRound).
  'tests/aprovar-placar-nao-mente.test.js',
  // print do dono: 'Toninho' BRANCO (= sem time) ocupando a coluna do time 2. Eram TRES
  // definicoes de 'duplas formadas' discordando, e o `else` da divisao adotava quem nao
  // tinha time. Jogador com team undefined e filtrado pra fora dos DOIS times e some do
  // p1Name/p2Name — vira placar creditado errado. Agora: 2x2 ou nao formou.
  'tests/dupla-casual-nao-perde-jogador.test.js',
  'tests/formacao-de-duplas-casual.test.js',
  'tests/iniciar-torneio-nao-sobrescreve-placar.test.js',
  'tests/reparo-chave-nao-sobrescreve-placar.test.js',
  'tests/substituicao-wo-nao-sobrescreve-placar.test.js',
  'tests/rodada-extra-nao-duplica-nem-sobrescreve.test.js',
  'tests/fechar-rodada-liga-nao-duplica-nem-sobrescreve.test.js',
  // L3.P1: troféus e backfill liam host/guest inexistentes e zeravam as
  // estatísticas. O núcleo usa playerUids/players/result, igual ao banco real.
  'tests/casual-stats-canonicos.test.js',
  // Backfill de torneios: a participação classificatória nasce das fases canônicas;
  // o rótulo histórico de formato só é fallback para documento sem `phases`.
  'tests/backfill-stats-phases.test.js',
  // a MESMA bola de 'Carregando' era pedida em 5 tamanhos (4.5/4/3/2.4/2.2rem) e pulava
  // de tamanho a cada troca de tela. O tamanho passa a ser imposto NA FONTE; o que varia
  // por tela e a CAIXA (minHeight). A versao inline e excecao (e uma linha, nao uma tela).
  'tests/carregando-tem-um-tamanho-so.test.js',
  // replay 'passava atras da tela'. NAO era z-index (100060 e o maior do app): quem esta
  // em tela cheia faz o navegador desenhar SO a subarvore dele — o replay, pendurado no
  // body, ficava FORA do escopo desenhado. Desde a 1.9.60 o arquivo guarda o INVARIANTE
  // (nao pode existir uma segunda tela de replay pendurada as cegas) e nao o mecanismo,
  // porque a causa sumiu: o replay virou o proprio placar ao vivo.
  'tests/replay-aparece-em-tela-cheia.test.js',
  // O REPLAY E O PLACAR AO VIVO — mesma tela, mesmo motor, pontos vindos do diario
  // gravado em vez do dedo. Ate a 1.9.59 era uma tela PARALELA que redesenhava o placar
  // e tinha que ADIVINHAR quando um game virava; foi essa duplicacao que produziu o bug
  // daquela versao. Sobe o bracket-ui.js REAL num Chromium, JOGA uma partida, deixa o app
  // gravar o registro e REPRODUZ: o placar tem que sair identico e nada pode ser gravado
  // (`_saveResult` sai na 1a linha — e o que protege `_resultSaved`/`_liveRecId` do
  // auto-save de fim de partida).
  'tests/replay-e-o-placar-ao-vivo.test.js',
  // o convite IMPRESSO desenhava as lojas como TEXTO com glifo ('▶ Google Play'), imitando
  // a marca — o dono viu impresso e chamou de ridiculo. Trava o selo OFICIAL (imagem, com
  // fallback pro texto) e que a Play so entra quando a ficha dela sair do 404.
  'tests/convite-usa-selo-oficial-da-loja.test.js',
  // Cobrança DIÁRIA de celular no perfil (Confra): quem tem celular NUNCA recebe, lápide
  // resolve pra conta viva, a LEVA fica gravada (sem isso "quantos atenderam" é
  // incalculável — foi o buraco do envio manual de 18/ago) e a rotina NASCE em ensaio.
  'functions/test-phone-nudge-core.js',
  // O bundle EMBARCADO nunca sai de uma leva anterior. `npx cap sync` puro só COPIA o
  // www/ que já existir — quem MONTA é o build-www.js, dentro do `npm run cap:sync`. Os
  // DOIS scripts de release chamavam o errado, com fallback que engolia a falha. Medido
  // em 19/ago/2026: o www/ nem existia e o embarcado estava sem o toggle .pf-switch da
  // 1.9.69 — o "ovo" voltaria pro TestFlight pela 2a vez, e `git status` limpo não
  // denuncia (os embarcados são gerados). Roda a trava contra árvores de mentira e cobra
  // que os dois scripts chamem a MESMA — a duplicação foi a causa, então é ela o alvo.
  'tests/embarcado-nao-sai-velho.test.js',
  // O splash do index.html ainda divergia do corpo único em 3 medidas (logo 208×156 vs
  // 152×114, wordmark 1.8 vs 1.2rem, texto 1.17rem/800 ABAIXO da barra vs 0.88rem/600
  // entre a bola e a barra) — e a escala da raiz (--ui-scale 1.3) só entrava DEPOIS do
  // splash nascer, então tudo que é rem pulava ~30% na abertura. Era o "mesmos elementos
  // em tamanhos diferentes que se alternam". O teste LÊ as medidas do corpo único e da
  // escala no store.js e cobra as MESMAS no index.html: mexeu num lado sem o outro, quebra.
  'tests/carregando-geometria-canonica.test.js',
  // "Você está aqui?" perguntava TODA abertura no local preferido: o único guard era
  // sessionStorage, que morre quando o app nativo fecha. Agora "Agora não" grava um
  // silêncio de 4h em localStorage (por uid+local). Roda o presence-geo.js real num
  // sandbox e reproduz o ciclo abrir→não→fechar→reabrir.
  'tests/geo-pergunta-silencia-4h.test.js',
  // Travadas de ~1,2s repetidas medidas no APARELHO (78): o listener de torneios
  // pagava doc.data() de TODOS os docs + JSON.stringify do cache a CADA eco.
  // Trava o reuso incremental (docChanges), o cache com debounce+flush e o nome
  // do trecho na telemetria.
  'tests/eco-de-snapshot-nao-trava-a-thread.test.js',
  // O "trem" das builds 78-81 (scroll morto, chave cortada, toque sem feedback):
  // era LAYOUT THRASHING no ajuste de nome — escrever fontSize e ler scrollWidth
  // por elemento, num laço de até 200 passos, a cada render e durante o scroll.
  // Trava o lote em fases + busca binária (mesmo resultado visual, 75% menos).
  'tests/ajuste-de-nome-nao-trava-a-thread.test.js',
  // Sentry WEB-83: card de Folga em renderMatchCard usava `t` ANTES do `const t`
  // (TDZ desde a 4.0.84, 30/jun) e derrubava a tela da fase de grupos. Roda o
  // bracket.js REAL no harness de render e trava também o padrão (nenhuma função
  // pode usar `t` antes do próprio `const t =`).
  'tests/card-de-folga-nao-derruba-a-tela.test.js',
  // 1.9.89 — o convite de rolagem (seta amarela) sobe COLADO no dedo e esmaece
  // no topo. A versão anterior trocava de âncora no meio do caminho e pulava;
  // o conserto não é transição, é a posição ser função contínua da rolagem.
  // Trava também a geometria da seta (haste = 62,5% da base — a 81% ela vira
  // CASINHA quando aponta pra cima) e as duas etapas do convite de perfil.
  'tests/convite-de-rolagem-sobe-sem-pular.test.js',
  // 1.9.90 — do relatório do APARELHO do dono (Sentry, release 1.9.89): a chave
  // parou de ser pintada em fatias (era o "entra e scrollando corta", 3ª volta do
  // mesmo sintoma), o brilho que ensina virou finito (o gravador pegou o
  // btnCtaShine vivo numa travada de 533ms) e o perfilador passou a NOMEAR o
  // observer que segurou a thread (o relatório vinha "Mu:?=852ms").
  'tests/tela-nunca-entregue-pela-metade.test.js',
  // 1.9.103 — a tela branca ao desbloquear (guarda de update que faltava no
  // pageshow/focus) e o realce do toque que sobrevive a thread presa
  // (-webkit-tap-highlight-color, desenhado pelo SISTEMA). Mais a borda no
  // quadro que a seta aponta.
  'tests/resume-nao-recarrega-e-toque-tem-realce.test.js',
  // 1.9.112 — a cor do placar na chave, ditada pelo dono: tarja responde "ja esta
  // confirmado?" (verde/ambar/cinza) e o NUMERO responde "quem ganhou?"
  // (verde/vermelho). Antes as duas perguntas dividiam a mesma cor.
  'tests/cor-do-placar-na-chave.test.js',
  // A 1.9.112 travou a REGRA de cor (tarja=estado, número=quem ganhou) e mesmo assim a
  // dashboard mostrou 1 × 6 com os DOIS números vermelhos: faltava travar o degrau de
  // baixo — DESCOBRIR quem venceu quando o `winner` gravado (string de nomes) não bate
  // mais com o slot. Varre os torneios REAIS: 3 jogos da Confra estão assim.
  'tests/quem-venceu-e-uma-regra-so.test.js',
  // O motor ao vivo IGNORAVA a escolha 5-5/6-6 (gatilho `g-1` cravado) e "prorrogar" nem
  // existia no formato do torneio — o motor lia `scoring.tieRule` e ninguém escrevia.
  'tests/empate-do-set-e-do-organizador.test.js',
  // 2.1: o gatilho do empate vive na seção de FORMATO, por fase, e em lugar nenhum mais.
  'tests/empate-do-set-vive-no-formato.test.js',
  // 2.1: o contato registrado pelo organizador aceita qualquer país (DDI + máscara).
  'tests/contato-do-organizador-tem-ddi.test.js',
  // 2.1: o aviso de conta duplicada nomeia o canal e o "Sim" JÁ dispara a prova.
  'tests/duplicata-nomeia-o-canal.test.js',
  // O dono apareceu nos DOIS times da mesma partida casual. A sala guarda quem está nela em
  // TRÊS listas que dessincronizam, e o guarda de "já entrei?" olhava só uma.
  'tests/casual-mesma-pessoa-um-slot-so.test.js',
  'tests/casual-series-core.test.js',
  'tests/casual-link-core.test.js',
  'tests/casual-voltar-sala-encerrada.test.js',
  'tests/casual-account-merge.test.js',
  // 1.9.113 — o icone do jogador saia como circulo mudo e igual pra todos: ele
  // nasce do NOME, e quem tem uid com perfil nao resolvido nasce sem nome (1.7.79).
  // A hidratacao trocava o texto e deixava o icone pra tras.
  'tests/icone-do-jogador-hidrata-com-o-nome.test.js',
  // O MESMO defeito, terceira encarnação: os cards de ORGANIZAÇÃO desenhavam nome e foto
  // congelados no render. Com o perfil ainda não resolvido o nome nasce vazio, o avatar
  // semeado por nome vazio vira o MESMO círculo mudo pra todo mundo, e nada cura depois.
  // A cura já existia (_hydrateUidNames); faltava cada tela LEMBRAR de emitir o marcador.
  // Agora há um PONTO ÚNICO (_personAvatarHtml/_personNameHtml) e este teste cobra que os
  // cards de pessoa passem por ele — pra não existir um quarto lugar.
  'tests/pessoa-na-tela-hidrata.test.js',
  'tests/card-organizador-nao-corta-nome.test.js',
  'tests/cabecalho-sorteio-sem-vazamento.test.js',
  'tests/organizacao-genero-por-categoria.test.js',
  // E o INVENTÁRIO fechado: todo ponto que semeia avatar pelo NOME está declarado, com o
  // que é. Ponto novo fora da lista reprova — quem acrescentar decide na hora se aquilo é
  // gente com uid (ponto único) ou não é (declara o motivo). É o que impede o quarto lugar.
  // A dívida PENDENTE sai impressa a cada rodada, em vez de viver na cabeça de alguém.
  'tests/avatar-por-nome-e-inventario-fechado.test.js',
  // Botões da MESMA LINHA: mesma altura (a do mais alto), mesmo topo, mesma base. O
  // "Aplicar W.O." saía deslocado no cabeçalho do card porque um `class=` DUPLICADO
  // derrubava a classe que trazia o `display:flex` — o parser fica com o primeiro
  // `class` e joga o segundo fora, calado. Em bloco os .btn se alinham pela BASE do
  // texto e o de 2 linhas sobe. Mede com o CSS real num Chromium.
  'tests/botoes-da-linha-tem-a-mesma-altura.test.js',
  // Botão vertical sticky (Fase anterior / Mostrar ocultas) não pode grudar em px cravado:
  // o que fica colado no topo é topbar+dropdown+back-header+barra de busca, e com 112px
  // fixo metade do botão ficava POR BAIXO da barra — o dono lia só "Fase a". A fonte única
  // é --scroll-anchor (store.js/_reflowChrome), a mesma que os cards já usam.
  'tests/botao-vertical-nao-some-atras-da-barra.test.js',
  // Melhor de 3 / melhor de 5 no card: uma COLUNA por set, com o rótulo (Set 1 · Set 2 ·
  // Super Tie-Break (10)) em cima do box. O Confirmar fecha O SET enquanto ninguém chega a
  // setsToWin — e set parcial NÃO grava vencedor, senão a classificação passa a contar um
  // jogo em andamento. Mede a régua, a decisão, o que o parcial grava e a TELA.
  'tests/placar-por-sets-no-card.test.js',
  // O placar lançado na chave NÃO move a chave de lugar (a rolagem horizontal sobrevive ao
  // re-render, nos DOIS desenhos de chave), o Simular fase (dev) joga o formato da FASE
  // (melhor de 3/5 e super tie-break, não um set solto), a aprovação roda igual à de 1 set —
  // com os rótulos das colunas no placar pendente — e o tie-break/STB avisa "dif 2 pts"
  // ANTES, cobrando a margem que anunciou.
  'tests/placar-na-chave-nao-pula.test.js',
  // O card de jogo é canônico em TODO lugar (chave, Novidades, Seus Últimos Resultados):
  // os dois desenhos legítimos leem a MESMA régua de números (_cardNomeGeo) e a mesma caixa
  // invisível do nome. Trava a violação mais grave que existia: a dashboard CORTAVA o nome
  // com reticências, com foto e fonte cravadas no próprio arquivo.
  'tests/card-de-jogo-e-canonico-em-todo-lugar.test.js',


  // Presença é sinal POSITIVO e PERECÍVEL: caduca em 24h, em todo o programa. A validade
  // mora na LEITURA (_idMapGet + _presencaViva), nunca numa varredura que apaga — varredura
  // que não rodou mente. `absent` NÃO caduca: é W.O., não presença.
  'tests/presenca-caduca-em-24h.test.js',
  // O uid não some do slot. O nome VELHO vive no elenco do grupo ao lado do uid certo, e
  // _buildNameToUid lia só os inscritos (que o save stripa) — daí linha 'name:', uid null no
  // slot e nome congelado no card pra sempre. Cura nos dois lados, na leitura.
  'tests/uid-do-slot-nao-some.test.js',
  // O DEGRAU DE BAIXO do mesmo problema: e quando não há uid nenhum a recuperar? Medido
  // nos 28 torneios reais — 267 slots de gente, 39 (14,6%) sem uid completo. A leitura
  // intuitiva ("doc legado, de antes de o sorteio gravar uid") está ERRADA: os 86 nomes
  // desses slots são gente SEM CONTA (inscrição com `uid: ""` gravado), 0 recuperáveis —
  // backfill nome→uid escreveria zero, e casar por nome é o que o cânone proíbe. Então o
  // que se guarda NÃO é a contagem (sobe legitimamente com todo torneio de jogador
  // fictício) e sim o invariante: slot sem uid ⇒ todo nome nele é de alguém sem conta.
  // Alguém COM conta ali = nome congelado que nunca mais atualiza.
  'tests/slot-sem-uid-e-gente-sem-conta.test.js',
  // A MESMA armadilha do `class=` duplicado, um card acima: o span do NOME no card da
  // chave nascia `class="sp-name-fit" … class="sp-mc-nm"` e o parser jogava o segundo
  // fora — `.sp-mc-nm` (peso 600, nowrap, inline-flex) NUNCA valeu ali. Juntar as duas
  // classes mexe no MESMO span que o auto-fit mede, então a cura é MEDIDA: Chromium com
  // o CSS real e o `_fitNames` real do store.js, claro e escuro, 390/768/1280 — e a
  // fronteira do corte não pode se mover.
  'tests/nome-do-card-da-chave-nao-perde-a-classe.test.js',
  'tests/card-da-chave-ocupa-tela-mobile.test.js',
  'tests/coluna-da-chave-comporta-tres-sets.test.js',
  'tests/arraste-de-vaga-so-existe-com-vaga.test.js',
  'tests/formato-sobe-e-linha-do-tempo-desce-no-card.test.js',
  // O `functions-autodraw/vendor/` é cópia de js/views/* que só o PREDEPLOY re-sincroniza —
  // e 52 suítes carregam o servidor por draw-core.js, que dá require() na CÓPIA. Vendor
  // velho = suíte verde sobre código que o servidor não tem: mexi em identity-core/
  // bracket-logic/bracket-ui, `npm test` deu 435/435, e o deploy (que sincroniza o vendor)
  // quebrou 12 suítes NA HORA. Medido no histórico: 57% dos commits tinham vendor velho.
  // Quem barra é `scripts/check-vendor-fresh.js`, ANTES desta lista (package.json). Este
  // teste guarda as duas metades: a trava está ligada e o vendor daqui está em dia, e ela
  // detecta de verdade (sandbox com o script REAL, não réplica).
  // A memória local só acelera a conexão; nenhuma lista, jogo, W.O., presença, placar,
  // perfil, aviso ou descoberta é tratado como atual antes da confirmação remota. Fecha o
  // inventário de ouvintes e as leituras de recuperação com `source: 'server'`.
  'tests/estado-operacional-confirmado-pelo-servidor.test.js',
  'tests/vendor-do-autodraw-nao-fica-velho.test.js',
];

/* ═══ EXECUÇÃO EM PARALELO (2.1.99) ══════════════════════════════════════════════
 *
 * Ordem do dono (02/set/2026): _"faz a paralelizacao"_ — medido no mesmo dia: as 563
 * suítes em SÉRIE levam ~7min numa máquina de 14 núcleos usando 1, e o deploy roda a
 * suíte DUAS vezes (preflight + hosting.predeploy), o que fazia 15min de publicação.
 *
 * ⛔ NÃO É "roda tudo junto". Três grupos, e a razão de cada um está medida:
 *
 *   1. EXCLUSIVAS — rodam SOZINHAS, uma de cada vez, nada mais na máquina.
 *      Elas CORROMPEM arquivo do repo de propósito (pra provar que a trava acusa) e
 *      restauram no fim. `js/store.js` e `index.html` são lidos por dezenas de outras
 *      suítes: em paralelo, essas outras leriam o arquivo quebrado e falhariam ao acaso.
 *      Um gate intermitente é PIOR que um gate lento — ele ensina a ignorar vermelho.
 *
 *   2. PESADAS — sobem Chromium. Não corrompem nada, mas cada uma é um navegador
 *      inteiro; soltar 8 de uma vez faz a máquina paginar e as MEDIÇÕES de layout (que
 *      é o que essas suítes provam) ficarem ruidosas. Pool curto, de propósito.
 *
 *   3. O RESTO — pool cheio.
 *
 * ⚠️ A LISTA DE EXCLUSIVAS NÃO SE MANTÉM SOZINHA. Quem escrever uma suíte nova que mexe
 * em arquivo do repo e esquecer de listá-la aqui cria exatamente o gate intermitente que
 * este desenho evita. Por isso existe `tests/o-runner-paralelo-nao-mistura.test.js`, que
 * VARRE as suítes atrás de escrita em caminho derivado do repo e falha se achar alguma
 * fora desta lista. A rede E a busca — construir só a rede já falhou aqui antes.
 *
 * Escape: SP_TEST_JOBS=1 volta ao serial puro (para depurar uma suíte suspeita de
 * depender de vizinhança). SP_TEST_JOBS=<n> fixa o paralelismo.
 */
const os = require('os');
const { spawn, execFileSync } = require('child_process');

/* (1a) MEXEM EM ARQUIVO DO REPO — corrompem de propósito e restauram. Quem ler o mesmo
 *      arquivo ao mesmo tempo falha ao acaso. Cada linha diz o que ela corrompe. */
const MEXEM_NO_REPO = [
  'tests/operation-regional-sync.test.js',            // cria binários e estado falsos em tmp; runner detecta writeFileSync
  'tests/operation-gate-check-live.test.js',           // cria binários e candidato falsos em tmp
  'tests/build-www-deterministico.test.js',           // cria/remova o manifesto regional de fixture
  'tests/ext-version-single-source.test.js',            // reescreve js/store.js e extension/content.js
  'tests/trava-de-cache-buster-nao-fica-vazia.test.js', // reescreve index.html
  'tests/central-source-digest.test.js', // recalcula/manipula manifestos versionados no repo
  'tests/gate-amizade-detecta-alias.test.js',           // cria js/views/__sonda-gate-amizade.js
  'tests/rules-mudou-tem-de-ser-testada.test.js',       // mexe em .rules-testadas (controle)
];
/* (1b) PRENDEM PORTA FIXA DE EMULADOR (8080/8097/8098/8099). Duas instâncias do
 *      Firestore Emulator NÃO coexistem na mesma porta, e estas duas sobem a sua: a
 *      segunda a começar morre com "Port 8097 is not open", sem provar nada.
 *
 * ⚠️ COMO EU CHEGUEI AQUI, porque a 1ª explicação estava ERRADA: na primeira execução
 *      paralela as duas caíram e eu atribuí a disputa de CPU ("a prova de corrida precisa
 *      de máquina livre"). Pus as duas em série — e elas CONTINUARAM caindo, rodando
 *      sozinhas e primeiro. O log dizia outra coisa: a porta 8097 estava ocupada por um
 *      emulador ÓRFÃO de 12min, sobra de um deploy que eu havia matado no meio. Morto o
 *      órfão, a suíte passou (31 asserções) na hora.
 *      Fica registrado porque a lição não é sobre esta lista: é que "falhou junto com a
 *      mudança" não prova que a mudança causou. O log dizia; eu é que não tinha lido.
 *
 * ⛔ Se estas duas voltarem a falhar com "Port ... is not open", procure emulador órfão
 *      (`lsof -ti :8097`) antes de suspeitar do paralelismo. */
const PRENDEM_PORTA = [
  'tests/tournament-regulation-emulator.test.js',
  // A porta dinâmica do Firestore não isola o hub/logging compartilhado do CLI.
  'tests/universal-phase-grid-emulator.test.js',
  'tests/canonical-draw-balance-emulator.test.js',
  'tests/category-rotation-sliders-emulator.test.js',
  'tests/group-category-config-emulator.test.js',
  'tests/end-court-remaining-emulator.test.js',
  'tests/rules-e20-old-web-compat.test.js', // Firestore 8199; web 2.5.83 contra as Rules novas
  'tests/migrar-uid-jogos-e05.test.js', // Firestore Emulator e transação CAS E05
  'tests/e29-ordem-confra.test.js', // inicia Firestore Emulator para CAS do lote E29
  'tests/e08-fase14-emulator.test.js', // E08: 14 jogos, CAS e rollback no Firestore Emulator
  'tests/storage-payment-proof.test.js',         // Firestore + Storage nas portas 8130/9198
  'tests/rules-tournament-billing.test.js',       // Firestore 8125; o hub compartilhado falhou sob carga paralela na CI
  'tests/result-history-visibility-parity.test.js', // Firestore 8134; paridade de autorização da 3.2.8
  'tests/result-history-page-emulator.test.js', // Firestore em porta dinâmica; consulta Admin da 3.2.8
  'tests/e12-duplas-emulator.test.js',      // Firestore em porta dinâmica; partilha hub/logging do Firebase CLI
  'tests/e12-pedido-dupla-emulator.test.js', // mesma contenção do hub/logging
  'tests/e12-pair-rules.test.js',            // Rules em emulador próprio; serializar com as duas acima
  'tests/e13-atribuicao-emulator.test.js',   // E13: transação canônica e hub do Firebase CLI
  'tests/e13-atribuicao-legado-emulator.test.js', // E13: writer legado e hub do Firebase CLI
  'tests/e14-category-emulator.test.js', // E14: configuração e exclusão canônica no Firestore
  'tests/e15-late-emulator.test.js', // E15: promoção e escrita física no emulador
  'tests/e15-late-rules.test.js', // E15: cliente antigo não escreve lista de espera
  'tests/e16-contrato-transversal-emulator.test.js', // E16: concorrência entre comandos canônicos
  'tests/operation-control-transaction.test.js',
  'tests/l7-creation-replay-emulator.test.js',
  'tests/decisao-do-tardio-na-folga-emulador.test.js',   // sobe o próprio emulador do Firestore
  'tests/tardio-entra-em-torneio-dividido.test.js',      // idem
  'tests/torneio-nasce-dividido.test.js',               // idem
  // Consulta a subcoleção real pelo índice automático; sobe o Firestore na porta 8080.
  'functions/test-canonical-registration-query-emu.js',
  'functions-autodraw/test-corrida-slot-emu.js',   // corrida real no Firestore Emulator
  'tests/deploy-liga-firebase-admin.test.js',      // roda a corrida acima dentro da cópia extraída
  // Abre dois emuladores em sequência; sob carga paralela o Firebase CLI pode esperar
  // sem devolver controle, portanto precisa da mesma exclusividade dos demais emuladores.
  'tests/rules-contencao-avanco-de-fase.test.js',
  'tests/rules-letzplayscan-nao-e-proprio.test.js',
  'tests/draw-checkpoint-emulator.test.js', // Firestore + hub/logging do Firebase CLI
  'tests/draw-checkpoint-rules.test.js', // sobe outro emulador do Firestore; manter serial
  /* Sobem Firestore + Auth nas portas do firebase.sandbox.json (8093/9092) e carregam as
   * Cloud Functions de verdade. Duas delas ao mesmo tempo disputam a MESMA porta — medido em
   * 14/set/2026: passavam sozinhas e caíam na bateria, sem defeito nenhum. */
  'tests/fusao-e-volta-no-emulador.test.js',
  'tests/celular-do-casal-no-emulador.test.js',
  'tests/manual-claim-link-emulator.test.js', // mesmas portas 8093/9092 e Functions 5011
  'tests/placeholder-category-batch-emulator.test.js', // partilha o hub do Firebase CLI
  'tests/criteria-signature-update-emulator.test.js', // Firestore real emulado e hub compartilhado
  'tests/official-group-slot-emulator.test.js', // mesmas portas 8093/9092 e Functions 5011
  'tests/organizer-distribution-emulator.test.js', // codebase autodraw: portas 8080/9099/5001
];
// Esta medição move o scroll durante repinturas assíncronas. Sob três instâncias
// de Chromium concorrentes, já retornou scrollY=0 e deixou a trava pendente;
// isolada, a mesma suíte passou. Execute-a sem disputa de navegador.
const EXCLUSIVAS = new Set(MEXEM_NO_REPO.concat(PRENDEM_PORTA, [
  'tests/inscritos-em-fatias.test.js',
  // Geometria/ação em Chromium: passaram isoladas e oscilaram sob o pool paralelo.
  'tests/ancora-entrada-jogo.test.js',
  'tests/bracket-detail-tab-order.test.js',
  'tests/organizer-distribution-grid.test.js',
  'tests/custom-scoring-options-browser.test.js'
]));

// (2) sobem Chromium — pool curto para as medições de layout não ficarem ruidosas.
const PESADAS = new Set(SUITES.filter((rel) => {
  try { return /puppeteer|playwright|chromium/.test(require('fs').readFileSync(path.join(ROOT, rel), 'utf8')); }
  catch (e) { return false; }
}));

const CPUS = os.cpus().length || 4;
const JOBS_ENV = parseInt(process.env.SP_TEST_JOBS, 10);
const JOBS = (JOBS_ENV >= 1) ? JOBS_ENV : Math.max(1, Math.min(8, CPUS - 2));
const JOBS_PESADAS = Math.max(1, Math.min(3, JOBS));
// Uma suíte filha que perde o processo de emulador/Chromium pode ficar sem evento `close`.
// ⛔ TESTE QUE SOME NÃO PODE SEGURAR A PUBLICAÇÃO PARA SEMPRE: falhar com diagnóstico é
// mais seguro que deixar o deploy pendurado sem decidir nada. O prazo é deliberadamente
// generoso (4 min por suíte) e pode ser ampliado só para diagnóstico via ambiente.
const SUITE_TIMEOUT_MS = Math.max(60000, parseInt(process.env.SP_SUITE_TIMEOUT_MS, 10) || 240000);

const failed = [];
const t0 = Date.now();

// Um hook de git exporta variáveis locais do próprio checkout. Suítes que criam
// repositórios descartáveis devem descobrir o .git delas, não o do hook pai.
// A limpeza é só para os filhos; o runner e as demais variáveis ficam intactos.
const ambienteFilho = Object.assign({}, process.env);
const gitLocalFallback = [
  'GIT_DIR', 'GIT_WORK_TREE', 'GIT_QUARANTINE_PATH', 'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR'
];
let gitLocalVars = [];
try {
  gitLocalVars = execFileSync('git', ['rev-parse', '--local-env-vars'], {
    cwd: ROOT, encoding: 'utf8', timeout: 5000
  }).split(/\s+/).filter(Boolean);
} catch (e) { /* fallback explícito cobre git indisponível/antigo */ }
new Set(gitLocalFallback.concat(gitLocalVars)).forEach((name) => { delete ambienteFilho[name]; });

function roda(rel, repetiuPorta = false) {
  return new Promise((resolve) => {
    // `detached` cria grupo próprio: timeout mata também emulator/browser que a suíte deixou.
    const p = spawn(process.execPath, [path.join(ROOT, rel)], { cwd: ROOT, detached: true, env: ambienteFilho });
    let saida = '';
    let terminou = false;
    const encerrar = function(code, motivo) {
      if (terminou) return;
      terminou = true;
      clearTimeout(prazo);
      if (motivo) saida += '\n✗ ' + motivo + '\n';
      console.log('\n──────────── ' + rel + ' ────────────');
      process.stdout.write(saida);
      if (code !== 0) failed.push(rel);
      resolve();
    };
    const prazo = setTimeout(function() {
      // ⛔ UMA SUÍTE NÃO PODE DEIXAR EMULADOR/BROWSER ÓRFÃO PARA A PRÓXIMA.
      // O grupo isolado é a unidade da execução; matar só o Node pai repetiria o bloqueio.
      try { process.kill(-p.pid, 'SIGTERM'); } catch (e) { try { p.kill('SIGTERM'); } catch (_) {} }
      setTimeout(function() { try { process.kill(-p.pid, 'SIGKILL'); } catch (e) {} }, 5000).unref();
      encerrar(1, 'tempo limite de ' + Math.round(SUITE_TIMEOUT_MS / 1000) + 's — processo filho não encerrou');
    }, SUITE_TIMEOUT_MS);
    p.stdout.on('data', (d) => { saida += d; });
    p.stderr.on('data', (d) => { saida += d; });
    p.on('close', (code) => {
      // A CLI pode perder uma porta local entre o probe e o bind. Só refaz a
      // inicialização se o script da suíte ainda não chegou a ser executado.
      if (!terminou && !repetiuPorta && code !== 0 && !saida.includes('Running script:') &&
          /Could not start Firestore Emulator, port taken\./.test(saida)) {
        terminou = true;
        clearTimeout(prazo);
        console.log('↻ ' + rel + ' — porta do Firestore ocupada antes do teste; nova tentativa.');
        resolve(roda(rel, true));
        return;
      }
      /* A saída sai INTEIRA e de uma vez, na ordem em que a suíte terminou. Interleavar
       * linha a linha (o que `stdio:'inherit'` faria em paralelo) misturaria a saída de 8
       * suítes e tornaria ilegível justamente o que se lê quando algo falha. */
      encerrar(code, '');
    });
  });
}

async function pool(lista, n) {
  let i = 0;
  const trabalhadores = new Array(Math.min(n, lista.length)).fill(0).map(async () => {
    while (i < lista.length) { const meu = i++; await roda(lista[meu]); }
  });
  await Promise.all(trabalhadores);
}

(async () => {
  const exclusivas = SUITES.filter((r) => EXCLUSIVAS.has(r));
  const pesadas = SUITES.filter((r) => !EXCLUSIVAS.has(r) && PESADAS.has(r));
  const leves = SUITES.filter((r) => !EXCLUSIVAS.has(r) && !PESADAS.has(r));

  console.log('▸ ' + SUITES.length + ' suítes · ' + JOBS + ' em paralelo (' + CPUS + ' núcleos)' +
    ' · ' + exclusivas.length + ' exclusiva(s) em série · ' + pesadas.length + ' com Chromium a ' + JOBS_PESADAS);

  // as exclusivas PRIMEIRO e sozinhas: assim o resto roda contra uma árvore intacta.
  await pool(exclusivas, 1);
  await pool(leves, JOBS);
  await pool(pesadas, JOBS_PESADAS);

  const seg = ((Date.now() - t0) / 1000).toFixed(0);
  console.log('\n════════════════════════════════════════');
  if (failed.length === 0) {
    console.log('✅ TODAS as ' + SUITES.length + ' suítes unitárias passaram  (' + seg + 's)');
  } else {
    console.log('❌ ' + failed.length + '/' + SUITES.length + ' suíte(s) FALHARAM:');
    failed.forEach((f) => console.log('   - ' + f));
  }
  console.log('════════════════════════════════════════');
  process.exit(failed.length ? 1 : 0);
})();
