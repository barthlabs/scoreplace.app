// One edit glyph: the writing tip is lower-left, the eraser upper-right.
window._editPencilHtml = function() {
  return '<svg class="sp-edit-pencil" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 15 15 4l5 5L9 20l-6 1 1-6Z"/><path d="m13 6 5 5M4 15l5 5M16 3l1-1a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3l-1 1"/></svg>';
};
window._athleteEditButtonHtml=function(t,uid,manualId,name,categoryId,canEdit) {
  if(!t?.id || !canEdit) return '';
  var args=[t.id,uid,manualId,categoryId,name].map(value=>window._safeHtml(JSON.stringify(String(value || '')))).join(',');
  return '<button type="button" class="sp-athlete-edit" aria-label="Editar atleta '+window._safeHtml(name || 'da vaga')+'" '+
    'onclick="event.preventDefault();event.stopPropagation();window._openTournamentAthleteEditor('+args+')">'+window._editPencilHtml()+'</button>';
};
function setupUI() {
  // Configuração global de Modais, Botões, etc.
  
  // Delegação de eventos para fechar modais no X
  document.addEventListener('click', (e) => {
    if (e.target.closest('.modal-close')) {
      const modalOverlay = e.target.closest('.modal-overlay');
      if (modalOverlay) {
        modalOverlay.classList.remove('active');
      }
    }
    
    // Fecha ao clicar fora (no overlay escuro)
    if (e.target.classList.contains('modal-overlay')) {
      e.target.classList.remove('active');
    }
  });

  // UI Handlers setup complete
}

// ══ ⭐ JANELA SÓ EXISTE QUANDO É CHAMADA (2.0.84) ════════════════════════════
// Ordem do dono, e ele estava certo: "nada que não estiver visível deve ser
// carregado" · "é o tipo de coisa que deveria carregar apenas quando chamado".
//
// MEDIDO NO APARELHO DELE (Sentry, 2.0.83, travada de 3.766ms rolando pra cima):
//   nos=3645 · onde: #modal-help=1609  #modal-create-tournament=835
//                    #app=567          #modal-profile=327
// O aplicativo VISÍVEL tinha 567 elementos e as três janelas FECHADAS somavam
// 2.771 — **76% do documento era janela que ninguém abriu**. Elas nasciam no
// arranque (main.js) e ficavam com `opacity:0`, o que NÃO as tira do layout nem
// da pintura (não é `display:none`); e cada `.modal-overlay` ainda carrega
// `backdrop-filter: blur(4px)` em tela cheia — três desfoques permanentes.
//
// As três JÁ tinham guarda de "só constrói se não existir"; o que faltava era
// parar de construir no arranque. Aqui é a porta única: quem manda abrir constrói
// na hora, se ainda não existir.
// ⛔ Não é lista de conveniência: modal que entrar aqui SEM guarda de idempotência
// na própria `setupX` seria reconstruído a cada abertura.
var _MODAIS_SOB_DEMANDA = {
  'modal-help': 'setupHelpModal',
  'modal-profile': 'setupProfileModal',
  'modal-create-tournament': 'setupCreateTournamentModal',
  'modal-login': 'setupLoginModal',
  'modal-quick-create': 'setupQuickCreateModal'
};
function _garanteModal(modalId) {
  try {
    if (!modalId || document.getElementById(modalId)) return;
    var nome = _MODAIS_SOB_DEMANDA[modalId];
    if (nome && typeof window[nome] === 'function') window[nome]();
  } catch (e) {
    if (window._warn) window._warn('[modal sob demanda] ' + modalId + ' falhou:', e);
  }
}
window._garanteModal = _garanteModal;

// A ficha de torneio pode ser aberta diretamente por link. Nessa rota o
// renderizador de torneios não é obrigado a executar o bloco que historicamente
// instalava o botão Editar; a porta, porém, precisa existir antes do clique.
// UI é carregado no shell, então este é o ponto estável para registrar o handler.
if (typeof window.openEditModal !== 'function') {
  window.openEditModal = function (id) {
    try { _garanteModal('modal-create-tournament'); } catch (e) {}
    if (typeof window._openEditTournamentFresh !== 'function' && typeof window.setupCreateTournamentModal === 'function') {
      try { window.setupCreateTournamentModal(); } catch (e) {}
    }
    if (typeof window._openEditTournamentFresh === 'function') {
      try { return window._openEditTournamentFresh(id) === true; } catch (e) {}
    }
    if (typeof window.showNotification === 'function') {
      window.showNotification('Não consegui abrir a edição', 'Atualize a página e tente de novo.', 'warning');
    }
    return false;
  };
}

function openModal(modalId) {
  _garanteModal(modalId);            // ⭐ constrói agora, se ainda não existir
  const modal = document.getElementById(modalId);
  if (modalId === 'modal-quick-create' && typeof window._qcRenderPresets === 'function') window._qcRenderPresets();
  /* ⛔⛔ A OFERTA DA CHAVE COMEÇA AQUI, NÃO NO BOTÃO (25/set/2026).
   * ⭐ CORREÇÃO DE UM ERRO MEU: eu havia ligado a oferta no ouvinte de UM botão. Mas a tela de
   * entrada é aberta por vários caminhos — a inscrição sem sessão, a página inicial, telas
   * protegidas — e todos chamam `openModal` direto. Nesses, a chave simplesmente não era oferecida,
   * em silêncio: a pessoa não via nada faltando, só continuava digitando senha.
   * ⛔ ABRIR E FECHAR MORAM NO MESMO PAR (ver `closeModal`), e é o que garante simetria: quem
   * acrescentar um caminho novo de abrir ganha a oferta sem saber que ela existe. */
  if (modalId === 'modal-login') {
    /* ⛔ O vigia vem ANTES da oferta: a tela já existe aqui (`_garanteModal` rodou acima), e é este o
     * único momento em que dá para garantir que ela existe. Ligar na carga do documento não
     * funcionava — a tela é construída sob demanda. */
    try { if (window._vigiarFechamentoDaEntrada) window._vigiarFechamentoDaEntrada(); } catch (_pkB) {}
    try { if (window._passkeyOferecerNoCampo) window._passkeyOferecerNoCampo(); } catch (_pk8) {}
    /* ⛔ e o atalho, para quem não recebe a oferta no campo — a pergunta é feita ao navegador. */
    try { if (window._passkeyMostrarAtalhoSeNecessario) window._passkeyMostrarAtalhoSeNecessario(); } catch (_pkD) {}
  }
  if (modal) {
    // v0.17.92: ao abrir modal-login, cancela timer de signout pendente
    // (deferred 2.5s do auth.js) que mataria o modal antes do user clicar.
    if (modalId === 'modal-login') {
      if (typeof window._cancelPendingSignout === 'function') window._cancelPendingSignout();
      // v4.0.35: SEMPRE limpa as travas de "em andamento" ao (re)abrir o login.
      // BUG: se uma tentativa anterior deixou `_entrarInFlight`/`_phoneLoginInFlight`
      // presos em true, o botão Entrar ficava mudo pra sempre. Abrir o modal é o
      // momento natural pra zerar isso.
      window._entrarInFlight = false;
      window._phoneLoginInFlight = false;
      if (window._entrarWatchdog) { clearTimeout(window._entrarWatchdog); window._entrarWatchdog = null; }
      // v1.8.40: decoração central do modal (banner "Bem-vindo de volta" + badge
      // "✓ da última vez"). Aqui porque TODO caminho que abre o login passa por
      // openModal — antes só o clique no btn-login decorava, e quem chegava pela
      // inscrição ("Inscrever-se" sem sessão) via o modal pelado.
      setTimeout(function () {
        if (typeof window._decorateLoginModal === 'function') window._decorateLoginModal();
      }, 60);
    }
    modal.classList.add('active');
    // Scroll para o topo do conteúdo do modal
    const inner = modal.querySelector('.modal') || modal.querySelector('[style*="overflow"]');
    if (inner) inner.scrollTop = 0;
    modal.scrollTop = 0;
  } else {
    window._warn(`Modal ${modalId} não encontrado.`);
  }
}

function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove('active');
  }
  /* ⛔⛔ FECHAR A ENTRADA PARA A OFERTA DA CHAVE (25/set/2026).
   * A oferta condicional do passkey fica ESPERANDO a pessoa escolher a chave no campo. Se a tela de
   * entrada fecha e a espera continua viva, o navegador recusa a PRÓXIMA chamada de passkey — só uma
   * por vez — e a pessoa fica sem o caminho na tentativa seguinte, sem erro nenhum na tela.
   * ⚠️ Fechar por AQUI cobre também o X, o toque fora e o Esc, que não passam por handler de botão.
   * Ver [[feedback_fechar_por_dentro_do_app_nao_e_fechar_a_aba]]: quem fecha por um caminho e não
   * pelos outros deixa estado vivo justamente no caso que ninguém testa. */
  if (modalId === 'modal-login') {
    try { if (window._passkeyPararOferta) window._passkeyPararOferta(); } catch (_pk6) {}
  }
}

/* ⛔⛔ E QUEM FECHA A TELA DE ENTRADA POR FORA DE `closeModal` TAMBÉM PARA A OFERTA.
 *
 * ⭐ SEGUNDA TENTATIVA, e a primeira NÃO FUNCIONAVA — achado na revisão. Eu instalava o observador
 * uma vez, na carga do documento. Mas a tela de entrada é CONSTRUÍDA SOB DEMANDA (`_garanteModal`):
 * na carga ela não existe, a única tentativa falhava, e os fechamentos diretos — o X, os links de
 * Termos e Privacidade — continuavam deixando a espera viva. O conserto que eu anunciei não
 * consertava nada.
 *
 * ⇒ Agora o observador é ligado NO MOMENTO EM QUE A TELA NASCE, de dentro do `openModal`, e a marca
 * no próprio elemento garante que ligue UMA vez por elemento.
 * ⚠️ Vale para elemento novo também: se a tela for reconstruída, o elemento novo vem sem a marca e
 * ganha o seu observador. */
window._vigiarFechamentoDaEntrada = function () {
  var el = document.getElementById('modal-login');
  if (!el || el.__spVigiado) return;
  if (typeof MutationObserver !== 'function') return;
  el.__spVigiado = true;
  new MutationObserver(function () {
    if (!el.classList.contains('active')) {
      try { if (window._passkeyPararOferta) window._passkeyPararOferta(); } catch (_pk9) {}
    }
  }).observe(el, { attributes: true, attributeFilter: ['class'] });
};

function createInteractiveElement(htmlString) {
  const div = document.createElement('div');
  div.innerHTML = htmlString.trim();
  return div.firstChild;
}

/**
 * Generate HTML for a toggle switch.
 * @param {object} opts - Options
 * @param {string} opts.id - Input element ID
 * @param {boolean} [opts.checked=false] - Initial state
 * @param {string} [opts.color] - Custom on-color (CSS color)
 * @param {string} [opts.onchange] - Inline onchange handler
 * @param {string} [opts.size] - 'sm' for small variant
 * @param {string} [opts.label] - Label text
 * @param {string} [opts.icon] - Emoji icon for label
 * @param {string} [opts.desc] - Description text below label
 * @returns {string} HTML string
 */
window._toggleSwitch = function(opts) {
  var id = opts.id || '';
  var checked = opts.checked ? ' checked' : '';
  var size = opts.size === 'sm' ? ' toggle-sm' : '';
  var colorStyle = '';
  if (opts.color) {
    colorStyle = ' style="--toggle-on-bg:' + opts.color + ';--toggle-on-glow:' + opts.color + '33;--toggle-on-border:' + opts.color + ';"';
  }
  var onchange = opts.onchange ? ' onchange="' + opts.onchange + '"' : '';
  // a11y: aria-label inferido do opts.label (ou opts.ariaLabel explícito).
  // O <label class="toggle-switch"> wrappa o input mas o Lighthouse ainda
  // exige um label "discoverable" no próprio input quando ele tem id.
  var ariaLabel = opts.ariaLabel || opts.label || '';
  // Strip HTML tags do label visual antes de usar como aria
  ariaLabel = String(ariaLabel).replace(/<[^>]+>/g, '').trim();
  var ariaAttr = ariaLabel ? ' aria-label="' + ariaLabel.replace(/"/g, '&quot;') + '"' : '';
  var switchHtml = '<label class="toggle-switch' + size + '"' + colorStyle + '>' +
    '<input type="checkbox" id="' + id + '"' + ariaAttr + checked + onchange + '>' +
    '<span class="toggle-slider"></span>' +
  '</label>';

  if (opts.label) {
    var iconHtml = opts.icon ? '<span class="toggle-icon">' + opts.icon + '</span>' : '';
    var descHtml = opts.desc ? '<div class="toggle-desc">' + opts.desc + '</div>' : '';
    return '<div class="toggle-row">' +
      '<div class="toggle-row-label">' + iconHtml + '<div>' + opts.label + descHtml + '</div></div>' +
      switchHtml +
    '</div>';
  }
  return switchHtml;
};

// ─── .btn-row: botões da mesma linha com a MESMA ALTURA ───────────────────────
// REGRA DO DONO (v1.2.11): se um botão quebra em 2 linhas, os vizinhos de 1 linha
// acompanham a altura dele — nada de botão baixinho ao lado de botão alto.
//
// O CSS (`.btn-row > .btn { align-self: stretch }`, components.css) resolve o caso
// comum, mas SÓ dentro de cada linha VISUAL. Quando a linha quebra (flex-wrap, tela
// estreita), o botão que cai sozinho embaixo não tem com quem se alinhar e encolhe
// — medido em 240px: [25, 25, 25, 17]. CSS não tem como dizer "a altura do mais alto
// do GRUPO, mesmo em outra linha", então a igualada final é aqui.
//
// Automático de propósito: um MutationObserver no #view-container + o resize cobrem
// TODA linha marcada com .btn-row, em qualquer view, sem precisar de chamada em cada
// render (a regra é "sempre que houver" — depender de call site é garantir que a
// próxima linha nasça errada). Custo: 1 passada por frame, só quando o DOM muda.
(function () {
  'use strict';
  function evenRows(root) {
    var rows = (root || document).querySelectorAll('.btn-row');
    for (var i = 0; i < rows.length; i++) {
      // Descendentes, não só filhos diretos: várias linhas do app embrulham o botão
      // num <span>/<div> (ex.: "Abrir grupo"+✎, controles de W.O.). O CSS align-self
      // só alcança filho direto — por isso o min-height daqui é quem fecha a regra.
      var btns = rows[i].querySelectorAll('.btn');
      if (btns.length < 2) continue;
      var j, max = 0;
      for (j = 0; j < btns.length; j++) btns[j].style.minHeight = '';   // remede do zero
      for (j = 0; j < btns.length; j++) max = Math.max(max, btns[j].getBoundingClientRect().height);
      if (!max) continue;
      for (j = 0; j < btns.length; j++) btns[j].style.minHeight = max + 'px';
    }
  }
  // NAO medir antes das fontes carregarem. As fontes do app (Outfit/Inter) chegam
  // depois do 1o layout: medindo com a fonte de fallback, a 1a passada trava um
  // min-height errado e a 2a (pos-fonte) o corrige — DUAS mudancas de altura.
  // Isso empurrava o conteudo DEPOIS que o bracket ja tinha rolado pro grupo do
  // usuario, e o scroll parava em lugar diferente a cada abertura ("as vezes mais em
  // cima, as vezes mais embaixo"): o re-afirma do scroll roda em 1400ms (bracket.js),
  // entao pegava a 2a mudanca so quando a fonte vinha rapido. Com o gate, ha UMA
  // unica passada, ja com as metricas finais.
  var fontsReady = false;
  var queued = false;
  function schedule() {
    if (!fontsReady || queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; try { evenRows(); } catch (e) {} });
  }
  window._evenBtnRows = function (root) { try { evenRows(root); } catch (e) {} };

  function boot() {
    var host = document.getElementById('view-container') || document.body;
    if (!host) return;
    try { new MutationObserver(schedule).observe(host, { childList: true, subtree: true }); } catch (e) {}
    window.addEventListener('resize', schedule);
    // fonts.ready = sinal deterministico de "as alturas ja sao as finais". So a partir
    // dele o schedule() sai do no-op (ver fontsReady acima).
    try {
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { fontsReady = true; schedule(); });
      else { fontsReady = true; schedule(); }
    } catch (e) { fontsReady = true; schedule(); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
