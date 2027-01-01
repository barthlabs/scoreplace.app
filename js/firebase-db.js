// ========================================
// scoreplace.app — Firestore Database Module
// ========================================
// Provides CRUD operations for Cloud Firestore.
// Collections: tournaments, users
// Requires firebase-app-compat + firebase-firestore-compat loaded first.

/* ⛔ UMA LISTA SÓ DE CAMPOS — DUAS TELAS IRMÃS NÃO PODEM TER PROTEÇÕES DIFERENTES.
 * A tela "Explorar" é alimentada por DOIS caminhos: a busca por nome (`searchUsers`) e a
 * lista de quem entrou recentemente (`listRecentUsers`). Em 2026 alguém limitou o que a
 * BUSCA devolve — antes ela entregava a ficha inteira de estranhos — mas a lista de recentes
 * ficou de fora e seguiu devolvendo `doc.data()` cru de até 30 pessoas: telefone, data de
 * nascimento, gênero, cidades preferidas, tudo baixado para o aparelho de quem abre a tela,
 * embora a tela só mostre nome e foto. Achado da auditoria (L4): "a mitigação cobre um
 * caminho e não o irmão".
 * A régua passa a ser ESTA, e os dois a usam — duas cópias divergem na primeira mudança.
 * ⚠️ O conteúdo da lista é o MESMO de antes, de propósito: esta leva conserta o esquecimento,
 * não redefine o que é público. O `email` aqui é herdado da decisão original e segue
 * pendente de revisão (o convite de amigo hoje encontra gente por e-mail).
 * [[project_email_no_doc_publico]] */
/* ⛔ LER PERFIL DE DESCONHECIDO SAIU DE `users` E FOI PARA `usersPublic`.
 *
 * MEDIDO em 13/set/2026: `users` é `allow read: if request.auth != null` e guarda 279 perfis
 * com 94 campos — 260 e-mails, 180 celulares, 101 datas de nascimento —, inclusive os 131
 * que marcaram "não mostrar meu e-mail". Qualquer pessoa logada lia tudo de todo mundo, e
 * `listInvitableUsers` sozinha baixava até 2000 documentos INTEIROS.
 *
 * ⛔ Rule não projeta CAMPO, só autoriza DOCUMENTO — por isso a saída foi MOVER: o espelho
 * `usersPublic` leva nome, foto, gênero, nível, categoria e data de nascimento, e não leva
 * e-mail nem telefone. Quem o mantém é uma Function, escritor único; o cliente só lê.
 *
 * ⚠️ `window._perfilDeLista` CONTINUA aplicado em cima. Parece redundante e não é: ele é a
 * projeção que o CÓDIGO promete, e o espelho é a que o SERVIDOR garante. Se um campo novo
 * entrar no espelho amanhã, a projeção do cliente continua sendo a régua de quem consome.
 *
 * ⛔ FICA DE FORA desta troca, de propósito: `loadUserProfile` — ela serve também ao PRÓPRIO
 * perfil, que precisa dos campos privados, e tem 93 chamadas a separar uma a uma. É a leva
 * seguinte desta frente. */
window._COLECAO_PERFIL_PUBLICO = 'usersPublic';

window._CAMPOS_DE_LISTA = [
  'displayName', 'displayName_lower',
  'photoURL',
  'acceptFriendRequests',
  'preferredSports',
  'createdAt', 'updatedAt', 'lastSeenAt'
];
window._perfilDeLista = function (raw) {
  var out = { _docId: raw && raw._docId };
  for (var i = 0; i < window._CAMPOS_DE_LISTA.length; i++) {
    var k = window._CAMPOS_DE_LISTA[i];
    if (raw && raw[k] !== undefined) out[k] = raw[k];
  }
  return out;
};

// Uma vaga histórica confirmada pode ser o único UID de uma partida. Nesse
// caso, o vencedor textual legado só vale quando concorda com o placar físico.
// O histórico e a ficha usam a mesma verificação antes de contar V/D.
window._spVerifiedHistoricalWinnerSide = function (game) {
  if (!game || typeof window._matchWinnerSide !== 'function') return null;
  var winner = window._matchWinnerSide(game);
  var sets = Array.isArray(game.sets) ? game.sets : [];
  var wins1 = 0, wins2 = 0;
  for (var i = 0; i < sets.length; i++) {
    var x = sets[i] && (sets[i].gamesP1 != null ? sets[i].gamesP1 : sets[i].p1);
    var y = sets[i] && (sets[i].gamesP2 != null ? sets[i].gamesP2 : sets[i].p2);
    if (x == null || y == null || x === '' || y === '' || !isFinite(Number(x)) || !isFinite(Number(y))) return null;
    if (Number(x) > Number(y)) wins1++;
    if (Number(y) > Number(x)) wins2++;
  }
  var a = game.scoreP1, b = game.scoreP2;
  var hasScore = a != null && b != null && a !== '' && b !== '' &&
    isFinite(Number(a)) && isFinite(Number(b));
  var scoreSide = sets.length && wins1 !== wins2 ? (wins1 > wins2 ? 1 : 2)
    : hasScore && Number(a) !== Number(b) ? (Number(a) > Number(b) ? 1 : 2) : null;
  if (winner === 0 && scoreSide === null &&
      ((sets.length && wins1 === wins2) || (hasScore && Number(a) === Number(b)))) return 0;
  return winner === scoreSide ? winner : null;
};

// Projeção de apresentação, sem persistência. O jogo físico é a fonte do
// placar; a ficha, o histórico e os contadores recebem o mesmo contrato.
window._spTournamentHistoryRecord = function (game) {
  if (!game || !game.tournamentId || !game.matchId || game.isBye || game.isSitOut || game.wo) return null;
  var hasScore = game.scoreP1 != null && game.scoreP1 !== '' && game.scoreP2 != null && game.scoreP2 !== '';
  if (!hasScore && (!Array.isArray(game.sets) || !game.sets.length)) return null;
  var a = hasScore ? Number(game.scoreP1) : null, b = hasScore ? Number(game.scoreP2) : null;
  if (hasScore && (!isFinite(a) || !isFinite(b))) throw new Error('Placar inválido no jogo físico');
  if (typeof window._slotUids !== 'function') throw new Error('Leitor de identidade do jogo indisponível');
  var one = window._slotUids(game, 'p1').filter(Boolean).map(String);
  var two = window._slotUids(game, 'p2').filter(Boolean).map(String);
  var historical = Array.isArray(game.historicalClaimUids) ? game.historicalClaimUids.filter(Boolean).map(String) : [];
  var partialClaim = historical.length && one.concat(two).some(function (uid) { return historical.indexOf(uid) >= 0; });
  if ((!one.length && !two.length) || ((!one.length || !two.length) && !partialClaim) ||
      one.some(function (uid) { return two.indexOf(uid) >= 0; })) {
    // Vínculo histórico confirmado permite atribuir apenas o slot reivindicado;
    // adversários sem UID continuam anônimos no registro pessoal.
    return null;
  }
  var players = one.map(function (uid) { return { uid: uid, team: 1 }; })
    .concat(two.map(function (uid) { return { uid: uid, team: 2 }; }));
  if (typeof window._matchWinnerSide !== 'function') throw new Error('Leitor do vencedor indisponível');
  var winner = window._matchWinnerSide(game);
  var sets = Array.isArray(game.sets) ? game.sets.map(function (set) {
    var rawX = set && (set.gamesP1 != null ? set.gamesP1 : set.p1);
    var rawY = set && (set.gamesP2 != null ? set.gamesP2 : set.p2);
    var x = Number(rawX), y = Number(rawY);
    if (rawX == null || rawY == null || rawX === '' || rawY === '' || !isFinite(x) || !isFinite(y)) {
      throw new Error('Set inválido no jogo físico');
    }
    return { gamesP1: x, gamesP2: y, tiebreak: set && set.tiebreak || null };
  }) : [];
  if (!hasScore && !sets.length) return null;
  if (partialClaim && window._spVerifiedHistoricalWinnerSide(game) === null) return null;
  var summary = sets.length ? sets.map(function (set) {
    var text = set.gamesP1 + '-' + set.gamesP2;
    var tb = set.tiebreak;
    if (tb && typeof tb === 'object') {
      var p1 = Number(tb.p1 != null ? tb.p1 : tb.pointsP1);
      var p2 = Number(tb.p2 != null ? tb.p2 : tb.pointsP2);
      if (isFinite(p1) && isFinite(p2)) text += '(' + Math.min(p1, p2) + ')';
    }
    return text;
  }).join(' ') : a + '-' + b;
  var when = game.resultAt || game.updatedAt || game.startedAt || '';
  var millis = when && typeof when.toMillis === 'function' ? when.toMillis()
    : when && typeof when.seconds === 'number' ? when.seconds * 1000
      : when && typeof when._seconds === 'number' ? when._seconds * 1000
      : (typeof when === 'number' ? when : Date.parse(when));
  var finishedAt = isFinite(millis) && millis > 0 ? new Date(millis).toISOString() : '';
  var stat = function (side) {
    var games = sets.length ? sets.reduce(function (sum, set) {
      return sum + (side === 1 ? set.gamesP1 : set.gamesP2);
    }, 0) : (side === 1 ? a : b);
    var won = sets.reduce(function (sum, set) {
      var sideWon = side === 1 ? set.gamesP1 > set.gamesP2 : set.gamesP2 > set.gamesP1;
      return sum + (sideWon ? 1 : 0);
    }, 0);
    return { games: games, sets: won, points: 0 };
  };
  return { schema: 2, matchId: 't_' + game.tournamentId + '_' + game.matchId,
    matchType: 'tournament', tournamentId: String(game.tournamentId),
    tournamentName: game.tournamentName || '', tournamentFormat: game.format || '',
    sport: game.sport || '', venue: game.venue || '', roundLabel: game.roundLabel || '',
    isDoubles: one.length > 1 || two.length > 1, finishedAt: finishedAt,
    players: players, playerUids: one.concat(two), winnerTeam: winner,
    scoreSummary: summary, sets: sets,
    stats: { team1: stat(1), team2: stat(2) }, playerStats: {} };
};

window.FirestoreDB = {
  db: null,
  lastInitError: null,

  // Teto de leitura do sininho. O badge só pinta "9+" (notifications-view.js), então
  // a 11ª não lida não muda a tela — e ler além disso é banda gasta na ABERTURA.
  // Ver `getUnreadNotificationCount`.
  NOTIF_BADGE_MAX: 10,

  init() {
    try {
      if (typeof firebase === 'undefined') {
        this.lastInitError = 'SDK Firebase não carregado (firebase undefined)';
        window._error('[FirestoreDB.init]', this.lastInitError);
        return;
      }
      if (typeof firebase.firestore !== 'function') {
        this.lastInitError = 'firebase-firestore-compat.js não carregado';
        window._error('[FirestoreDB.init]', this.lastInitError);
        return;
      }
      this.db = firebase.firestore();
      // v3.0.x: PERSISTÊNCIA OFFLINE = "shoot and forget". A escrita vai pra uma fila
      // DURÁVEL em IndexedDB e sincroniza sozinha — sobrevive a fechar o app / perder a
      // rede no meio de um save (era exatamente o que se perdia: clicou salvar e saiu).
      // Tem que ser chamado ANTES de qualquer leitura/escrita (init roda cedo, antes de
      // tudo). .catch degrada gracioso: navegador sem suporte / aba privada / persistência
      // já ativa (outra aba pegou) → app segue sem a fila durável.
      // v4.0.23: REMOVIDO synchronizeTabs:true. A persistência IndexedDB MULTI-ABA do SDK
      // 10.8.1 era o gatilho nº1 do bug interno "INTERNAL ASSERTION FAILED: Unexpected state"
      // (Sentry SCOREPLACE-WEB-66/67): abas concorrentes corrompem o IndexedDB compartilhado →
      // a AsyncQueue do Firestore "falha" → TODA chamada seguinte morre em cascata. Aba
      // única é o caminho estável; a 2ª aba simplesmente cai no .catch (sem fila durável,
      // mas sem corromper). Recuperação adicional: auto-reload guardado em sentry-init.js.
      // v1.3.27: FIX RAIZ — SDK subido 10.8.1 → 10.14.1 (as correções internas de
      // "Unexpected state" entraram em 10.12+). synchronizeTabs segue removido e o
      // auto-reload segue ativo como cinto-e-suspensório enquanto se confirma no Sentry.
      // v1.9.73 (19/ago/2026): "Unexpected state" AINDA reincidia no 10.14.1 (Sentry
      // WEB-69/65, 7 eventos desde junho) — SDK subido 10.14.1 → 12.17.1 (compat),
      // ~2 anos de correções do Firestore. Mesma banda compat, mesmos URLs gstatic
      // (index.html + storage lazy no store.js). synchronizeTabs SEGUE removido.
      try {
        this.db.enablePersistence().then(function () {
          if (window._log) window._log('[FirestoreDB] persistência offline ATIVA — saves sobrevivem a fechar o app');
        }).catch(function (err) {
          var _c = (err && err.code) || String(err);
          if (window._warn) window._warn('[FirestoreDB] persistência offline indisponível (' + _c + ') — app segue sem fila durável');
        });
      } catch (_pErr) { /* enablePersistence pode lançar síncrono em ambiente sem IndexedDB */ }
      this.lastInitError = null;
    } catch (e) {
      this.lastInitError = (e && e.message) || String(e);
      window._error('[FirestoreDB.init] Erro ao inicializar Firestore:', e);
    }
  },

  // Call this from code paths that need db and want to survive a late script load.
  // Returns true if db is ready after the call.
  ensureDb() {
    if (this.db) return true;
    this.init();
    return !!this.db;
  },

  // ---- Utilities ----

  // Recursively strip undefined values from objects/arrays (Firestore rejects undefined).
  // v0.16.58: também remove keys que começam E terminam com `__` — Firestore
  // reserva esse padrão pra fields internos (`__name__` etc) e rejeita o save
  // com `[invalid-argument] Document fields cannot begin and end with "__"`.
  // Bug capturado pelo diag v0.16.54: `sitOutHistory.__all__` (default key
  // antiga do auto-draw) batia nessa regra. Defesa global aqui pega esse
  // padrão em qualquer campo, em qualquer profundidade — protege contra
  // futuras introduções acidentais e cobre docs legacy ainda em memória.
  // Delega pro cânone em js/views/persist-core.js — a MESMA função que a Cloud Function
  // do sorteio carrega (vendor/) antes de gravar. Uma implementação só, zero drift.
  _cleanUndefined(obj) {
    return (typeof window !== 'undefined' && typeof window._cleanUndefined === 'function')
      ? window._cleanUndefined(obj) : null;
  },

  // v4.4.70 FONTE ÚNICA Rei/Rainha: delega pro normalizador CANÔNICO em
  // bracket-model.js (window._foldMonarchGroups) — mesma função que o servidor
  // (autoDraw, via draw-core shim) chama antes de gravar. Uma implementação só,
  // zero drift. Remove group.matches do PAYLOAD e deixa só matchIds; round.matches
  // continua a única lista de jogos persistida. Chamado em saveTournament e
  // mutateTournament — todo write de torneio inteiro passa aqui.
  _foldMonarchGroups(cleanData) {
    if (typeof window !== 'undefined' && typeof window._foldMonarchGroups === 'function') {
      return window._foldMonarchGroups(cleanData);
    }
    return cleanData;
  },

  // ── v1.7.91 · CARIMBO DE ESCALAÇÃO — fonte ÚNICA das DUAS portas de escrita ────
  // Uma pessoa num grupo Rei/Rainha vive em QUATRO estruturas, e DUAS delas carregam
  // escalação: o SLOT do jogo (`p1/p2/team*Uids`) e o ELENCO do grupo
  // (`monarchGroups[g].players/playersUids`) — que é de onde sai a CLASSIFICAÇÃO.
  // Proteger só o slot deixava os 3 jogos certos e a classificação mostrando o ausente.
  //
  // Este bloco é o ÚNICO lugar que sabe quais campos são "escalação" e onde ela mora.
  // As duas portas o usam com papéis diferentes, e é essa divisão que conserta o bug:
  //   · `mutateTournament` (transação) só CARIMBA — ela já lê fresco, não precisa de
  //     defesa; o que faltava era ela DEIXAR O RASTRO pra outra porta poder se defender.
  //   · `saveTournament` (save solto) compara com o banco e RECUSA o que veio do passado.
  // Antes o carimbo nascia só no save solto — então toda troca feita pelo app (W.O.,
  // substituição, formação de grupo passam TODOS pela transação) ia pro banco SEM
  // carimbo, e a cópia velha que chegasse depois era lida como "primeira troca da vida"
  // e ACEITA. Ver [[project_roster_guard_single_rule]]: dois caminhos guardando o mesmo
  // invariante com regras diferentes é o próprio bug, e já custou dois incidentes.
  // ⚠️ As MARCAS do W.O. entram na assinatura do GRUPO (v1.7.95). Uma pessoa num grupo
  // Rei/Rainha vive em QUATRO estruturas e o W.O. é a 3ª: sem ela aqui, um save atrasado
  // apagava `woAbsent`/`subName`/`subStatus` — ou seja, desfazia o REGISTRO da falta
  // mesmo com a escalação já protegida, e a tela voltava a dizer que ninguém faltou.
  // Elas mudam junto com a escalação e pelos mesmos atos, então pertencem ao mesmo
  // carimbo: quem aplica ou reverte o W.O. carimba; quem chegou atrasado perde.
  _ROSTER_KEYS: {
    match: ['p1', 'p2', 'team1', 'team2', 'team1Uids', 'team2Uids', 'p1Uid', 'p2Uid'],
    group: ['players', 'playersUids',
            'woAbsent', 'woAbsentUid', 'subName', 'subUid', 'subStatus']
  },

  // Varre TODA unidade que carrega escalação, com uma CHAVE ESTÁVEL.
  // A chave do grupo é a ÂNCORA ESTRUTURAL (rodada + índice do grupo), nunca derivada
  // dos nomes/uids — senão trocar alguém mudaria a própria chave e o par se perderia.
  // Ver [[project_group_identity_structural_anchor]].
  _eachRosterUnit(t, fn) {
    if (!t) return;
    var _ms = function (arr) {
      (Array.isArray(arr) ? arr : []).forEach(function (m) {
        if (m && m.id != null) fn(m, 'm:' + m.id, 'match');
      });
    };
    var _rodadas = function (rounds, escopo) {
      (Array.isArray(rounds) ? rounds : []).forEach(function (r, ri) {
        if (!r) return;
        _ms(r.matches);
        var rk = (r.round != null ? r.round : ri);
        (Array.isArray(r.monarchGroups) ? r.monarchGroups : []).forEach(function (g, gi) {
          if (!g) return;
          fn(g, 'g:' + escopo + ':' + rk + ':' + (g.groupIdx != null ? g.groupIdx : gi), 'group');
        });
      });
    };
    _ms(t.matches);
    _rodadas(t.rounds, '');
    // phaseRounds: { [fase]: { rounds: [...] } } — Liga incremental de fase posterior.
    // Mesma estrutura, mesma exposição; o fold canônico já a trata, o guard também tem que.
    if (t.phaseRounds && typeof t.phaseRounds === 'object') {
      Object.keys(t.phaseRounds).forEach(function (k) {
        var slot = t.phaseRounds[k];
        if (slot && Array.isArray(slot.rounds)) _rodadas(slot.rounds, 'p' + k);
      });
    }
    (Array.isArray(t.groups) ? t.groups : []).forEach(function (g) { if (g) _ms(g.matches); });
  },

  _rosterSig(u, tipo) {
    var keys = this._ROSTER_KEYS[tipo] || [];
    return JSON.stringify(keys.map(function (k) { return u ? u[k] : null; }));
  },

  // Carimba o que MUDOU de escalação entre `sigAntes` e o estado atual de `t`.
  // Usado pela transação (que conhece o "antes" exato da mesma leitura transacional).
  // Unidade que não existia antes = motor criando chave, não troca → não carimba.
  // Devolve quantas unidades trocaram (0 = save comum, e aí `rosterRev` não sobe:
  // o participante não pode carregar campo fora da allowlist ou a escrita é RECUSADA
  // INTEIRA e ele perde o lançamento de placar).
  _stampRosterChanges(t, sigAntes, agora) {
    var self = this, trocou = 0;
    this._eachRosterUnit(t, function (u, key, tipo) {
      if (!(key in sigAntes)) return;
      if (self._rosterSig(u, tipo) === sigAntes[key]) return;
      u.rosterAt = agora;
      trocou++;
    });
    if (trocou) t.rosterRev = ((typeof t.rosterRev === 'number') ? t.rosterRev : 0) + 1;
    return trocou;
  },

  _rosterSigMap(t) {
    var self = this, out = {};
    this._eachRosterUnit(t, function (u, key, tipo) { out[key] = self._rosterSig(u, tipo); });
    return out;
  },

  // ---- Tournaments ----

  // v1.2.2: _computeMemberEmails REMOVIDA junto com o campo memberEmails[]. Identidade de
  // membro é o uid (memberUids) — e-mail/telefone são ATRIBUTOS do perfil, resolvidos pelo
  // uid (o perfil, via `loadUserProfile`), nunca chave. O campo só sobrevivia como fallback, e
  // fallback é rede de segurança pra código que não confia na própria identidade.
  // Ver [[project_uid_primary_identity]] / [[project_orphan_uid_entries]].

  // Subset of memberEmails restricted to organizer-level principals —
  // creator, current organizer, active co-hosts. Used by Firestore rules to
  // authorize full-edit and delete operations in O(1). Participants never
  // appear here; only admins.
  // Delega pro cânone em js/views/persist-core.js — a MESMA função que a Cloud Function
  // do sorteio carrega (vendor/) antes de gravar. Uma implementação só, zero drift.
  /* ⛔⛔ PORTA ÚNICA DA REMOÇÃO DOS TRÊS CAMPOS DE E-MAIL (LGPD, 25/set/2026).
   *
   * Uma função só, chamada por todo caminho de gravação, porque foi ter DUAS ideias sobre o
   * mesmo campo que criou o problema: um lugar omitia (e não apagava) e outro recompunha.
   * Sentinela de remoção — `merge:true` preserva o que não vem, então omitir não serve.
   *
   * ⚠️ Sem `firebase` carregado (harness, teste de nó) cai no `delete`: não apaga no banco, mas
   * também não reescreve, e nenhum teste quebra por causa da sentinela. */
  _apagarEmailDoDocPublico(alvo, options) {
    if (!alvo) return alvo;
    // `transaction.set` substitui o documento inteiro: a ausência remove o campo.
    // A sentinela abaixo é exclusiva das gravações com `merge:true`.
    if (options && options.integral === true) {
      ['organizerEmail', 'creatorEmail', 'adminEmails'].forEach(function (campo) { delete alvo[campo]; });
      return alvo;
    }
    /* ⛔ A GUARDA VAI ATÉ O FIM DA CORRENTE. Eu havia conferido `firebase` e `firebase.firestore`
     * e parado ali: num dos harnesses o `firestore` existe e o `FieldValue` NÃO, e a gravação
     * morria com "reading 'delete'" — derrubando a recusa que uma OUTRA rede devia ter dado, e
     * transformando dois testes verdes em vermelhos por um motivo que não era o deles. */
    var _fv = (typeof firebase !== 'undefined' && firebase.firestore && firebase.firestore.FieldValue) || null;
    var apagar = (_fv && typeof _fv.delete === 'function') ? _fv.delete() : null;
    ['organizerEmail', 'creatorEmail', 'adminEmails'].forEach(function (campo) {
      if (apagar) alvo[campo] = apagar; else delete alvo[campo];
    });
    return alvo;
  },

  /* ⛔⛔ `adminEmails` SAIU DO DOCUMENTO (LGPD, 25/set/2026) e este atalho ficou como lápide:
   * ele devolve lista VAZIA de propósito. A régua de quem manda é `adminUids`. Se alguém
   * reescrever isto para calcular e-mails outra vez, o endereço volta ao documento público. */
  _computeAdminEmails(data) { return []; },

  // v2.8.79: adminUids[] — UIDs dos principais de nível organizador (criador +
  // co-hosts ativos). Espelho uid de adminEmails. Necessário porque co-host
  // pode ter email '' (conta por telefone) → as regras precisam autorizar
  // edição/escrita por UID, não por email. Recomputa a cada save (encolhe
  // quando um co-host é removido — diferente de memberUids que nunca encolhe).
  // Delega pro cânone em js/views/persist-core.js — a MESMA função que a Cloud Function
  // do sorteio carrega (vendor/) antes de gravar. Uma implementação só, zero drift.
  _computeAdminUids(data) {
    return (typeof window !== 'undefined' && typeof window._computeAdminUids === 'function')
      ? window._computeAdminUids(data) : [];
  },

  // v1.8.62: memberUids[] — UIDs de todos os participantes + organizador.
  // Permite que usuários phone-only (sem email) sejam identificados nas
  // regras do Firestore, onde authEmail() retorna '' para esses usuários.
  // Delega pro cânone em js/views/persist-core.js — a MESMA função que a Cloud Function
  // do sorteio carrega (vendor/) antes de gravar. Uma implementação só, zero drift.
  _computeMemberUids(data) {
    return (typeof window !== 'undefined' && typeof window._computeMemberUids === 'function')
      ? window._computeMemberUids(data) : [];
  },

  /* ═══ ROTEAMENTO DE COLEÇÃO — o sandbox mora em `sandboxes`, não em `tournaments` ═══
   * (FIX.SANDBOX.P2, 2.1.87)
   *
   * ⛔ POR QUE O SANDBOX MUDOU DE COLEÇÃO — medido no Emulator com ESTE MESMO SDK:
   * enquanto ele vivia em `tournaments`, negar só o documento-pai não fechava nada — o
   * participante real continuava lendo inscritos, matches, opponentHistory, grupos,
   * checkedIn, woLog, history e results do sandbox por `get` direto (as regras dessas
   * subcoleções condicionam ao PAI por isPublic/autenticado e nunca olham `isSandbox`).
   * E a fuga não se fecha escopando `memberUids`, porque preservá-lo byte a byte é
   * exatamente o que o invariante do dono exige. A COLEÇÃO é o isolamento.
   *
   * O prefixo estrutural `sb_` é reservado para IDs de cópias, e o servidor ainda
   * valida isSandbox, dono e original. Isso cobre ações em deep link antes do ouvinte. */
  _ehSandbox(idOuT) {
    try {
      if (idOuT && typeof idOuT === 'object') return idOuT.isSandbox === true;
      var id = String(idOuT || '');
      if (!id) return false;
      if (id.indexOf('sb_') === 0) return true;
      if (window._sbIdsConhecidos && window._sbIdsConhecidos[id]) return true;
      var lista = (window.AppStore && window.AppStore.tournaments) || [];
      for (var i = 0; i < lista.length; i++) {
        if (String(lista[i].id) === id) return lista[i].isSandbox === true;
      }
      return false;
    } catch (e) { return false; }
  },

  /* A referência do DOCUMENTO do torneio, na coleção certa. */
  _tRef(idOuT) {
    var id = String((idOuT && idOuT.id) || idOuT || '');
    return this.db.collection(this._ehSandbox(idOuT) ? 'sandboxes' : 'tournaments').doc(id);
  },

  /* O nome da parte é único nas duas coleções. O placar vive em `matches`. */
  _subNome(idOuT, sub) {
    return String(sub);
  },

  /* A referência de uma SUBCOLEÇÃO do torneio, já roteada. */
  _tSub(idOuT, sub) { return this._tRef(idOuT).collection(this._subNome(idOuT, sub)); },

  // Hydrate the root and its split collections for rare summary fallbacks.
  // Reading only the root can make a split tournament look like it has no
  // participants or matches, even though the canonical data is in subcollections.
  async _loadCompleteTournamentFromServer(id) {
    var snap = await this._tRef(id).get({ source: 'server' });
    if (!snap.exists) return null;
    var tournament = snap.data() || {};
    tournament.id = tournament.id || snap.id || String(id);
    var split = typeof window !== 'undefined' ? window._tSplit : null;
    var parts = split && typeof split.partesDe === 'function' ? split.partesDe(tournament) : [];
    if (parts.length) tournament = await this._montaDeSubcolecoes(id, tournament, parts);
    if (typeof this._mergePlaceholderReservationsIntoRoster === 'function') {
      tournament = this._mergePlaceholderReservationsIntoRoster(tournament);
    }
    try {
      if (typeof window !== 'undefined' && typeof window._hydrateMonarchGroups === 'function') {
        window._hydrateMonarchGroups(tournament);
      }
    } catch (e) {}
    return typeof window !== 'undefined' && typeof window._projectTournamentPhasesForRead === 'function'
      ? window._projectTournamentPhasesForRead(tournament) : tournament;
  },

  // Referência de arquivo separada do pai: saves antigos de jogos não a sobrescrevem.
  async loadTournamentRegulationFile(tournamentId, revision) {
    return this._callFn('getTournamentRegulationFile', {
      tournamentId:String(tournamentId), sandbox:this._ehSandbox(tournamentId), revision:String(revision)
    }, {semLogin:true, falha:'Não foi possível abrir o regulamento.'});
  },

  async loadTournamentRegulation(tournamentId) {
    if (!this.db) throw new Error('Banco de dados indisponível.');
    var snap = await this._tRef(String(tournamentId)).collection('regulations').doc('current').get();
    return snap.exists ? snap.data() : null;
  },

  async loadTournamentRosterHistory(tournamentId) {
    return this._callFn('getTournamentRosterHistory', { tournamentId:String(tournamentId) },
      { semLogin:true, falha:'Não foi possível consultar o histórico de alterações do elenco.' });
  },

  async saveTournament(tourData, options) {
    if (tourData && (tourData._resumo === true || tourData.requiresFullRead === true)) throw new Error('Resumo de torneio é somente leitura; carregue o documento canônico antes de salvar.');
    if (!this.db) return;
    var docId = String(tourData.id);
    var cleanData = this._cleanUndefined(tourData);
    // A topologia oficial pertence ao sorteio do servidor. Merge preserva os
    // campos existentes mesmo em uma edição feita por uma loja antiga.
    delete cleanData.phaseBracketPlanV1;
    delete cleanData.phaseBracketPlanVersion;
    // Toda escrita legítima também promove o metadado de fases legado. A função é
    // lossless: preserva jogos/rodadas/placares e só substitui a descrição antiga
    // (Liga/Grupos) pelo contrato kind + classificação/eliminatória atual.
    if (typeof window._canonicalizeTournamentPhases === 'function') window._canonicalizeTournamentPhases(cleanData);
    /* `sync()` salva uma fotografia administrativa e passa `skipParticipants`.
     * Num sandbox dividido, essa fotografia NÃO é um mandato para reconciliar as
     * subcoleções: ela pode chegar antes de participants/matches/opponentHistory.
     * Tratar ausência como lista vazia apagou 152 inscritos da Confra.
     *
     * Este caminho preserva o documento-pai, mas não toca NENHUMA parte dividida nem
     * seus marcadores. Mudanças reais de placar/avanço passam sem skipParticipants,
     * depois de carregar as partes, e seguem pelo delta canônico abaixo. */
    if (options && options.skipParticipants && this._ehSandbox(docId)) {
      /* Sinal transitório, não-enumerável: não alcança o Firestore, mas impede que
       * o reconciliador abaixo interprete a fotografia administrativa como elenco. */
      Object.defineProperty(cleanData, '_syncSandboxSemPartes', { value: true, enumerable: false });
    ['participants', 'matches', 'opponentHistory', '_nPartes', '_nJogos', '_nGrupos',
      'nextDrawAt', '_faltamPesados', '_faltaOQue', '_montandoPesados'].forEach(function (k) {
        delete cleanData[k];
      });
    }
    this._foldMonarchGroups(cleanData); // Rei/Rainha: grava só matchIds (fonte única = round.matches)
    // ── CLASSIFICAÇÃO É DERIVADA: NÃO VAI PRO BANCO (2.0.120) ──────────────────
    // MEDIDO: `standings` estava gravado em 2 dos 39 torneios — 120 linhas, TODAS zeradas e
    // NENHUMA com uid. No Confra eram 12,5 KB, 16% do documento, dizendo "0 jogo disputado"
    // num torneio com 115 jogos. O cálculo sobre os mesmos dados dá 103 linhas, 95 com jogo
    // e 103 com uid. Guardar um derivado é guardar uma segunda versão da verdade, e foi essa
    // que apodreceu — ela nascia de um `_computeStandings` rodado antes dos jogos chegarem.
    // Agora a leitura passa por `window._standingsDoTorneio`, que recusa responder sem os
    // jogos em vez de devolver uma tabela zerada.
    // ⚠️ `merge:true` PRESERVA o campo ausente: omitir aqui para de reescrever e para de
    // trafegar, mas NÃO apaga o que já está gravado. Quem apaga é
    // `scripts/apagar-standings-do-doc.js`, rodado uma vez.
    // [[project_teto_do_documento_e_arquitetura_de_dados]] [[project_cache_pinta_mas_nao_decide]]
    delete cleanData.standings;
    // A tela No ar tem escrita própria pela Function de configuração. Uma cópia
    // antiga do torneio usada para salvar um jogo não pode devolver ao banco o
    // desenho de TV que o organizador já alterou em outra janela.
    delete cleanData.tvLayout;
    delete cleanData.tvScreens;
    delete cleanData.tvRotation;
    delete cleanData.tvResultVisibility;
    // ── IMAGEM NÃO VIAJA JUNTO COM PLACAR (1.9.49) ──────────────────────────────
    // MEDIDO nos documentos de produção: `logoData` + `coverPhotoData` são 62% do peso
    // de todos os torneios (602 KB de 966 KB). Num doc o par chega a 305 KB de 311 KB —
    // 98% —, com o torneio de verdade ocupando 1,3 KB.
    // Como TODO save mandava o objeto inteiro, registrar um placar (mudança de ~50 bytes)
    // reenviava os 211 KB do Confra, logo incluído — e devolvia esses 211 KB pra cada
    // listener aberto. Era escrita, banda e re-render pagos por uma imagem que não mudou.
    // `merge:true` PRESERVA no banco o campo que não vem: omitir aqui não apaga nada.
    // Quem realmente TROCA a imagem passa `withImages` — hoje só a criação/edição
    // (`AppStore.addTournament`) e o botão de trocar logo. Qualquer outro save carrega uma
    // cópia lida do próprio banco, então omitir é no-op semântico.
    if (!(options && options.withImages)) {
      delete cleanData.logoData;
      delete cleanData.coverPhotoData;
    } else {
      // ── A IMAGEM VAI PRO STORAGE, E O DOC GUARDA SÓ A URL (1.9.51) ────────────
      // Este é o ÚNICO ponto por onde imagem de torneio é gravada — criar, editar e o
      // botão de trocar logo passam todos por aqui. Concentrar em um lugar é o que
      // impede a divergência de 20 telas ([[feedback_unify_dual_entry_points]]).
      // `_subirImagemTorneio` devolve a própria URL quando o valor já é http(s), ou
      // seja: salvar sem mexer na imagem NÃO sobe nada de novo.
      var _pares = [['logoData', 'logoUrl', 'logo'], ['coverPhotoData', 'coverUrl', 'cover']];
      for (var _i = 0; _i < _pares.length; _i++) {
        var _campoVelho = _pares[_i][0], _campoNovo = _pares[_i][1], _tipo = _pares[_i][2];
        var _val = cleanData[_campoVelho] || cleanData[_campoNovo];
        if (!_val) { delete cleanData[_campoVelho]; continue; }
        try {
          var _url = await window._subirImagemTorneio(docId, _tipo, _val);
          if (_url) {
            cleanData[_campoNovo] = _url;
            // a base64 NUNCA volta pro doc — é o peso que a migração acabou de tirar
            delete cleanData[_campoVelho];
          } else {
            delete cleanData[_campoVelho];
          }
        } catch (e) {
          // upload falhou: preserva o que já está no banco em vez de gravar meia-imagem.
          // `merge:true` faz o campo ausente ser mantido — ver a nota acima.
          if (window._warn) window._warn('[saveTournament] upload da imagem falhou; campo preservado', e);
          delete cleanData[_campoVelho];
          delete cleanData[_campoNovo];
        }
      }
    }
    // When skipParticipants is true, exclude participants array to prevent
    // overwriting enrollments made by other users via transactions.
    // This is critical: sync() and organizer edits should NOT touch participants.
    if (options && options.skipParticipants) {
      delete cleanData.participants;
      // Also skip memberEmails — it's derived from participants, and
      // overwriting it here would wipe enrollments made concurrently.
      // adminEmails is not participant-derived, but we skip it too so the
      // sync() path never clobbers coHost changes made concurrently with a
      // stale local cache.
      delete cleanData.memberEmails;
      delete cleanData.adminEmails;
      delete cleanData.adminUids; // v2.8.79: idem — merge:true preserva o do banco
      // v1.9.84: idem memberUids — não tocar nesse path (merge:true preserva
      // o valor do banco). Sem o delete, um memberUids stale em memória poderia
      // ENCOLHER a lista e fazer participantes sumirem do listener deles.
      delete cleanData.memberUids;
    } else {
      // v1.2.2: memberEmails NÃO é mais escrito — identidade de membro é o uid (memberUids).
      // O campo saiu do schema; quem precisa do e-mail de alguém resolve pelo uid no perfil
      // (`loadUserProfile`). O `delete` não é decorativo: o doc carregado do banco ainda TRAZ o
      // campo, e sem isto o save o devolveria intacto — ele nunca sairia dos documentos.
      // Ver [[project_uid_primary_identity]].
      delete cleanData.memberEmails;
      /* ⛔⛔ OMITIR NÃO APAGA: `merge:true` PRESERVA O CAMPO AUSENTE (LGPD, 25/set/2026).
       *
       * Este é o erro que eu cometi e que a revisão pegou: eu tinha escrito `delete` nos três
       * campos de e-mail e ANUNCIADO que eles saíam do documento. `delete` só faz parar de
       * REESCREVER — nos 78 torneios já gravados o endereço continuava lá, intacto, público.
       * A prova estava neste mesmo arquivo, duas telas acima, escrita por mim: _"`merge:true`
       * PRESERVA no banco o campo que não vem: omitir aqui não apaga nada"_.
       *
       * ⇒ Aqui vai SENTINELA DE REMOÇÃO, que apaga de verdade. Efeito: cada gravação de um
       * torneio legado tira os três campos dele — a limpeza acontece pelo uso, sem migração e
       * sem janela. A migração da Parte 2 continua valendo para quem nunca mais for editado.
       *
       * ⛔ `adminUids` é quem a regra lê, e FICA. */
      this._apagarEmailDoDocPublico(cleanData);
      // Relações de organização e sua projeção são alteradas pela Function de co-host.
      // v1.9.84: memberUids TAMBÉM nunca encolhe — mesma lógica do memberEmails.
      // BUG reportado: depois do sorteio o torneio sumia para os participantes
      // (só aparecia pro organizador). Causa: o sorteio reconstrói
      // t.participants em duplas/bracket e às vezes o uid não sobrevive no
      // objeto do time → _computeMemberUids retornava só o organizador, o
      // listener `where(memberUids array-contains uid)` parava de devolver o
      // torneio e ele desaparecia da tela do participante. Merge prev+new
      // garante que um uid, uma vez membro, nunca é removido por um save.
      // SANDBOX é a EXCEÇÃO ao "nunca encolhe": no SB o memberUids é SUBSTITUÍDO pelos uids
      // do dev (sem união), senão os uids reais copiados na clonagem ressuscitariam a cada
      // save e o Firestore voltaria a entregar o SB no listener de todo participante.
      var _newUids  = this._computeMemberUids(cleanData);
      var _prevUids = Array.isArray(tourData.memberUids) ? tourData.memberUids : [];
      cleanData.memberUids = window._mergeMemberUids(cleanData, _prevUids, _newUids);
      if (cleanData.testModeEnabled === true) cleanData.refereeUids = [];
    }
    // v4.5.85 (ITEM 3 · Fase 4): SANITIZA identidade — não grava nome de quem tem uid
    // (resolve do perfil vivo); guest sem uid mantém o nome. Opera na CÓPIA (cleanData),
    // nunca no tourData em memória. memberEmails/memberUids já foram computados acima.
    if (typeof window !== 'undefined' && typeof window._stripStoredNamesForUidEntries === 'function') {
      if (Array.isArray(cleanData.participants)) cleanData.participants = window._stripStoredNamesForUidEntries(cleanData.participants);
      if (Array.isArray(cleanData.standbyParticipants)) cleanData.standbyParticipants = window._stripStoredNamesForUidEntries(cleanData.standbyParticipants);
      if (Array.isArray(cleanData.waitlist)) cleanData.waitlist = window._stripStoredNamesForUidEntries(cleanData.waitlist);
    }
    // W.O. de contas também é uma relação por UID. Este write door recebe snapshots
    // antigos de abas abertas; sem a limpeza aqui, um save posterior ressuscita nomes
    // que a Function já havia removido do claim/ausência/histórico.
    if (typeof window !== 'undefined' && typeof window._stripStoredWoAccountLabels === 'function') {
      cleanData = window._stripStoredWoAccountLabels(cleanData);
    }
    if (typeof window !== 'undefined' && typeof window._stripStoredOrganizationAccountLabels === 'function') {
      cleanData = window._stripStoredOrganizationAccountLabels(cleanData);
    }
    // v1.4.30: CHOKE POINT da cura de rótulo cru — "Jogador sem perfil (…)" gravado em
    // m.p1/m.p2/team1/team2 por corrida de cache no sorteio/integração é reescrito pro
    // nome vivo em TODO save que passa aqui com o perfil resolvível. Best-effort.
    try {
      if (typeof window !== 'undefined' && typeof window._cureRawMatchLabels === 'function') window._cureRawMatchLabels(cleanData);
    } catch (_lblErr) { /* cura nunca derruba o save */ }
    // v2.6.74: nextDrawAt — ms epoch do próximo sorteio devido (ver _nextOwedDrawMs).
    // É o índice que o autoDraw do servidor consulta com where('nextDrawAt','<=',now)
    // pra disparar perto da hora exata sem varrer a coleção toda. Recalculado em TODO
    // save (cria/edita/sorteio do cliente/manual), derivado do MESMO helper do servidor.
    // Quando não há sorteio devido (manual, sem data, encerrado, etc.) remove o campo
    // pra não deixar valor stale travando a query. Best-effort: se o helper não estiver
    // carregado, o reconciliador do servidor seta como fallback.
    try {
      if (typeof window._nextOwedDrawMs === 'function') {
        var _owed = window._nextOwedDrawMs(cleanData);
        if (typeof _owed === 'number') {
          cleanData.nextDrawAt = _owed;
        } else if (typeof firebase !== 'undefined' && firebase.firestore) {
          cleanData.nextDrawAt = firebase.firestore.FieldValue.delete();
        }
      }
    } catch (_ndErr) { /* nextDrawAt é otimização; nunca derruba o save */ }
    // v3.0.x: BLINDAGEM CONTRA PERDA DE CONFIG MULTI-FASE. Mesma filosofia do
    // memberEmails/memberUids acima (um cache velho NUNCA encolhe a config). Bug grave:
    // um save stale/parcial (outra aba/sessão que carregou ANTES da config, ou edição que
    // não renderizou o construtor de fases) chegava com phases=null + reiRainha/
    // allowSelfDeactivation no DEFAULT e, via merge, ZERAVA o construtor de fases do torneio
    // (Confra: 2 fases + Rei/Rainha + "deixar de fora" sumiam horas depois, SEM auto-draw).
    // Regra: se o save de entrada NÃO é multi-fase mas o doc no BANCO é, preserva a config
    // do banco (fonte da verdade). EXCEÇÃO: quando o organizador remove/reduz fases DE
    // PROPÓSITO no construtor, o save chega com _allowConfigReset=true (ou options) e a
    // redução é permitida — o guard só barra o que NÃO pretendia tocar (stale/bug).
    // ── v1.7.26 · O ELENCO E A FILA NUNCA ENCOLHEM POR ACIDENTE ────────────────
    // INCIDENTE (Confra, 02/ago/2026): o Gersom se inscreveu em 01/08 18:34, recebeu o
    // lembrete das 09:00 do dia seguinte — e a CF do lembrete itera `t.participants` NO
    // SERVIDOR, então ele estava no elenco — e às 19:00 não estava no sorteio. Não se
    // desinscreveu (essa ação notifica o organizador; não há notificação nenhuma). Sumiu
    // em silêncio e ficou dois dias fora do torneio.
    //
    // CAUSA ESTRUTURAL: este método grava o doc INTEIRO com merge, e há ~65 pontos no app
    // chamando `saveTournament(t)` com um `t` vindo da memória. Qualquer um com cópia
    // atrasada apaga quem entrou depois — sem erro, sem log, sem rastro. `skipParticipants`
    // existe pra isso e o comentário lá em cima promete que "organizer edits" não tocam em
    // participants; SÓ o `sync()` passa a flag. Promessa que o código não cumpria.
    //
    // A DOUTRINA (a mesma do memberUids acima, que já é "NUNCA ENCOLHE"): tirar alguém é
    // ATO DECLARADO. Todo save pode mexer nos CAMPOS de um inscrito à vontade, mas nenhum
    // faz alguém desaparecer — o ausente volta do doc fresco.
    //
    // Compara por UID, nunca por posição: dupla carrega dois uids (p1Uid/p2Uid) e
    // `_participantUids` os enxerga. É isso que faz o SORTEIO — que funde dois solos numa
    // dupla — não disparar restauração e duplicar o elenco a cada rodada.
    // Entrada SEM uid (fictício) não é protegida: não há identidade estável pra casar, e
    // inventar uma casaria homônimos. Limitação declarada e coberta por teste.
    //
    // ⚠️ MODO DE FALHA ESCOLHIDO: se um caminho legítimo de remoção esquecer a flag, a
    // pessoa CONTINUA inscrita e o console grita (+ Sentry). O contrário — sumir calado —
    // é o que custou dois dias de torneio a alguém.
    // ── v1.8.1 · INSCRIÇÃO SÓ-OTIMISTA NÃO VIRA INSCRITO ──────────────────────────
    // O cliente empurra a pessoa em `t.participants` ANTES de falar com o servidor, pra a
    // tela responder na hora, e desfaz quando a resposta chega. Se a resposta NUNCA chega
    // (4G caindo na quadra, aba fechada, timeout), o push ficava — e qualquer save
    // posterior o gravava. A pessoa virava "inscrita" sem nunca ter passado pela LISTA DE
    // ESPERA, que é onde a regra da 1.6.86 manda quem chega depois do sorteio: ficava no
    // elenco, fora de qualquer grupo, INVISÍVEL na rodada e nunca chamada.
    // Foi a causa-raiz de M.Delia Fernandez, Marcos Alvarez e Debora Castello no Confra —
    // achada em 10/ago depois de eliminar, por medição, inscrição manual, o bug do toggle,
    // a proteção do elenco, a CF, o fallback e a promoção por formação de grupo.
    // ⚠️ Aqui é o lugar certo: o CHOKE POINT. Quem grava inscrição de verdade é a CF (ou a
    // transação de fallback), e ambas devolvem o array AUTORITATIVO — que não tem a marca.
    // ⚠️ E isto NÃO briga com o guard "o elenco nunca encolhe": ele restaura quem está no
    // BANCO e sumiu do save; uma inscrição só-otimista nunca chegou ao banco.
    try {
      if (Array.isArray(cleanData.participants)) {
        cleanData.participants = cleanData.participants.filter(function (p) {
          return !(p && typeof p === 'object' && p._pendingEnroll);
        }).map(function (p) {
          if (p && typeof p === 'object' && '_pendingEnroll' in p) {
            var c = {}; for (var k in p) if (k !== '_pendingEnroll' && Object.prototype.hasOwnProperty.call(p, k)) c[k] = p[k];
            return c;                                  // marca é transiente: nunca persiste
          }
          return p;
        });
      }
    } catch (_peErr) { /* nunca derruba o save */ }

    var _allowRosterRemoval = !!(options && options.allowRosterRemoval) || cleanData._allowRosterRemoval === true;
    delete cleanData._allowRosterRemoval; // flag transiente — nunca persistir no doc
    var _tocaElenco = Array.isArray(cleanData.participants);
    var _tocaFila   = Array.isArray(cleanData.standbyParticipants) || Array.isArray(cleanData.waitlist);
    if ((_tocaElenco || _tocaFila) && !_allowRosterRemoval) {
      try {
        var _uidsOf = (typeof window !== 'undefined' && typeof window._participantUids === 'function')
          ? window._participantUids
          : function (p) { return (p && p.uid) ? [p.uid] : []; };
        var _rSnap = await this._tRef(docId).get();
        var _banco = _rSnap.exists ? (_rSnap.data() || {}) : null;
        if (_banco) {
          // ── v1.9.87 · O JOGADOR FICTÍCIO TAMBÉM PRECISA SER PROTEGIDO ─────────
          // Pergunta do dono (20/ago/2026): _"se deixarem o app aberto e depois de muito
          // tempo salvarem um placar, não corremos o risco de sobrescrever uma cópia
          // antiga apagando o que outros lançaram nesse meio tempo?"_ — MEDIDO no
          // emulador (tests/concurrency, ALVO 9): placar, elenco, presença, W.O. e
          // suplentes sobrevivem, MAS quem estava na LISTA DE ESPERA sem uid sumia.
          // A causa: os guards casavam SÓ por uid e ignoravam entrada string
          // (`typeof p !== 'object'` → return), que é como o app guarda jogador
          // FICTÍCIO — gente sem conta, que o organizador digita. A limitação estava
          // declarada ("sem identidade estável pra casar"), mas era conservadora demais:
          // dentro deste guard, remover de propósito JÁ exige `allowRosterRemoval`, então
          // restaurar por NOME não desfaz ato nenhum do organizador. O risco de homônimo
          // exato existe e é menor que o de apagar quem está esperando pra jogar.
          var _chavesDe = function (p) {
            if (!p) return [];
            if (typeof p === 'string') {
              var n = p.trim().toLowerCase();
              return n ? ['nome:' + n] : [];
            }
            if (typeof p !== 'object') return [];
            var us = _uidsOf(p).filter(Boolean);
            if (us.length) return us;
            var nm = String(p.displayName || p.name || '').trim().toLowerCase();
            return nm ? ['nome:' + nm] : [];
          };

          var _restored = [];
          // Quem está no elenco DEPOIS deste save (o incoming quando ele traz elenco; o do
          // banco quando não traz). É a régua que reconhece PROMOÇÃO logo abaixo.
          var _noElenco = {};
          (Array.isArray(cleanData.participants) ? cleanData.participants
            : (Array.isArray(_banco.participants) ? _banco.participants : [])
          ).forEach(function (p) {
            _chavesDe(p).forEach(function (u) { if (u) _noElenco[u] = 1; });
          });

          // Quem está na FILA depois deste save — mesma régua do elenco acima: o incoming
          // quando ele traz o campo, o banco quando não traz (um save que só mexe no elenco
          // não afirma nada sobre a fila).
          var _naFilaDepois = {};
          ['standbyParticipants', 'waitlist'].forEach(function (campo) {
            (Array.isArray(cleanData[campo]) ? cleanData[campo]
              : (Array.isArray(_banco[campo]) ? _banco[campo] : [])
            ).forEach(function (p) {
              _chavesDe(p).forEach(function (u) { if (u) _naFilaDepois[u] = 1; });
            });
          });

          // ELENCO: ninguém SOME sem `allowRosterRemoval` — mas SAIR PRA FILA não é sumir.
          //
          // ⚠️ v1.7.72 — A REGRA AQUI ERA "TEM QUE CONTINUAR NO ELENCO", E ISSO DESFAZIA
          // O TOGGLE DA PESSOA. Reproduzido a partir do vídeo da Ana Ribeiro (07/ago/2026):
          // ela ligava "Ativado" e ele voltava sozinho pra "Desativado", quatro vezes. O
          // rastro estava no próprio doc, nos segundos do vídeo — quatro linhas de
          // "Protecao automatica: um save chegou sem 1 pessoa(s)... (participants)".
          // O que acontecia: `_toggleLigaActive` faz o certo (v1.6.86) e move a pessoa de
          // `participants` pra `standbyParticipants`; este guard lia o movimento como perda,
          // restaurava a entrada COMO ESTÁ NO BANCO — ou seja, com `ligaActive:false` — e
          // ainda a deixava nos DOIS lugares (por isso "Sair da lista de espera" convivia
          // com "você está inscrito").
          //
          // A doutrina certa já existia no `mutateTournament` (v1.7.28), que corrigiu este
          // mesmo engano porque a versão "tem que ficar no elenco" QUEBRAVA O W.O.:
          // ninguém pode sumir de TODAS as listas; ONDE a pessoa está é assunto de quem
          // move. Eram duas regras para o mesmo invariante — e a divergência era o bug.
          if (_tocaElenco && Array.isArray(_banco.participants)) {
            _banco.participants.forEach(function (p) {
              var us = _chavesDe(p);                               // uid, ou nome se fictício
              if (!us.length) return;
              if (us.some(function (u) { return _noElenco[u]; })) return;
              if (us.some(function (u) { return _naFilaDepois[u]; })) return;   // MOVIDO pra fila
              cleanData.participants.push(p);                       // volta como está no banco
              us.forEach(function (u) { _noElenco[u] = 1; });
              _restored.push(us[0] + ' (participants)');
            });
          }

          // FILA: depois do sorteio é ONDE AS PESSOAS ESPERAM (v1.6.86) — e some sem
          // ninguém notar, porque quem espera não tem jogo pra sentir falta.
          // NÃO exige flag: a saída legítima da fila é PROMOÇÃO, e promoção tem marca
          // própria — a pessoa passa a estar no elenco. Quem sumiu da fila SEM aparecer no
          // elenco não foi promovido, foi perdido. Assim as dezenas de caminhos de promoção
          // (W.O., formação de grupo, substituição) seguem funcionando sem marcar nenhum.
          ['standbyParticipants', 'waitlist'].forEach(function (campo) {
            if (!Array.isArray(cleanData[campo]) || !Array.isArray(_banco[campo]) || !_banco[campo].length) return;
            var _naFila = {};
            cleanData[campo].forEach(function (p) {
              _chavesDe(p).forEach(function (u) { if (u) _naFila[u] = 1; });
            });
            _banco[campo].forEach(function (p) {
              var us = _chavesDe(p);                               // uid, ou nome se fictício
              if (!us.length) return;
              if (us.some(function (u) { return _naFila[u]; })) return;
              if (us.some(function (u) { return _noElenco[u]; })) return;   // PROMOVIDO
              cleanData[campo].push(p);
              us.forEach(function (u) { _naFila[u] = 1; });
              _restored.push(us[0] + ' (' + campo + ')');
            });
          });

          // ── HISTÓRICO É APPEND-ONLY, e por isso não pode encolher tampouco ────
          // Reconstruir o sumiço do Gersom custou uma tarde porque NÃO HÁ RASTRO de quem
          // mexe no elenco — tive que inferir por notificações. O histórico é o rastro, e
          // ele vive no MESMO doc, sujeito ao MESMO save atrasado: registrar o incidente
          // numa lista que o próximo save apaga não registra nada. Une pelo par
          // (date+message) — nunca some linha, e reescrever a mesma não duplica.
          if (Array.isArray(_banco.history) && _banco.history.length) {
            var _hIn = Array.isArray(cleanData.history) ? cleanData.history : [];
            var _hKey = function (e) { return String((e && e.date) || '') + '|' + String((e && e.message) || ''); };
            var _vistos = {};
            _hIn.forEach(function (e) { _vistos[_hKey(e)] = 1; });
            var _perdidas = _banco.history.filter(function (e) { return !_vistos[_hKey(e)]; });
            if (_perdidas.length) {
              cleanData.history = _perdidas.concat(_hIn);
            }
          }

          if (_restored.length) {
            // O incidente vira LINHA NO HISTÓRICO, não só log de console: console some
            // quando a aba fecha, e foi justamente a falta de rastro que fez este caso
            // levar uma tarde pra ser reconstruído. Anexa ao histórico do BANCO (já unido
            // acima), nunca ao da cópia que chegou — ela é a atrasada.
            if (!Array.isArray(cleanData.history)) cleanData.history = Array.isArray(_banco.history) ? _banco.history.slice() : [];
            cleanData.history.push({
              date: new Date().toISOString(),
              message: 'Protecao automatica: um save chegou sem ' + _restored.length +
                ' pessoa(s) e elas foram restauradas (' + _restored.join(', ') + ').'
            });
            // Barulhento de propósito: é o sinal de que existe caminho gravando lista
            // atrasada. Silenciar seria repetir o bug numa camada acima.
            if (window._warn) window._warn('[saveTournament] LISTA PROTEGIDA em ' + docId + ': o save chegou sem ' +
              _restored.length + ' pessoa(s) e elas foram RESTAURADAS do banco — ' + _restored.join(', ') +
              '. Se a remoção era intencional, o caminho precisa passar allowRosterRemoval.');
            try { if (typeof window._captureException === 'function') window._captureException(new Error('roster shrink blocked: ' + docId + ' (' + _restored.join(', ') + ')')); } catch (_se) {}
          }
        }
      } catch (_rgErr) { /* o guard nunca derruba o save */ }
    }


    // ── v1.7.30 · PLACAR LANÇADO NUNCA É APAGADO POR UM SAVE QUE NÃO É DE PLACAR ──
    // MEDIDO contra o doc real do Confra: um save do organizador (editar o torneio) com
    // cópia lida ANTES de alguém lançar um resultado gravava `rounds` da memória e o
    // placar voltava a `null x null`. Mesma família do sumiço do Gersom (v1.7.26) — lista
    // compartilhada gravada inteira a partir de estado velho —, só que atinge o dado que
    // as pessoas acabaram de produzir na quadra, que é o pior de todos pra perder.
    // O guard do elenco não pegava isso: ele protege listas de PESSOAS, e o placar mora
    // em `rounds[].matches[]` / `matches[]` / `groups[].matches[]`.
    //
    // REGRA: quem tem placar no banco e chega SEM placar no save é REGRESSÃO — o jogo
    // volta como está no banco. Corrigir placar segue livre (chega COM valor, vence o
    // que chegou). Apagar de propósito passa a exigir `allowScoreClear`.
    // Casa por `id` do jogo, nunca por posição: sorteio e rodada extra reordenam.
    var _allowScoreClear = !!(options && options.allowScoreClear) || cleanData._allowScoreClear === true;
    delete cleanData._allowScoreClear;
    if (!_allowScoreClear) {
      try {
        var _snapP = await this._tRef(docId).get();
        if (_snapP.exists) {
          var _bancoP = _snapP.data() || {};
          var _temPlacar = function (m) {
            return !!(m && (m.winner || m.scoreP1 != null || m.scoreP2 != null ||
                            (Array.isArray(m.sets) && m.sets.length)));
          };
          // índice id→jogo do BANCO, varrendo as três formas onde jogo mora
          var _idx = {};
          var _varre = function (t, fn) {
            (Array.isArray(t.matches) ? t.matches : []).forEach(fn);
            (Array.isArray(t.rounds) ? t.rounds : []).forEach(function (r) {
              (r && Array.isArray(r.matches) ? r.matches : []).forEach(fn);
            });
            (Array.isArray(t.groups) ? t.groups : []).forEach(function (g) {
              (g && Array.isArray(g.matches) ? g.matches : []).forEach(fn);
            });
          };
          _varre(_bancoP, function (m) { if (m && m.id != null && _temPlacar(m)) _idx[String(m.id)] = m; });
          var _revertidos = [];
          if (Object.keys(_idx).length) {
            _varre(cleanData, function (m) {
              if (!m || m.id == null) return;
              var b = _idx[String(m.id)];
              if (!b || _temPlacar(m)) return;              // sem placar no banco, ou veio COM: nada a fazer
              // devolve os campos de RESULTADO; o resto do jogo (slots, rótulos) fica como veio
              ['scoreP1', 'scoreP2', 'winner', 'sets', 'setsWonP1', 'setsWonP2',
               'totalGamesP1', 'totalGamesP2', 'pendingResult', 'resultAt'].forEach(function (k) {
                if (b[k] !== undefined) m[k] = b[k];
              });
              _revertidos.push(String(m.id));
            });
          }
          if (_revertidos.length) {
            if (window._warn) window._warn('[saveTournament] PLACAR PROTEGIDO em ' + docId + ': o save chegou sem o resultado de ' +
              _revertidos.length + ' jogo(s) que JÁ TÊM placar no banco — restaurados (' + _revertidos.join(', ') + ').');
            try { if (typeof window._captureException === 'function') window._captureException(new Error('score wipe blocked: ' + docId + ' (' + _revertidos.length + ')')); } catch (_se) {}
            if (!Array.isArray(cleanData.history)) cleanData.history = Array.isArray(_bancoP.history) ? _bancoP.history.slice() : [];
            cleanData.history.push({ date: new Date().toISOString(),
              message: 'Protecao automatica: um save chegou sem o placar de ' + _revertidos.length +
                ' jogo(s) ja lancado(s) e eles foram restaurados.' });
          }

          // ── v1.7.32 · O QUE O JOGO JÁ GANHOU NÃO SOME, E A CHAVE NÃO ENCOLHE ──
          // O guard acima devolve o PLACAR de um jogo que veio sem ele. Não cobria o
          // jogo que NÃO VEIO, nem o que o jogo ganhou fora do placar. MEDIDO contra o
          // doc real do Confra, o save atrasado do organizador destruía CINCO coisas:
          // a rodada 2 recém-criada, um jogo de entrada tardia, o link do grupo de
          // WhatsApp, o horário combinado e a substituição por W.O.
          //
          // DUAS regras, desenhadas pra não atrapalhar quem apaga de propósito:
          //
          // (a) CAMPOS ADITIVOS de um jogo (link do grupo, horário combinado) só nascem
          //     pelo fluxo deles e nunca são "desmarcados" num save de outra coisa —
          //     então um save que chega sem eles está desatualizado, não decidindo.
          //
          // (b) SUMIÇO. Aqui está a distinção que evita 6 bandeiras espalhadas pelos
          //     pontos de reset: um RESET zera (`rounds: []`), um save atrasado traz
          //     MENOS rodadas — nunca zero. Então N→0 passa livre (é o re-sorteio, o
          //     reset do sandbox, o construtor de formato) e só 0<M<N é recusado.
          //     Dentro de uma rodada que sobreviveu, o jogo que sumiu volta — com DUAS
          //     exceções, tiradas de quem realmente apaga jogo no app (varri os 10
          //     pontos): (i) `isSitOut` — `_removeSitOut` (liga-substitution) e `_isRem`
          //     (bracket-logic) só apagam MARCADOR de folga, e ressuscitá-lo quebraria o
          //     W.O.; (ii) save que ACRESCENTA jogo novo — os outros 8 pontos são o motor
          //     reescrevendo a chave (re-sorteio, repescagem, chaves-adapter), e ele
          //     sempre gera jogo junto. Save atrasado só PERDE, nunca traz id novo.
          //     Na dúvida (o motor está reescrevendo), o guard sai de cena.
          //
          // ⚠️ NÃO cobre o slot reescrito (a substituição por W.O. desfeita, caso 3 da
          // medição): os dois lados escrevem o MESMO campo com dado igualmente válido e
          // não há como saber qual é o mais novo sem versionar o jogo. Fica anotado.
          // 'scheduledKind' (2.0.75) entra junto com os irmãos: é a ORIGEM da data
          // (estimate/organizer/consensus) e viaja SEMPRE com o scheduledAt. Fora daqui,
          // um save atrasado devolveria a data sem a origem — e a grade estimada, que só
          // pode sobrescrever 'estimate', passaria a achar que tudo foi combinado.
          var _ADITIVOS = ['waGroup', 'schedule', 'scheduledAt', 'scheduledBy', 'scheduledKind'];
          // índice COMPLETO do banco (o de cima só tem quem tem placar) + onde cada um mora
          var _ondeMora = {};
          var _idxAll = {};
          (Array.isArray(_bancoP.matches) ? _bancoP.matches : []).forEach(function (m) {
            if (m && m.id != null) { _idxAll[String(m.id)] = m; _ondeMora[String(m.id)] = { tipo: 'matches' }; }
          });
          (Array.isArray(_bancoP.rounds) ? _bancoP.rounds : []).forEach(function (r, ri) {
            (r && Array.isArray(r.matches) ? r.matches : []).forEach(function (m) {
              if (m && m.id != null) { _idxAll[String(m.id)] = m; _ondeMora[String(m.id)] = { tipo: 'rounds', i: ri, round: (r.round != null ? r.round : ri) }; }
            });
          });
          (Array.isArray(_bancoP.groups) ? _bancoP.groups : []).forEach(function (g, gi) {
            (g && Array.isArray(g.matches) ? g.matches : []).forEach(function (m) {
              if (m && m.id != null) { _idxAll[String(m.id)] = m; _ondeMora[String(m.id)] = { tipo: 'groups', i: gi }; }
            });
          });

          // (a) devolve os campos aditivos nos jogos que VIERAM
          var _aditRest = [];
          _varre(cleanData, function (m) {
            if (!m || m.id == null) return;
            var b = _idxAll[String(m.id)];
            if (!b) return;
            _ADITIVOS.forEach(function (k) {
              if (b[k] != null && m[k] == null) { m[k] = b[k]; _aditRest.push(String(m.id) + '·' + k); }
            });
          });

          // ⚠️ v1.8.0 — CALCULADO AQUI, ANTES DE (b1). Estava lá embaixo, em (b2), e o guard
          // de GRUPO que entrou nesta versão o lia ANTES de existir: `undefined` → o guard
          // achava que NUNCA era o motor e restaurava grupo durante o re-sorteio. Mesma
          // armadilha de zona morta que o `db` da CF deu hoje — a ordem é parte da regra.
          var _vistos = {};
          _varre(cleanData, function (m) { if (m && m.id != null) _vistos[String(m.id)] = 1; });
          // o save TROUXE jogo que o banco não tem ⇒ é o motor reescrevendo a chave: sai de cena
          var _motorReescrevendo = Object.keys(_vistos).some(function (id) { return !_idxAll[id]; });

          // (b1) rodada que sumiu — só quando o save NÃO zerou (zerar é reset declarado pela forma)
          var _rodVolt = [], _grpVolt = [];
          if (Array.isArray(cleanData.rounds) && Array.isArray(_bancoP.rounds) &&
              cleanData.rounds.length > 0 && cleanData.rounds.length < _bancoP.rounds.length) {
            var _temR = {};
            cleanData.rounds.forEach(function (r, i) { _temR[String(r && r.round != null ? r.round : i)] = 1; });
            _bancoP.rounds.forEach(function (r, i) {
              var k = String(r && r.round != null ? r.round : i);
              if (_temR[k]) return;
              cleanData.rounds.push(r); _rodVolt.push(k);
            });
            if (_rodVolt.length) {
              cleanData.rounds.sort(function (a, b) {
                return (a && a.round != null ? a.round : 0) - (b && b.round != null ? b.round : 0);
              });
            }
          }

          // ── v1.8.0 · (b1½) O GRUPO QUE SUMIU ───────────────────────────────────────
          // O guard cobria RODADA (b1) e JOGO (b2) e deixava o GRUPO de fora — a única
          // menção a `monarchGroups` no arquivo era um comentário. MEDIDO no Confra: a
          // formação por espera promove as 4 pessoas pro elenco e as tira da fila; um save
          // atrasado devolvia `rounds` sem o grupo, e como `participants` NÃO encolhe
          // (1.7.26) a promoção sobrevivia e o grupo não. Sobrava gente no elenco, fora de
          // qualquer grupo, INVISÍVEL na rodada — foi o estado de M.Delia, Marcos e Debora.
          // Metade da operação persistindo é pior que nenhuma: nenhum caminho do app produz
          // esse estado, então nada o conserta sozinho.
          // Mesma régua dos outros: o motor reescrevendo (`_motorReescrevendo`, id de jogo
          // novo) sai de cena, e rodada zerada é reset declarado pela FORMA.
          if (!_motorReescrevendo && Array.isArray(cleanData.rounds)) {
            (Array.isArray(_bancoP.rounds) ? _bancoP.rounds : []).forEach(function (rb, ri) {
              var gb = (rb && Array.isArray(rb.monarchGroups)) ? rb.monarchGroups : [];
              if (!gb.length) return;
              var rk = (rb.round != null ? rb.round : ri);
              var rs = null;
              for (var _i = 0; _i < cleanData.rounds.length; _i++) {
                var _c = cleanData.rounds[_i];
                if (!_c) continue;
                if (_c.round != null ? _c.round === rk : _i === ri) { rs = _c; break; }
              }
              if (!rs) return;                       // a rodada inteira sumiu → (b1) cuida
              if (!Array.isArray(rs.monarchGroups)) rs.monarchGroups = [];
              var _tem = {};
              rs.monarchGroups.forEach(function (g, gi) {
                if (g) _tem[String(g.groupIdx != null ? g.groupIdx : gi)] = 1;
              });
              gb.forEach(function (g, gi) {
                var k = String(g && g.groupIdx != null ? g.groupIdx : gi);
                if (_tem[k]) return;
                rs.monarchGroups.push(g);
                _grpVolt.push(rk + '/' + k);
              });
            });
          }

          // (b2) jogo que sumiu de uma rodada/grupo que sobreviveu
          // ⚠️ `_vistos` recalculado AQUI, sobre o estado JÁ restaurado por (b1)/(b1½). Ele
          // chegou a ser compartilhado com o cálculo de `_motorReescrevendo` lá em cima, e
          // isso duplicava jogo: a rodada restaurada por (b1) traz os jogos dela, mas o
          // conjunto antigo não os conhecia e (b2) os empurrava de novo.
          var _vistos = {};
          _varre(cleanData, function (m) { if (m && m.id != null) _vistos[String(m.id)] = 1; });
          // v1.7.95 — O SAVE ESTÁ PROVADAMENTE ATRASADO? O contador de DOCUMENTO responde.
          // `rosterRev` sobe a cada troca de escalação ACEITA. Quem leu o doc DEPOIS do
          // W.O. carrega o valor atual; a cópia atrasada carrega um ANTERIOR (ou nenhum).
          // Lido AQUI, antes do bloco de carimbo lá embaixo reescrever `cleanData.rosterRev`.
          var _revBanco = (typeof _bancoP.rosterRev === 'number') ? _bancoP.rosterRev : null;
          var _revSave  = (typeof cleanData.rosterRev === 'number') ? cleanData.rosterRev : null;
          var _saveAtrasadoPorRev = (_revBanco != null && (_revSave == null || _revSave < _revBanco));

          var _jogoVolt = [];
          if (!_motorReescrevendo) Object.keys(_idxAll).forEach(function (id) {
            if (_vistos[id]) return;
            var b = _idxAll[id];
            // A FOLGA é a 4ª estrutura do W.O. — e é ELA que a lista "⚠️ W.O. (N)" lê
            // (`sitOutReason==='wo'`), além de carregar os 0 pts da rodada. Deixá-la sumir
            // SEMPRE apagava a penalidade num save atrasado. Mas ela também some
            // LEGITIMAMENTE quando alguém reverte o W.O. — é por isso que a exceção existe.
            // O que separa os dois é o contador acima: só volta quando o save é provadamente
            // de antes da última troca aceita. Folga comum (inativo/remainder) segue livre.
            if (b && b.isSitOut) {
              if (b.sitOutReason !== 'wo' || !_saveAtrasadoPorRev) return;
            }
            var onde = _ondeMora[id] || {};
            var alvo = null;
            if (onde.tipo === 'matches') {
              if (!Array.isArray(cleanData.matches)) cleanData.matches = [];
              alvo = cleanData.matches;
            } else if (onde.tipo === 'rounds' && Array.isArray(cleanData.rounds)) {
              var r = null;
              for (var _ri = 0; _ri < cleanData.rounds.length; _ri++) {
                var _c = cleanData.rounds[_ri];
                if (_c && _c.round != null ? _c.round === onde.round : _ri === onde.i) { r = _c; break; }
              }
              if (r) { if (!Array.isArray(r.matches)) r.matches = []; alvo = r.matches; }
            } else if (onde.tipo === 'groups' && Array.isArray(cleanData.groups) && cleanData.groups[onde.i]) {
              var g = cleanData.groups[onde.i];
              if (!Array.isArray(g.matches)) g.matches = [];
              alvo = g.matches;
            }
            if (!alvo) return;                                // sem onde pousar: não inventa lugar
            alvo.push(b); _jogoVolt.push(id);
          });

          // ── v1.7.33 · TROCA DE JOGADOR NO JOGO: o mais NOVO vence ────────────────
          // Este era o caso 5 da medição e o único que eu tinha dado como insolúvel: o
          // suplente entra pelo W.O., o organizador salva uma cópia velha, e a
          // substituição é DESFEITA. Os dois lados escrevem o MESMO campo com dado
          // igualmente válido — sem saber QUANDO cada um escreveu, não há como decidir.
          //
          // A informação que faltava é um carimbo, e ele nasce AQUI em vez de nos 10
          // pontos que mexem em slot (draw, phases, bracket-logic, liga-substitution):
          // comparo a escalação que chegou com a do banco e, se mudou, carimbo
          // `rosterAt`. Assim toda troca se carimba sozinha e nenhum call site precisa
          // saber que o carimbo existe — a lição do `_repairTournaments`, onde manter
          // lista à mão sempre esquece o campo novo.
          //
          // Decisão: mudou E o banco tem carimbo MAIS NOVO que o do save ⇒ o save é
          // atrasado, a escalação do banco volta. Primeira troca da vida (banco sem
          // carimbo) é aceita e carimbada. Duas trocas legítimas em sequência também
          // passam: quem leu DEPOIS da primeira carrega o carimbo dela.
          //
          // v1.7.91 — DUAS correções neste guard, as duas medidas no incidente da
          // Denise → Carol (Confra, 09–10/ago): a substituição foi aplicada, conferida
          // no banco, e ~2h depois um save atrasado a desfez — com o dono SEM INTERNET,
          // ou seja não foi ato de ninguém, foi uma aba com cópia velha gravando.
          //   (1) o carimbo agora nasce TAMBÉM na transação (ver `_stampRosterChanges`).
          //       Era o buraco principal: W.O., substituição e formação de grupo passam
          //       TODOS pela transação, então a troca ia pro banco sem carimbo e o save
          //       atrasado era aceito como "primeira troca da vida".
          //   (2) o guard agora cobre o ELENCO DO GRUPO, não só o slot do jogo — a
          //       classificação sai de `monarchGroups[g].players[]`, então proteger só
          //       os jogos deixava a tela mostrando o ausente na tabela.
          var self = this;
          var _bancoUnits = {};
          this._eachRosterUnit(_bancoP, function (u, key, tipo) { _bancoUnits[key] = u; });
          var _slotRev = [], _slotNovo = 0, _agora = Date.now();
          if (!_motorReescrevendo) this._eachRosterUnit(cleanData, function (u, key, tipo) {
            var b = _bancoUnits[key];
            if (!b) return;                                   // unidade nova: nada a comparar
            if (self._rosterSig(u, tipo) === self._rosterSig(b, tipo)) {
              if (b.rosterAt != null && u.rosterAt == null) u.rosterAt = b.rosterAt; // não perde o carimbo
              return;
            }
            var _cB = (typeof b.rosterAt === 'number') ? b.rosterAt : null;
            var _cS = (typeof u.rosterAt === 'number') ? u.rosterAt : null;
            if (_cB != null && (_cS == null || _cS < _cB)) {
              self._ROSTER_KEYS[tipo].forEach(function (k) { if (b[k] !== undefined) u[k] = b[k]; else delete u[k]; });
              u.rosterAt = _cB;
              _slotRev.push(key);
            } else {
              u.rosterAt = _agora;                            // troca legítima: carimba
              _slotNovo++;
            }
          });
          // ── v1.7.36 · VIGIA ESTRUTURAL (metade do cliente) ───────────────────
          // Os guards acima moram no CLIENTE QUE GRAVA — só protegem quem os carrega.
          // O app NATIVO não tem auto-update: mesmo com a 1.7.35 aprovada, vai existir
          // uma janela com gente rodando 1.6.3/1.7.9 e gravando no mesmo torneio.
          //
          // `rosterRev` é um contador de nível de DOCUMENTO que sobe quando uma troca
          // de escalação é ACEITA. Ele não está na allowlist do participante em
          // `firestore.rules` (que é `hasOnly([...])`, lista FECHADA), então campo novo
          // já nasce inescrevível por ele — nenhuma mudança de regra foi necessária.
          //
          // O que isso compra: no servidor dá pra separar "escalação mudou junto com o
          // contador" (veio de quem tem autoridade) de "escalação mudou e o contador
          // ficou parado" (cliente velho devolvendo estado antigo). Quem lê isso é o
          // gatilho `guardBracketRosters`, hoje em modo OBSERVAÇÃO.
          //
          // Só sobe quando uma troca foi de fato aceita (`_slotNovo`) — nunca num save
          // comum, senão a escrita do participante passaria a carregar um campo fora da
          // allowlist e seria RECUSADA INTEIRA (ele perderia o lançamento de placar).
          if (_slotNovo > 0) {
            var _revB = (typeof _bancoP.rosterRev === 'number') ? _bancoP.rosterRev : 0;
            cleanData.rosterRev = _revB + 1;
          } else if (_bancoP.rosterRev != null && cleanData.rosterRev == null) {
            cleanData.rosterRev = _bancoP.rosterRev;   // não perde o contador
          }

          if (_slotRev.length) {
            if (window._warn) window._warn('[saveTournament] ESCALACAO PROTEGIDA em ' + docId + ': o save trazia escalação ANTIGA de ' +
              _slotRev.length + ' jogo(s) (ex.: substituição por W.O. já aplicada) — restaurada do banco (' + _slotRev.join(', ') + ').');
            try { if (typeof window._captureException === 'function') window._captureException(new Error('roster revert blocked: ' + docId + ' (' + _slotRev.length + ')')); } catch (_se) {}
          }

          // ── v1.7.34 · O 3º STORAGE DA ESPERA, O W.O. REIVINDICADO E A ENQUETE ────
          // A espera vive em TRÊS storages (cânone). O guard de 1.7.26 pegou os dois que
          // são ARRAY de entrada com uid (`standbyParticipants`, `waitlist`) e deixou de
          // fora o terceiro: `monarchWaitlist`, que é MAPA categoria→NOMES. MEDIDO no doc
          // real: quem entra na fila por ali some num save atrasado — **é o bug do Gersom
          // ainda aberto**. E hoje há gente exposta: o **Renato Oshima** existe SÓ nesse
          // mapa (não está no elenco nem em `standbyParticipants`), então zerá-lo o apaga
          // do torneio inteiro.
          //
          // Sair da fila é legítimo — mas SÓ o motor faz isso, e sempre sorteando (varri:
          // todos os `_setMonarchWaitlist` que encolhem estão em bracket-logic.js, tirando
          // da fila quem acabou de entrar num grupo). Reuso então o mesmo sinal da 1.7.32:
          // trouxe jogo com id novo ⇒ o motor sorteou ⇒ o guard sai de cena.
          //
          // `woClaims` e `polls`: varri o app e NADA os remove (o W.O. reivindicado é
          // append-only, a enquete idem) — some só por save atrasado. Guard direto por id.
          var _espVolt = [], _apVolt = [];
          if (!_motorReescrevendo && !_allowRosterRemoval) {
            var _mwlB = _bancoP.monarchWaitlist;
            if (_mwlB && typeof _mwlB === 'object' && !Array.isArray(_mwlB)) {
              if (!cleanData.monarchWaitlist || typeof cleanData.monarchWaitlist !== 'object' ||
                  Array.isArray(cleanData.monarchWaitlist)) cleanData.monarchWaitlist = {};
              Object.keys(_mwlB).forEach(function (cat) {
                var _b = _mwlB[cat];
                if (!Array.isArray(_b) || !_b.length) return;
                if (!Array.isArray(cleanData.monarchWaitlist[cat])) cleanData.monarchWaitlist[cat] = [];
                var _p = cleanData.monarchWaitlist[cat];
                _b.forEach(function (nome) {
                  if (nome == null || _p.indexOf(nome) >= 0) return;
                  _p.push(nome); _espVolt.push(String(cat) + '/' + String(nome));
                });
              });
            }
            // ── v1.7.35 · PRESENÇA ("Cheguei") não é apagada por save de outra coisa ──
            // Eu tinha deixado isto de fora achando que DESMARCAR passava por aqui e o
            // guard prenderia a pessoa. Fui ler o toggle (`_toggleCheckIn`) e **não passa**:
            // desmarcar vai por `setTournamentPresence` (intenção tipada, aplicada no servidor)
            // ou pelo `AppStore.mutate`, que é TRANSAÇÃO e lê o doc fresco. Nenhum dos dois
            // é este caminho. Então proteger aqui não pode prender ninguém na quadra.
            // Quem legitimamente zera a presença por aqui é o SORTEIO ("acabou de sortear,
            // ninguém está presente" — regra do dono, tournaments-draw.js) — e ele traz jogo
            // com id novo, que é o mesmo sinal já usado nos guards de cima.
            ['checkedIn', 'absent', 'vips', 'checkedInConfirmed'].forEach(function (mapa) {
              var _b = _bancoP[mapa];
              if (!_b || typeof _b !== 'object' || Array.isArray(_b)) return;
              var _chaves = Object.keys(_b);
              if (!_chaves.length) return;
              if (!cleanData[mapa] || typeof cleanData[mapa] !== 'object' || Array.isArray(cleanData[mapa])) cleanData[mapa] = {};
              _chaves.forEach(function (k) {
                if (cleanData[mapa][k] !== undefined) return;
                cleanData[mapa][k] = _b[k]; _apVolt.push(mapa + '/' + k);
              });
            });

            // ── v1.8.0 · REGISTRO DE "JÁ AVISEI" NÃO SOME ────────────────────────────
            // Varredura do doc inteiro (ordem do dono: parar de achar buraco por incidente).
            // `categoryNotifications` (LISTA, append-only — o app só faz `push`) e
            // `remindersSent` (MAPA de janelas já disparadas, escrito pela CF de lembrete e
            // lido pra dedup; NADA no app remove) são registros de que a pessoa JÁ foi
            // avisada. Perdê-los não some com dado: **re-notifica todo mundo**. No doc real
            // do Confra são 82 avisos de categoria sobre 133 pessoas — spam garantido.
            // Mesma classe de `woClaims`/`polls`, e por isso entram no mesmo bloco.
            {
              var _cnB = _bancoP.categoryNotifications;
              if (Array.isArray(_cnB) && _cnB.length) {
                if (!Array.isArray(cleanData.categoryNotifications)) cleanData.categoryNotifications = [];
                if (cleanData.categoryNotifications.length < _cnB.length) {
                  var _falta = _cnB.length - cleanData.categoryNotifications.length;
                  cleanData.categoryNotifications = _cnB.slice();  // sem id estável: o banco manda
                  _apVolt.push('categoryNotifications/+' + _falta);
                }
              }
              var _rsB = _bancoP.remindersSent;
              if (_rsB && typeof _rsB === 'object' && !Array.isArray(_rsB)) {
                if (!cleanData.remindersSent || typeof cleanData.remindersSent !== 'object' ||
                    Array.isArray(cleanData.remindersSent)) cleanData.remindersSent = {};
                Object.keys(_rsB).forEach(function (k) {
                  if (cleanData.remindersSent[k] !== undefined) return;
                  cleanData.remindersSent[k] = _rsB[k]; _apVolt.push('remindersSent/' + k);
                });
              }
            }

            /* ⚠️ ESTA REDE LÊ O DOCUMENTO, E POR ISSO ELA TEM PRAZO DE VALIDADE.
             * Ela existe para não perder um W.O. ou uma enquete que OUTRA pessoa criou
             * entre a leitura e a gravação: relê `_bancoP[campo]` e recoloca o que tem id
             * novo. Só que `_bancoP` é o DOCUMENTO — e `woClaims` está em `PESADOS`,
             * esperando a migração. No dia em que um torneio o marcar em `_semPesados`,
             * `_bancoP.woClaims` vira `undefined`, o `return` acima dispara, e a rede passa
             * a não proteger NADA — sem erro, sem log, sem diferença visível.
             * ⛔ Não conserto aqui porque o conserto é reler a SUBCOLEÇÃO, e isso é a
             * migração em si. O que dá para fazer hoje é não deixar isso acontecer calado:
             * se a parte estiver fora do documento, a rede DIZ que saiu do ar. */
            ['woClaims', 'polls'].forEach(function (campo) {
              if (Array.isArray(cleanData._semPesados) && cleanData._semPesados.indexOf(campo) !== -1) {
                if (window._warn) {
                  window._warn('[saveTournament] rede de ' + campo + ' NÃO se aplica em ' + docId +
                    ': o campo mora fora do documento e esta rede lê o documento.');
                }
                return;
              }
              var _b = _bancoP[campo];
              if (!Array.isArray(_b) || !_b.length) return;
              if (!Array.isArray(cleanData[campo])) cleanData[campo] = [];
              var _tem = {};
              cleanData[campo].forEach(function (o) { if (o && o.id != null) _tem[String(o.id)] = 1; });
              _b.forEach(function (o) {
                if (!o || o.id == null || _tem[String(o.id)]) return;
                cleanData[campo].push(o); _apVolt.push(campo + '/' + String(o.id));
              });
            });
          }
          if (_espVolt.length || _apVolt.length) {
            if (window._warn) window._warn('[saveTournament] ESPERA/REGISTRO PROTEGIDO em ' + docId + ': ' +
              (_espVolt.length ? _espVolt.length + ' nome(s) da lista de espera ' : '') +
              (_apVolt.length ? _apVolt.length + ' registro(s) (W.O./enquete) ' : '') +
              'sumiram do save e voltaram do banco.');
            try { if (typeof window._captureException === 'function') window._captureException(new Error('waitlist/claims shrink blocked: ' + docId + ' (e=' + _espVolt.length + ' r=' + _apVolt.length + ')')); } catch (_se) {}
          }

          if (_rodVolt.length || _grpVolt.length || _jogoVolt.length || _aditRest.length) {
            if (window._warn) window._warn('[saveTournament] CHAVE PROTEGIDA em ' + docId + ': ' +
              (_rodVolt.length ? _rodVolt.length + ' rodada(s) ' : '') +
              (_grpVolt.length ? _grpVolt.length + ' grupo(s) ' : '') +
              (_jogoVolt.length ? _jogoVolt.length + ' jogo(s) com valor ' : '') +
              (_aditRest.length ? _aditRest.length + ' campo(s) (grupo/horário) ' : '') +
              'sumiram do save e foram restaurados do banco.');
            try { if (typeof window._captureException === 'function') window._captureException(new Error('bracket shrink blocked: ' + docId + ' (r=' + _rodVolt.length + ' g=' + _grpVolt.length + ' m=' + _jogoVolt.length + ' f=' + _aditRest.length + ')')); } catch (_se) {}
          }
          if (_rodVolt.length || _grpVolt.length || _jogoVolt.length) {
            if (!Array.isArray(cleanData.history)) cleanData.history = Array.isArray(_bancoP.history) ? _bancoP.history.slice() : [];
            cleanData.history.push({ date: new Date().toISOString(),
              message: 'Protecao automatica: um save chegou sem ' + _rodVolt.length + ' rodada(s), ' +
                _grpVolt.length + ' grupo(s) e ' + _jogoVolt.length +
                ' jogo(s) que existem no banco e eles foram restaurados.' });
          }
        }
      } catch (_spErr) { /* o guard nunca derruba o save */ }
    }

    var _allowReset = (options && options._allowConfigReset) || cleanData._allowConfigReset === true;
    delete cleanData._allowConfigReset; // flag transiente — nunca persistir no doc
    try {
      var _incMulti = Array.isArray(cleanData.phases) && cleanData.phases.length > 1;
      if (!_incMulti && !_allowReset) {
        var _exSnap = await this._tRef(docId).get();
        if (_exSnap.exists) {
          var _ex = _exSnap.data() || {};
          if (Array.isArray(_ex.phases) && _ex.phases.length > 1) {
            cleanData.phases = _ex.phases;
            if (_ex.reiRainha != null) cleanData.reiRainha = _ex.reiRainha;
            if (_ex.currentPhaseIndex != null) cleanData.currentPhaseIndex = _ex.currentPhaseIndex;
            if (_ex.drawMode != null) cleanData.drawMode = _ex.drawMode;
            if (_ex.allowSelfDeactivation != null) cleanData.allowSelfDeactivation = _ex.allowSelfDeactivation;
            if (window._warn) window._warn('[saveTournament] BLOQUEADO: save sem fases ia zerar torneio multi-fase ' + docId + ' — config do banco preservada (phases=' + _ex.phases.length + ')');
          }
        }
      }
    } catch (_cfgErr) { /* blindagem best-effort; nunca derruba o save */ }
    /* ── TORNEIO DIVIDIDO: O CLIENTE NÃO DEVOLVE OS JOGOS PRO DOCUMENTO ───────────
     * Depois que os jogos saem do doc (`_semPesados`), o objeto em MEMÓRIA continua tendo
     * eles — a rede do ouvinte enxerta pra tela não pintar chave vazia. Se este save
     * mandasse o objeto inteiro, os jogos VOLTAVAM pro documento: o teto voltava junto e,
     * pior, passava a existir duas cópias divergindo (a do doc e a da subcoleção).
     * ⇒ Grava só a CONFIG. Os jogos não são tocados aqui por ninguém: quem escreve jogo é
     * a CF, e a regra nega escrita do cliente na subcoleção.
     * ⭐ E as RODADAS continuam indo (só sem os jogos dentro): nome de grupo, horário e o
     * resto da config de rodada são editados por aqui e não podem se perder.
     * ⛔ `participants`/`history` só saem se estiverem NO MARCADOR — `dividir` extrai os
     * três por natureza, e gravar a config crua dele zeraria o elenco. */
    /* O sync administrativo de sandbox já foi reconhecido acima: deixa o marcador
     * intacto no pai, mas não entra no reconciliador de partes. O sinal é do objeto
     * em memória e não é enumerável, portanto nunca vira campo persistido. */
    /* ⛔ O save web não escolhe mais entre torneio inteiro/dividido pelo marcador legado.
     * A lista canônica mantém jogos e elenco fora do documento mesmo quando uma leitura
     * antiga não trouxe `_semPesados`; o plano abaixo volta a gravar o marcador para o
     * aplicativo nativo que ainda o consulta. */
    var _splitSalvar = (typeof window !== 'undefined') ? window._tSplit : null;
    var _fora = (!cleanData._syncSandboxSemPartes && _splitSalvar && typeof _splitSalvar.partesParaGravar === 'function')
      ? _splitSalvar.partesParaGravar(cleanData) : null;

    /* ⛔⛔ NÃO GRAVAR PARTE QUE NÃO CHEGOU — O GUARDA QUE FALTAVA, E É UM SÓ.
     *
     * Quando uma parte mora FORA do documento, ela volta pela subcoleção. Se quem está
     * gravando ainda não recebeu essa volta, o objeto em memória tem a parte TRUNCADA (ou
     * vazia) — e `dividir` grava fielmente o que recebeu. Resultado: a subcoleção inteira é
     * substituída pelo pedaço, sem erro, sem aviso, sem nada na tela.
     *
     * ⭐ A MÁQUINA QUE SABE DIZER ISSO JÁ EXISTIA e ninguém a consultava aqui:
     * `_marcaPartesQueFaltam` compara `_nPartes[x]` (quantos moram fora) com o que o objeto
     * tem em mãos. Ela alimenta a TELA desde a 2.0.124 — a tarja de "carregando partes" — e
     * nunca alimentou a GRAVAÇÃO. Rede que cobre o desenho e não cobre a escrita.
     * [[feedback_rede_que_cobre_o_rerender_nao_cobre_o_primeiro]]
     *
     * ⚠️ POR QUE ISTO ENTRA AGORA, ANTES DE PRECISAR. Medido em 13/set/2026: hoje só
     * `participants`, `matches` e `opponentHistory` estão fora do documento (41 dos 61
     * torneios), e esses três já têm rede própria. Mas `checkedIn`, `woClaims`, `woLog` e
     * `categoryNotifications` JÁ ESTÃO em `PESADOS` esperando a migração — e no dia em que
     * um torneio os marcar, quatro escritores do cliente (wo-claim, wo-log, categorias,
     * sorteio) passam a poder apagar o rastro de W.O. de um evento inteiro. A porta vem
     * ANTES do campo sair do documento; é a regra desta frente inteira.
     * [[project_porta_unica_de_escrita_cf]] · [[project_dividir_exige_todo_escritor_ciente]]
     *
     * ⚠️ E ELE RECUSA A GRAVAÇÃO INTEIRA, não "só aquela parte": salvar o resto e deixar a
     * parte de fora produziria um documento coerente consigo mesmo e MENTIROSO sobre o
     * torneio — que é pior que não salvar, porque ninguém desconfia. */
    /* ⛔ A PROVA AQUI É MAIS DURA QUE A DA TARJA, E ISSO FOI MEDIDO, NÃO ESCOLHIDO.
     * A primeira versão deste guarda chamava `_marcaPartesQueFaltam`, que é a régua da TELA.
     * Rodando a função real contra os 41 torneios divididos de produção, cada um remontado
     * com as subcoleções INTEIRAS: **28 seriam marcados como incompletos estando completos**
     * — elenco de fato vazio, e `memberUids` com o organizador servindo de "testemunha".
     * Ou seja, o guarda teria recusado TODA gravação em 28 torneios. Pintar uma tarja à toa
     * custa um "carregando" na tela; recusar à toa destrói o trabalho de quem gravou.
     * `_partesFaltandoComCerteza` só aceita PROVA: contador numérico e objeto abaixo dele. */
    if (_fora && _fora.length && typeof window._partesFaltandoComCerteza === 'function') {
      var _semProva = window._partesFaltandoComCerteza(cleanData);
      if (_semProva.length) {
        var _quais = _semProva.join(', ');
        var _erro = new Error('recuso gravar ' + docId + ': parte(s) ainda não carregada(s) — ' + _quais);
        if (window._captureException) {
          try { window._captureException(_erro, { area: 'saveTournament', docId: docId, faltam: _quais }); } catch (_e) {}
        }
        if (window._error) window._error('[saveTournament] ' + _erro.message);
        throw _erro;
      }
    }

    var _sbPartesSave = null;
    if (_fora && _fora.length && window._tSplit && typeof window._tSplit.dividir === 'function') {
      try {
        /* ⭐ PEDE SÓ O QUE O MARCADOR DIZ (2.0.124). Antes `dividir` extraía TUDO e quem grava
         * tinha que lembrar de devolver o que não foi pedido — devolução que já esqueceu uma
         * parte quatro vezes aqui. Passando a lista, o que não foi pedido nunca sai: não há o
         * que devolver, logo não há o que esquecer. */
        var _p = window._tSplit.dividir(JSON.parse(JSON.stringify(cleanData)), _fora);
        if (_p && _p.config) {
          /* ⛔ DERIVA DE `PESADOS`, não de lista escrita à mão. `dividir` extrai TODOS os
           * campos pesados por natureza; quem não está no marcador tem que VOLTAR pro
           * documento, senão a gravação o zera. Escrever a lista aqui à mão já custou três
           * incidentes num dia — e no dia em que um campo novo entrar em PESADOS, este
           * ponto esqueceria dele em silêncio. */
          /* ⛔ 2.1.42 — `S` NÃO EXISTE NESTE ESCOPO, e foi isto que quebrou a criação.
           * `var S = window._tSplit` é declarado na LINHA 2252, dentro de OUTRA função.
           * Aqui dava `ReferenceError: S is not defined` — dentro do try, e o catch abaixo
           * RELANÇA ⇒ a gravação inteira morria. Como este ramo só roda em torneio com
           * `_semPesados`, ninguém viu enquanto torneio novo nascia inteiro; no dia em que
           * ele passou a nascer DIVIDIDO (2.1.32), toda criação passou a falhar. Sintoma
           * na mão do dono, minutos depois de publicar: _"criei o torneio mas não consegui
           * salvar 8 placeholders"_ — e o doc não chegava ao banco.
           * ⭐ ACHADO NO SENTRY, não por leitura: `ReferenceError: S is not defined`, 6×,
           * às 15:20 UTC de 28/ago — 14 minutos depois do deploy da 2.1.32. A reversão
           * (2.1.33) foi feita às cegas e escreveu "a causa não está diagnosticada". Era
           * uma letra. [[feedback_measure_dont_declare_fixed]] */
          var _S = (typeof window !== 'undefined') ? window._tSplit : null;
          ((_S && _S.PESADOS) || ['participants', 'history']).forEach(function (k) {
            if (_fora.indexOf(k) === -1 && cleanData[k] !== undefined) _p.config[k] = cleanData[k];
          });
          _p.config._semPesados = _fora;
          // quantos jogos moram fora — ver a nota em _gravaTorneio (CF): sem o número,
          // "sem jogo no doc" é ambíguo entre "não sorteou" e "não carregou ainda".
          if (_fora.indexOf('matches') !== -1) _p.config._nJogos = (_p.matches || []).length;
          /* ⭐ QUANTOS GRUPOS moram fora — gêmeo do `_nJogos`, e pelo mesmo motivo: sem o número,
           * "o documento não tem grupo" é ambíguo entre torneio que ainda não sorteou e torneio
           * dividido cujos grupos a tela ainda não buscou. Os dois pintam igual — vazio — e só um
           * deles é honesto. Confundir os dois é apagar a chave de todo mundo. */
          if (_fora.indexOf('grupos') !== -1) _p.config._nGrupos = (_p.grupos || []).length;
          /* ⭐ QUANTOS de CADA parte moram fora. Antes eram dois campos soltos (`_nJogos`,
           * `_nGrupos`) e a conta do que falta só perguntava por eles — `participants` ficava de
           * fora, e um cache quente com os jogos fazia o app concluir "não falta nada" e NUNCA
           * buscar o elenco. Foi o "0 INSCRITOS" no PWA do dono.
           * Agora deriva da lista: parte nova entra no contador sem ninguém lembrar deste ponto.
           * ⚠️ `_nJogos`/`_nGrupos` continuam sendo gravados — documento já no ar é lido por app
           * já instalado, e tirar o campo quebraria quem ainda não atualizou. */
          _p.config._nPartes = _fora.reduce(function (acc, nome) {
            acc[nome] = ((_p[nome] || []).length); return acc;
          }, {});
          /* SANDBOX: guarda as partes pra gravá-las depois do documento. Aqui o objeto está
           * completo (é o de memória), então o marcador acima está certo — mas num sandbox
           * NÃO existe CF que escreva o que ele promete. Ver `_sbGravaPartes`. */
          if (this._ehSandbox(docId)) _sbPartesSave = _p;
          cleanData = _p.config;
        }
      } catch (_eD) {
        // ⛔ Falhar aqui e gravar o objeto INTEIRO desfaria a divisão em silêncio.
        // Melhor não gravar: a pessoa tenta de novo e o dado fica como está.
        if (window._error) window._error('[fase2] não consegui dividir pra gravar ' + docId, _eD);
        throw _eD;
      }
    }
    // O cache local pode trazer um atestado antigo. Esta escrita usa merge:
    // omitir a chave preserva o valor autoritativo no servidor sem tentar forjá-lo.
    cleanData = Object.assign({}, cleanData);
    delete cleanData._phaseReadCertificate;
    // O save genérico não altera cargo nem a projeção que concede acesso.
    // O merge preserva os valores frescos, mesmo quando esta aba está atrasada.
    delete cleanData.coHosts;
    delete cleanData.adminUids;
    delete cleanData.editorDraftV1;
    // Os grupos oficiais pertencem às callables; um snapshot antigo não os regrava.
    delete cleanData.officialGroupsByCategory;
    delete cleanData.camisOfficialGroups;
    delete cleanData.officialGroupNamesByCategory;
    await this._tRef(docId).set(cleanData, { merge: true });
    /* SANDBOX DIVIDIDO: e as partes logo atrás — lendo o que está lá pra escrever só o
     * DELTA (diff canônico), nunca a coleção inteira de novo. Num torneio real esta linha
     * não roda: lá quem escreve a subcoleção é a CF, e a regra nega o cliente. */
    if (_sbPartesSave) {
      var _antesSave = {};
      for (var _iS = 0; _iS < _fora.length; _iS++) {
        var _snS = await this._tSub(docId, window._tSplit.colecaoDaParte(_fora[_iS])).get();
        var _rgS = []; _snS.forEach(function (d) { var v = d.data(); if (v) _rgS.push(v); });
        _antesSave[_fora[_iS]] = _rgS;
      }
      await this._sbGravaPartes(docId, _antesSave, _sbPartesSave, _fora);
    }
    // v1.7.98: aqui havia a escrita dupla no espelho (`_mirrorRoster`). Saiu — o cliente
    // NÃO tem permissão nessa subcoleção e nunca teve; quem espelha é a CF. Ver a nota
    // longa onde a função morava.
  },

  // ── ESPELHO DO ROSTER: SAIU DO CLIENTE, VIVE NA CF (v1.7.98) ───────────────────────
  // Aqui morava `_mirrorRoster` (~100 linhas) + `_rosterMirrorCache`, que espelhavam o
  // roster em `tournaments/{id}/participants/{uid}` a cada save.
  //
  // MEDIDO: **não existe regra nenhuma pra essa subcoleção** no `firestore.rules`
  // (`grep -c 'match /participants'` = 0 — há `results` e `letzplayScans`, essa não), e o
  // Firestore NEGA por omissão. Ou seja o espelho **nunca funcionou a partir do cliente**,
  // desde que nasceu na 1.7.29: toda escrita voltava `permission-denied`. Os docs que
  // existem no banco vieram da **CF** (Admin SDK, que passa por cima das regras) e dos
  // backfills manuais. Pior: como o `try/catch` não pega rejeição de promessa, cada
  // tentativa virava *unhandled rejection* — era a issue nº1 do Sentry (57 eventos / 24
  // usuários), que a 1.7.97 calou pondo `.catch()` num código que já era morto.
  //
  // ⚠️ NÃO abrir a regra pra ressuscitar isto. Cânone do dono: **tudo roda na CF, o
  // cliente apenas DISPARA** ([[feedback_draw_is_cf_only]], [[project_canon_runs_on_server]]).
  // Quem espelha é `enrollParticipant` (functions/index.js), no MESMO ponto em que grava a
  // inscrição — que é o evento pelo qual a rede foi criada (o sumiço do Gersom).
  //
  // ⏳ COBERTURA HOJE, dita sem maquiagem: a CF espelha INSCRIÇÃO (enrolled/waitlisted). Os
  // MOVIMENTOS de roster (W.O., promoção da fila, saída) ainda não são espelhados por
  // ninguém — o W.O. roda por transação no cliente (`AppStore.mutate`), não por CF. Fechar
  // isso é levar esses fluxos pra CF, não reabrir a escrita do cliente.

  // ── BLINDAGEM DE CONCORRÊNCIA (project_concurrency_safe_saves) ──────────────
  // Primitivo transacional GENÉRICO para todo read-modify-write de alto risco.
  // Substitui o anti-padrão "mutar t local + saveTournament(merge doc inteiro)"
  // (propenso a lost-update: 2 caminhos/usuários leem, cada um grava tudo, o
  // último sobrescreve o outro com valores velhos).
  //
  // Como funciona / porque é seguro:
  //  1. runTransaction lê o doc FRESCO dentro da transação.
  //  2. `mutatorFn(freshData)` aplica a mutação NO estado fresco (in place).
  //  3. Grava o doc inteiro fresco+mutado via txn.set (SEM merge). Dentro de uma
  //     transação isso é clobber-free: se outro cliente commitou entre a leitura
  //     e o commit, o Firestore ABORTA e RE-EXECUTA a transação — re-lê o estado
  //     JÁ com a mudança do outro e re-aplica a nossa por cima. Nenhum write se perde.
  //
  // mutatorFn(data): muta `data` in place. Retorne `false` pra ABORTAR sem gravar
  // (ex.: pré-condição falhou). Qualquer outro retorno grava. Campos denormalizados
  // (memberEmails/memberUids/adminEmails/adminUids/nextDrawAt) são recomputados
  // aqui pra manter paridade com saveTournament.
  //
  // Retorna { aborted:boolean, data:object } — data = estado autoritativo pós-commit
  // (ou o lido, se abortou), pra o chamador sincronizar o AppStore local.
  // ── PRESENÇA POR CAMPO (v1.3.157) — a correção do "presença pula/desmarca em rajada" ──────
  // MEDIDO no Firestore REAL (doc temporário, 25 marcações):
  //   • 25 transações que gravam o DOC INTEIRO, concorrentes .......... 23/25 (PERDE)
  //   • idem + CF gravando o doc inteiro junto ........................ 23/25 (PERDE)
  //   • 25 updates POR CAMPO, concorrentes ........................... 25/25 ✅
  //   • idem + CF gravando o doc inteiro junto ....................... 25/25 ✅
  // Causa: marcar UMA presença reescrevia o TORNEIO INTEIRO dentro de uma transação. Sob
  // contenção elas se atropelam, algumas esgotam os retries e FALHAM — a marca já estava na tela
  // (otimista) e o snapshot seguinte a removia. Update por CAMPO não colide: o Firestore funde no
  // nível do campo, sem read-modify-write. Ver [[project_concurrency_safe_saves]].
  // A tela não monta mais operações de mapa. Ela pede somente o estado de uma presença.
  async setTournamentPresence(tournamentId, targetKey, action, legacyKey) {
    /* ── AGORA QUEM ESCREVE É A CF; O CLIENTE DISPARA (L7.P1.27) ──────────────────
     * Ordem do dono: _"tudo em CF apenas disparado pelo cliente"_.
     * ⛔ O motivo não é estilo: presença é um campo que PRECISA sair do documento (mapa
     * uid→instante, linear no número de pessoas — 4,1 KB no Confra e crescendo), e o
     * cliente não tem permissão de escrever subcoleção. Enquanto ele escrevesse aqui, o
     * campo não podia sair. [[project_dividir_exige_todo_escritor_ciente]]
     * ⭐ E NÃO SE PERDE o que foi medido na 1.7.x: a CF continua fazendo update por
     * CAMPO (`checkedIn.<uid>`), sem read-modify-write e sem transação no torneio —
     * marcar UMA presença nunca volta a reescrever o torneio inteiro. Quando o campo
     * estiver na subcoleção, cada marca vira UM documento: contenção zero.
     * A Function fixa os campos que uma presença pode alterar; o cliente não envia
     * mapas, chaves extras nem timestamp. */
    return this._callFn('setTournamentPresence', {
      tournamentId: String(tournamentId), targetKey: String(targetKey || ''),
      action: action, legacyKey: legacyKey ? String(legacyKey) : '',
      sandbox: this._ehSandbox(tournamentId)
    });
  },


  /* ── AS PARTES DE UM SANDBOX DIVIDIDO SÃO ESCRITAS POR AQUI (2.1.87) ──────────────
   * ⛔ E SÓ DE UM SANDBOX. Num torneio real esta porta NÃO escreve subcoleção — quem
   * escreve é a CF, e a regra nega o cliente (`allow write: if false`). Mas os gatilhos da
   * CF observam `tournaments/{tid}`: eles NÃO enxergam `sandboxes/`. Se ninguém escrevesse
   * aqui, avançar fase num sandbox dividido gravaria as rodadas SEM os jogos e o `_nJogos`
   * velho continuaria prometendo o que ninguém escreveu — o "14 inscritos e 0 jogos" de
   * volta, agora no avanço. No sandbox existe UM dono, que é o único escritor, e as Rules
   * dão a ele escrita nas próprias subcoleções: aqui é o lugar certo.
   * ⚠️ O diff é o CANÔNICO (`jogosQueMudaram` + `chaveDoRegistro`), o mesmo que o servidor
   * usa em functions/split-parts.js — duas réguas de chave divergentes gravariam o registro
   * de A por cima do de B. */
  async _sbGravaPartes(id, antes, depois, fora) {
    var S = (typeof window !== 'undefined') ? window._tSplit : null;
    if (!S || !Array.isArray(fora) || !fora.length) return 0;
    var _igual = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };
    var _obj = function (v) { return v && typeof v === 'object' && !Array.isArray(v); };
    var _campoSeguro = function (campo) {
      return /^[A-Za-z_][A-Za-z0-9_]*$/.test(campo) &&
        campo !== '__proto__' && campo !== 'prototype' && campo !== 'constructor';
    };
    var _patchJogo = function (anterior, atual) {
      if (!_obj(anterior) || !_obj(atual) || !_obj(anterior.jogo) || !_obj(atual.jogo))
        throw new Error('[sandbox] registro de jogo inválido para atualização parcial');
      if (!_igual(anterior.jogo.replay, atual.jogo.replay))
        throw new Error('[sandbox] replay só pode ser alterado pela callable');
      var apagar = firebase.firestore.FieldValue.delete();
      var patch = {};
      var campos = Object.keys(anterior).concat(Object.keys(atual));
      campos.filter(function (v, i) { return campos.indexOf(v) === i && v !== 'jogo'; }).forEach(function (campo) {
        if (!_campoSeguro(campo)) throw new Error('[sandbox] campo físico inválido: ' + campo);
        if (!_igual(anterior[campo], atual[campo]))
          patch[campo] = Object.prototype.hasOwnProperty.call(atual, campo) ? atual[campo] : apagar;
      });
      var camposJogo = Object.keys(anterior.jogo).concat(Object.keys(atual.jogo));
      camposJogo.filter(function (v, i) { return camposJogo.indexOf(v) === i && v !== 'replay'; }).forEach(function (campo) {
        if (!_campoSeguro(campo)) throw new Error('[sandbox] campo de jogo inválido: ' + campo);
        if (!_igual(anterior.jogo[campo], atual.jogo[campo]))
          patch['jogo.' + campo] = Object.prototype.hasOwnProperty.call(atual.jogo, campo) ? atual.jogo[campo] : apagar;
      });
      return patch;
    };
    /* ⚠️ EM LOTES DE 400: o teto do batch do Firestore é 500, e um avanço de fase num
     * torneio do tamanho do Confra passa disso com folga (115 jogos + 152 inscritos). Lote
     * estourado não grava NADA — e "não gravou nada" aqui é a chave da próxima fase sumindo. */
    var pend = [];
    for (var i = 0; i < fora.length; i++) {
      var nome = fora[i];
      var col = this._tSub(id, S.colecaoDaParte(nome));
      var anteriores = (antes && antes[nome]) || [];
      var d = S.jogosQueMudaram(anteriores, (depois && depois[nome]) || []);
      var porChave = {};
      if (nome === 'matches') anteriores.forEach(function (x) { var k = S.chaveDoRegistro(x); if (k) porChave[k] = x; });
      d.mudaram.forEach(function (x) {
        var k = S.chaveDoRegistro(x);
        if (!k) return;
        if (nome === 'matches' && porChave[k]) {
          var patch = _patchJogo(porChave[k], x);
          if (Object.keys(patch).length) pend.push({ ref: col.doc(k), patch: patch });
        } else pend.push({ ref: col.doc(k), v: x });
      });
      d.sumiram.forEach(function (x) { var k = S.chaveDoRegistro(x); if (k) pend.push({ ref: col.doc(k), v: null }); });
    }
    for (var j = 0; j < pend.length; j += 400) {
      var lote = this.db.batch();
      pend.slice(j, j + 400).forEach(function (w) {
        if (w.v === null) lote.delete(w.ref);
        else if (w.patch) lote.update(w.ref, w.patch);
        else lote.set(w.ref, w.v);
      });
      await lote.commit();
    }
    return pend.length;
  },

  async mutateTournament(tournamentId, mutatorFn, options) {
    if (!this.ensureDb()) throw new Error('Firestore not initialized');
    var ref = this._tRef(tournamentId);
    var self = this;
    /* ⭐ SANDBOX DIVIDIDO: as partes ENTRAM antes do mutator e SAEM depois do commit.
     * Entram porque um mutator que avança fase precisa ver o torneio COMPLETO — rodar sobre
     * o documento magro materializaria a próxima fase a partir de um elenco vazio.
     * ⚠️ Lidas FORA da transação porque o SDK do cliente não aceita consulta dentro dela
     * (`transaction.get` só recebe DocumentReference). Não é corrida: o sandbox tem um dono
     * só, que é quem está escrevendo. */
    var _sbFora = null, _sbRegs = null, _sbAntes = null;
    if (this._ehSandbox(tournamentId)) {
      try {
        var _cfgSb = (await ref.get()).data() || {};
        var _fSb = (window._tSplit && typeof window._tSplit.partesDe === 'function')
          ? window._tSplit.partesDe(_cfgSb) : [];
        if (_fSb.length) {
          var _S0 = window._tSplit;
          _sbRegs = {};
          for (var _i0 = 0; _i0 < _fSb.length; _i0++) {
            var _snap0 = await this._tSub(tournamentId, _S0.colecaoDaParte(_fSb[_i0])).get();
            var _regs0 = []; _snap0.forEach(function (d) { var v = d.data(); if (v) _regs0.push(v); });
            _sbRegs[_fSb[_i0]] = _regs0;
          }
          _sbFora = _fSb;
          _sbAntes = JSON.parse(JSON.stringify(_sbRegs));   // o lado esquerdo do diff de saída
        }
      } catch (_eSb) {
        /* ⛔ Seguir com o documento magro gravaria fase nova sobre elenco vazio. Melhor não
         * gravar: o dono tenta de novo e o sandbox fica como está. */
        if (window._error) window._error('[sandbox] não montei as partes pra mutar ' + tournamentId, _eSb);
        throw _eSb;
      }
    }
    var _sbDepois = null;
    var _txOut = await this.db.runTransaction(async function (transaction) {
      var doc = await transaction.get(ref);
      if (!doc.exists) throw new Error('Tournament not found: ' + tournamentId);
      var data = doc.data();
      var _hasCoHostsFresh = Object.prototype.hasOwnProperty.call(data, 'coHosts');
      var _hasAdminUidsFresh = Object.prototype.hasOwnProperty.call(data, 'adminUids');
      var _coHostsFresh = _hasCoHostsFresh ? JSON.parse(JSON.stringify(data.coHosts)) : undefined;
      var _adminUidsFresh = _hasAdminUidsFresh ? JSON.parse(JSON.stringify(data.adminUids)) : undefined;
      var _hasEditorDraftFresh = Object.prototype.hasOwnProperty.call(data, 'editorDraftV1');
      var _editorDraftFresh = _hasEditorDraftFresh ? JSON.parse(JSON.stringify(data.editorDraftV1)) : undefined;
      var _officialFields=['officialGroupsByCategory','camisOfficialGroups','officialGroupNamesByCategory','creationTemplate'];
      var _officialFresh={};
      _officialFields.forEach(function(field){
        if(Object.prototype.hasOwnProperty.call(data,field))_officialFresh[field]=JSON.parse(JSON.stringify(data[field]));
      });
      // Capturar antes do mutator: um objeto da UI não é prova do certificado.
      var _phaseCertificateFromServer = Object.prototype.hasOwnProperty.call(data, '_phaseReadCertificate')
        ? JSON.parse(JSON.stringify(data._phaseReadCertificate)) : undefined;
      /* SANDBOX DIVIDIDO: as partes voltam pro documento FRESCO pela porta canônica
       * (`remontar`), que é quem sabe ONDE cada registro mora — `_loc` diz a posição, e o
       * Firestore entrega por id, que aqui é hash. ⛔ Sobrepor `rounds` inteiro pela cópia
       * lida antes da transação jogaria fora o que o fresco tem de novo; aqui a config vem
       * do fresco e só os REGISTROS vêm de fora. */
      if (_sbRegs) {
        var _mont = window._tSplit.remontar(Object.assign({ config: data }, _sbRegs));
        if (!_mont) throw new Error('[sandbox] remontar devolveu vazio — recuso mutar torneio incompleto');
        data = _mont;
      }
      // Rei/Rainha: o doc fresco traz grupos só com matchIds. Hidrata group.matches
      // como refs de round.matches ANTES do mutator (W.O./substituição leem g.matches).
      try { if (typeof window !== 'undefined' && typeof window._hydrateMonarchGroups === 'function') window._hydrateMonarchGroups(data); } catch (_hmErr) {}
      // v1.7.28 — MESMA DOUTRINA DENTRO DA TRANSAÇÃO. Ela é à prova de CONCORRÊNCIA
      // (lê fresco, re-executa se alguém commitou no meio), mas nada olha o que o próprio
      // MUTATOR faz. É por aqui que passam W.O., substituição e formação de grupo — tudo
      // o que roda com o torneio já sorteado. Um mutator que derrube alguém por engano
      // sumiria com a pessoa exatamente como no save solto (v1.7.26).
      // Aqui a comparação é EXATA e sem corrida: `_antes` e o resultado saem da MESMA
      // leitura transacional. Quem remove de propósito declara `allowRosterRemoval` no
      // options — os mesmos termos do saveTournament, pra não haver duas regras.
      var _uidsTx = (typeof window !== 'undefined' && typeof window._participantUids === 'function')
        ? window._participantUids : function (p) { return (p && p.uid) ? [p.uid] : []; };
      var _setDe = function (arr) {
        var o = {};
        (Array.isArray(arr) ? arr : []).forEach(function (p) {
          if (p && typeof p === 'object') _uidsTx(p).forEach(function (u) { if (u) o[u] = 1; });
        });
        return o;
      };
      var _antesArr = { participants: Array.isArray(data.participants) ? data.participants.slice() : [],
                        standbyParticipants: Array.isArray(data.standbyParticipants) ? data.standbyParticipants.slice() : [],
                        waitlist: Array.isArray(data.waitlist) ? data.waitlist.slice() : [] };
      // v1.7.91 — assinatura da ESCALAÇÃO antes do mutator. A transação não precisa se
      // DEFENDER de save atrasado (ela lê fresco), mas precisa DEIXAR O RASTRO: é por
      // aqui que passam W.O., substituição e formação de grupo, e sem carimbo a cópia
      // velha que gravasse depois seria lida como "primeira troca da vida" e venceria.
      // Foi exatamente assim que a substituição da Denise → Carol foi desfeita sozinha.
      var _sigRosterAntes = self._rosterSigMap(data);

      var out = mutatorFn(data);
      if (out === false) return { aborted: true, data: data };
      // Carimba o que o mutator trocou (0 trocas = save comum, nada é escrito).
      self._stampRosterChanges(data, _sigRosterAntes, Date.now());
      // ── RESTAURAÇÃO PÓS-MUTATOR — a regra é NÃO SUMIR, não "não sair" ─────────
      // ⚠️ A primeira versão disto exigia que a pessoa continuasse no ELENCO, e teria
      // QUEBRADO O W.O. no meio do torneio: o W.O. tira do elenco e põe na FILA (v1.6.88).
      // O movimento elenco↔fila é legítimo nos dois sentidos — promoção sobe, W.O. desce.
      // O invariante certo é mais simples e não pode quebrar movimento nenhum:
      // ninguém pode sumir DOS DOIS ao mesmo tempo. Quem estava em alguma das listas
      // antes da mutação tem que continuar em ALGUMA delas depois; onde exatamente é
      // assunto do mutator, não meu.
      if (!(options && options.allowRosterRemoval)) {
        try {
          var _emAlgumLugar = function (d) {
            var o = {};
            ['participants', 'standbyParticipants', 'waitlist'].forEach(function (c) {
              (Array.isArray(d[c]) ? d[c] : []).forEach(function (p) {
                if (p && typeof p === 'object') _uidsTx(p).forEach(function (u) { if (u) o[u] = 1; });
              });
            });
            return o;
          };
          var _depois = _emAlgumLugar(data);
          var _voltaram = [];
          ['participants', 'standbyParticipants', 'waitlist'].forEach(function (campo) {
            _antesArr[campo].forEach(function (p) {
              var us = _uidsTx(p).filter(Boolean);
              if (!us.length) return;                        // fictício: sem identidade estável
              if (us.some(function (u) { return _depois[u]; })) return;   // está em ALGUMA lista
              if (!Array.isArray(data[campo])) data[campo] = [];
              data[campo].push(p);                           // volta pra lista de onde saiu
              us.forEach(function (u) { _depois[u] = 1; });
              _voltaram.push(us[0] + ' (' + campo + ')');
            });
          });
          if (_voltaram.length) {
            if (!Array.isArray(data.history)) data.history = [];
            data.history.push({ date: new Date().toISOString(),
              message: 'Protecao automatica (transacao): ' + _voltaram.length +
                ' pessoa(s) sumiram de TODAS as listas na mutacao e foram restauradas (' + _voltaram.join(', ') + ').' });
            if (window._warn) window._warn('[mutateTournament] LISTA PROTEGIDA: ' + _voltaram.join(', '));
            try { if (typeof window._captureException === 'function') window._captureException(new Error('tx roster vanish blocked: ' + _voltaram.join(', '))); } catch (_se) {}
          }
        } catch (_txgErr) { /* o guard nunca derruba a transação */ }
      }
      // Recomputa denormalizados a partir do estado FINAL (mesmos helpers do save).
      // NUNCA ENCOLHE (union com o valor já no doc fresco) — mesma blindagem do
      // saveTournament: um uid/email que só existe no denormalizado (co-host por
      // path que não popula participants) não pode sumir e derrubar o listener
      // `array-contains` de quem depende dele. Ver saveTournament (v1.8.96/1.9.84).
      // SANDBOX: _mergeMemberUids SUBSTITUI (não une) — ver saveTournament/persist-core.
      self._apagarEmailDoDocPublico(data, { integral: true }); // set integral: remover antes de limpar/dividir
      data.memberUids   = window._mergeMemberUids(data, data.memberUids, self._computeMemberUids(data));
      if (data.testModeEnabled === true) data.refereeUids = [];
      try {
        if (typeof window !== 'undefined' && typeof window._nextOwedDrawMs === 'function') {
          var owed = window._nextOwedDrawMs(data);
          if (typeof owed === 'number') data.nextDrawAt = owed;
          else delete data.nextDrawAt;
        }
      } catch (_ndErr) { /* otimização; nunca derruba a transação */ }
      var clean = self._cleanUndefined(data);
      if (typeof window._canonicalizeTournamentPhases === 'function') window._canonicalizeTournamentPhases(clean);
      self._foldMonarchGroups(clean); // Rei/Rainha: grava só matchIds (fonte única = round.matches)
      // v4.5.85 (ITEM 3 · Fase 4): PERSISTE cópia sanitizada (sem nome pra quem tem uid),
      // mas DEVOLVE `clean` COM nome pro caller sincronizar o AppStore local (display em
      // sessão intacto — o nome vivo já bate; só o Firestore fica só-uid).
      var _persist = clean;
      if (typeof window !== 'undefined' && typeof window._stripStoredNamesForUidEntries === 'function') {
        var _stripped = {};
        if (Array.isArray(clean.participants)) _stripped.participants = window._stripStoredNamesForUidEntries(clean.participants);
        if (Array.isArray(clean.standbyParticipants)) _stripped.standbyParticipants = window._stripStoredNamesForUidEntries(clean.standbyParticipants);
        if (Array.isArray(clean.coHosts)) _stripped.coHosts = window._stripStoredNamesForUidEntries(clean.coHosts);
        if (Array.isArray(clean.waitlist)) _stripped.waitlist = window._stripStoredNamesForUidEntries(clean.waitlist);
        if (Object.keys(_stripped).length) _persist = Object.assign({}, clean, _stripped);
      }
      // Paridade com saveTournament: transações também recebem snapshots que podem
      // carregar rótulos W.O. legados. A cópia persistida é UID-only; `clean` continua
      // íntegro para a renderização imediata da aba que iniciou a mutação.
      if (typeof window !== 'undefined' && typeof window._stripStoredWoAccountLabels === 'function') {
        _persist = window._stripStoredWoAccountLabels(_persist);
      }
      if (typeof window !== 'undefined' && typeof window._stripStoredOrganizationAccountLabels === 'function') {
        _persist = window._stripStoredOrganizationAccountLabels(_persist);
      }
      /* ⛔ TORNEIO DIVIDIDO: ESTA PORTA NÃO DEVOLVE PARTE PESADA PRO DOCUMENTO (2.1.67).
       * `saveTournament` já fazia isso desde a Fase 2; esta aqui, não — e o estrago foi
       * MEDIDO no doc do Confra em 31/ago: `_semPesados` listava `matches`, e mesmo assim o
       * documento tinha 1 jogo em `rounds[0].matches` e 2 entradas em `participants`. Vieram
       * daqui: o mutator do W.O. empurra o marcador em `rounds[i].matches`, e o `set` abaixo
       * gravava tudo cru. Um único registro solto era o bastante pra o app concluir que já
       * tinha os 115 e nunca buscar o resto — três telas zeradas seguidas.
       *
       * ⚠️ E AQUI NÃO SE RECALCULA `_nPartes`/`_nJogos`, ao contrário do `saveTournament`.
       * Lá o objeto em memória está COMPLETO, então recontar é correto. Aqui `data` saiu do
       * documento MAGRO: recontar gravaria "1 jogo, 2 inscritos" como verdade e destruiria o
       * marcador — que é justamente o que a conta do cliente usa pra saber que falta coisa.
       * Só se REMOVE o que não devia estar no documento; os contadores ficam como estavam. */
      /* Mutação transacional também recebe documento magro: ausência do marcador não
       * autoriza devolver partes ao pai. A regra é a mesma de saveTournament. */
      var _splitMutar = (typeof window !== 'undefined') ? window._tSplit : null;
      var _foraM = (_splitMutar && typeof _splitMutar.partesParaGravar === 'function')
        ? _splitMutar.partesParaGravar(_persist) : null;
      if (_foraM && _foraM.length && typeof window !== 'undefined' && window._tSplit && typeof window._tSplit.dividir === 'function') {
        try {
          var _pM = window._tSplit.dividir(JSON.parse(JSON.stringify(_persist)), _foraM);
          if (_pM && _pM.config) {
            /* devolve pro doc o que é pesado por natureza mas NÃO está no marcador —
             * mesma razão do saveTournament: sem isso a gravação zeraria esses campos. */
            var _SM = window._tSplit;
            ((_SM && _SM.PESADOS) || ['participants', 'history']).forEach(function (k) {
              if (_foraM.indexOf(k) === -1 && _persist[k] !== undefined) _pM.config[k] = _persist[k];
            });
            _pM.config._semPesados = _foraM;
            if (_sbFora) {
              /* ⭐ SANDBOX: AQUI O OBJETO ESTÁ COMPLETO (as partes foram enxertadas antes do
               * mutator), então recontar é CORRETO — e obrigatório: o avanço criou jogos, e
               * `_nJogos` velho prometeria menos do que existe. É o oposto do caso de cima,
               * onde `data` saiu do documento magro. As partes vão pro banco depois do commit
               * (`_sbGravaPartes`), porque no sandbox não há CF que espelhe. */
              _sbDepois = _pM;
              _pM.config._nPartes = _foraM.reduce(function (acc, nome) { acc[nome] = ((_pM[nome] || []).length); return acc; }, {});
              if (_foraM.indexOf('matches') !== -1) _pM.config._nJogos = (_pM.matches || []).length;
              if (_foraM.indexOf('grupos') !== -1) _pM.config._nGrupos = (_pM.grupos || []).length;
            } else {
              if (_persist._nPartes !== undefined) _pM.config._nPartes = _persist._nPartes;
              if (_persist._nJogos !== undefined) _pM.config._nJogos = _persist._nJogos;
              if (_persist._nGrupos !== undefined) _pM.config._nGrupos = _persist._nGrupos;
            }
            _persist = _pM.config;
          }
        } catch (_eDM) {
          /* ⛔ Falhar aqui e gravar o objeto inteiro desfaria a divisão em silêncio — que é
           * exatamente o defeito que este bloco existe pra impedir. Melhor não gravar. */
          if (window._error) window._error('[fase2] não consegui dividir pra mutar ' + tournamentId, _eDM);
          throw _eDM;
        }
      }
      // O set completo deve preservar exatamente a marca lida nesta transação.
      // O cliente não pode alterar jogos físicos de produção nem decidir a marca.
      if (_phaseCertificateFromServer === undefined) delete _persist._phaseReadCertificate;
      else _persist._phaseReadCertificate = _phaseCertificateFromServer;
      // O set integral conserva cargo e projeção do documento lido nesta transação.
      // Aplicar depois dos strips evita que a sanitização genérica altere coHosts.
      if (_hasCoHostsFresh) { clean.coHosts = _coHostsFresh; _persist.coHosts = _coHostsFresh; }
      else { delete clean.coHosts; delete _persist.coHosts; }
      if (_hasAdminUidsFresh) { clean.adminUids = _adminUidsFresh; _persist.adminUids = _adminUidsFresh; }
      else { delete clean.adminUids; delete _persist.adminUids; }
      if (_hasEditorDraftFresh) { clean.editorDraftV1 = _editorDraftFresh; _persist.editorDraftV1 = _editorDraftFresh; }
      else { delete clean.editorDraftV1; delete _persist.editorDraftV1; }
      _officialFields.forEach(function(field){
        if(Object.prototype.hasOwnProperty.call(_officialFresh,field)){
          clean[field]=_officialFresh[field];_persist[field]=_officialFresh[field];
        } else {delete clean[field];delete _persist[field];}
      });
      transaction.set(ref, _persist); // set (sem merge) DENTRO da txn = clobber-free
      // Devolve o estado autoritativo HIDRATADO (group.matches como refs) pro caller
      // sincronizar o AppStore sem depender de um render pra reconstruir os grupos.
      try { if (typeof window !== 'undefined' && typeof window._hydrateMonarchGroups === 'function') window._hydrateMonarchGroups(clean); } catch (_hmErr2) {}
      return { aborted: false, data: clean };
    });
    // v1.7.29: escrita dupla também aqui — a INSCRIÇÃO passa por esta transação, então
    // v1.7.98: o espelho saiu daqui junto com o do `saveTournament` — mesma razão (regra
    // inexistente, escrita sempre negada). A verdade continua sendo o array no doc.
    /* SANDBOX DIVIDIDO: as partes vão ao banco AGORA, depois do documento. Fora da transação
     * porque só o documento cabe nela; a ordem é essa de propósito — documento primeiro faz
     * o marcador prometer antes de existir, e é preferível o contrário (parte gravada que o
     * marcador ainda não conta é invisível; marcador sem parte é tela vazia). Aborto do
     * mutator não escreve nada. */
    if (_sbFora && _sbDepois && !(_txOut && _txOut.aborted)) {
      try { await this._sbGravaPartes(tournamentId, _sbAntes, _sbDepois, _sbFora); }
      catch (_eGP) {
        if (window._error) window._error('[sandbox] o documento gravou mas as partes não — ' + tournamentId, _eGP);
        throw _eGP;
      }
    }
    return _txOut;
  },

  // E05: o placar vem do mesmo documento físico que guarda o confronto.
  // A forma do mapa é mantida enquanto as telas migram da hidratação antiga.
  _resultFromPhysicalMatch(physical, id) {
    var game = physical && physical.jogo;
    var embeddedId = game && game.id;
    var hasEmbeddedId = embeddedId != null && String(embeddedId) !== '';
    if (!physical || physical._chave !== id || !physical._loc || typeof physical._loc !== 'object' ||
        !game || typeof game !== 'object' || Array.isArray(game) ||
        (hasEmbeddedId && !((typeof embeddedId === 'string' ||
          (typeof embeddedId === 'number' && Number.isFinite(embeddedId))) && String(embeddedId) === id))) {
      throw new Error('Jogo canônico inválido: ' + id);
    }
    var result = Object.assign({}, game);
    result.id = id;
    result.matchId = id;
    if (Array.isArray(physical.playerUids)) result.playerUids = physical.playerUids.slice();
    result.roundLabel = game.roundLabel || game.label || game.roundName || '';
    return result;
  },

  async loadMatchResults(tournamentId, opts) {
    if (!this.ensureDb()) throw Object.assign(new Error('Firestore indisponível para ler resultados.'), { code: 'unavailable' });
    var limite = (opts && Number(opts.limit) > 0) ? Number(opts.limit) : 0;
    var snap = await this._tSub(tournamentId, 'matches').get({ source: 'server' });
    var entries = [];
    var self = this;
    snap.forEach(function (d) {
      entries.push([d.id, self._resultFromPhysicalMatch(d.data(), d.id)]);
    });
    if (limite) {
      var instante = function (value) {
        if (value && typeof value.toMillis === 'function') return value.toMillis();
        if (value && typeof value.seconds === 'number') return value.seconds * 1000;
        if (typeof value === 'number') return value;
        return Date.parse(value || '') || 0;
      };
      entries.sort(function (a, b) {
        var x = a[1], y = b[1];
        return instante(y.updatedAt || y.resultAt || y.startedAt) -
          instante(x.updatedAt || x.resultAt || x.startedAt);
      });
      entries = entries.slice(0, limite);
    }
    var out = {};
    entries.forEach(function (entry) { out[entry[0]] = entry[1]; });
    return out;
  },

  // Confirmação fina do placar: um único jogo físico, sem consultar `results`.
  async loadPhysicalMatchResult(tournamentId, matchId) {
    if (!this.ensureDb()) throw Object.assign(new Error('Firestore indisponível para ler o jogo.'), { code: 'unavailable' });
    var tid = String(tournamentId || '').trim();
    var id = String(matchId || '').trim();
    if (!tid || !id || tid.includes('/') || id.includes('/')) throw new Error('Identidade de jogo inválida.');
    var snap = await this._tSub(tid, 'matches').doc(id).get({ source: 'server' });
    return snap.exists ? this._resultFromPhysicalMatch(snap.data(), id) : null;
  },

  // Ficha isolada a partir do jogo canônico. O recorte contém apenas o que o card
  // usa; a autorização do documento físico e da raiz é feita pelas Rules.
  async loadCanonicalMatch(tournamentId, matchId) {
    if (!this.ensureDb()) throw Object.assign(new Error('Firestore indisponível para ler o jogo.'), { code: 'unavailable' });
    var tid = String(tournamentId || '').trim();
    var id = String(matchId || '').trim();
    if (!tid || !id || tid.includes('/') || id.includes('/')) throw new Error('Identidade de jogo inválida.');
    var matchSnap = await this._tSub(tid, 'matches').doc(id).get({ source: 'server' });
    if (!matchSnap.exists) return null;
    var physical = matchSnap.data();
    this._resultFromPhysicalMatch(physical, id);
    var game = physical && physical.jogo;
    var rootSnap = await this._tRef(tid).get({ source: 'server' });
    if (!rootSnap.exists) throw new Error('Torneio do jogo indisponível.');
    var root = rootSnap.data() || {};
    var fields = ['p1', 'p2', 'scoreP1', 'scoreP2', 'sets', 'winner', 'winnerUid',
      'winnerUids', 'draw', 'wo', 'woAbsentSide', 'pendingResult', 'team1Uids', 'team2Uids'];
    var out = { id: id, matchId: id, tournamentId: tid,
      tournamentName: root.name || '', roundLabel: game.label || game.roundName || '' };
    fields.forEach(function (field) {
      if (Object.prototype.hasOwnProperty.call(game, field)) out[field] = game[field];
    });
    return out;
  },

  // Histórico entre torneios passa pela porta que confere a visibilidade de
  // CADA raiz. O navegador não consulta collectionGroup('results') diretamente.
  // Busca todas as páginas antes de ordenar: documentos antigos podem não ter
  // updatedAt, então ordená-los na query excluiria resultados legítimos.
  async loadMyMatchResults(uid, opts) {
    if (!uid) return [];
    var out = [], cursor = null, seen = {}, seenItems = {};
    for (var page = 0; page < 100; page++) {
      var reply = await this._callFn('getTournamentResultHistoryPage', {
        targetUid: String(uid), cursor: cursor
      });
      if (!reply || !Array.isArray(reply.items)) {
        throw Object.assign(new Error('Resposta de histórico inválida'), { code: 'functions/data-loss' });
      }
      reply.items.forEach(function (item) {
        // Uma página concorrente pode repetir o último jogo da anterior. A
        // identidade física é torneio + jogo; outro torneio pode ter o mesmo ID.
        var key = item && item.tournamentId != null && item.matchId != null
          ? String(item.tournamentId) + '\u0000' + String(item.matchId) : null;
        if (key !== null) {
          if (seenItems[key]) return;
          seenItems[key] = true;
        }
        out.push(item);
      });
      if (!reply.cursor) {
        function ts(value) {
          if (value && typeof value.toMillis === 'function') return value.toMillis();
          if (value && typeof value.seconds === 'number') return value.seconds * 1000;
          if (value && typeof value._seconds === 'number') return value._seconds * 1000;
          if (typeof value === 'number') return value;
          return Date.parse(value || '') || 0;
        }
        out.sort(function (a, b) { return ts(b.updatedAt || b.resultAt) - ts(a.updatedAt || a.resultAt); });
        return opts && opts.limit ? out.slice(0, Math.max(0, Number(opts.limit) || 0)) : out;
      }
      if (seen[reply.cursor]) {
        throw Object.assign(new Error('Cursor de histórico repetido'), { code: 'functions/data-loss' });
      }
      seen[reply.cursor] = true;
      cursor = reply.cursor;
    }
    throw Object.assign(new Error('Histórico grande demais para esta leitura; tente novamente mais tarde.'),
      { code: 'functions/resource-exhausted' });
  },

  async loadScoreplaceMatchHistory(uid) {
    if (!uid) return [];
    var parts = await Promise.all([this.loadMyMatchResults(uid), this.loadUserMatchHistory(uid)]);
    if (parts[1] === null) return null;
    var tournament = parts[0].map(window._spTournamentHistoryRecord).filter(Boolean);
    return tournament.concat(parts[1]);
  },

  // Atomic enrollment — uses Firestore transaction to prevent race conditions
  // where concurrent enrollments overwrite each other's participants array
  // Fala o protocolo callable NA MÃO (POST {data} → {result}|{error}), igual
  // window._callDrawRound. NÃO usa httpsCallable de propósito: com o usuário
  // LOGADO o SDK compat tenta montar o token FCM antes de enviar e a promise
  // REJEITA sem a requisição sair ("Messaging: …") — a CF nem é tocada. Ver
  // js/views/tournaments-draw.js (_callDrawRound) e v1.3.86.
  /* ⛔⛔ A IMPLEMENTAÇÃO MORA AQUI, E NÃO PODE SAIR DAQUI (24/set/2026).
   * ⚠️ CORREÇÃO DE UM COMENTÁRIO QUE MENTIA: até hoje esta nota dizia que a função
   * "DELEGA na casa única (tournaments-draw.js `_callCF`)". Era verdade em 23/set, quando
   * a casa era lá. Na 2.3.95 a seta se inverteu — a casa passou a ser ESTA, e a `_callCF`
   * virou casca — e a nota ficou apontando para o lado errado. Anotação errada é pior que
   * anotação ausente: manda o próximo para o lugar errado com confiança.
   * ⛔ Nada de arquivo de TELA no caminho do transporte: quando a implementação morava lá,
   * um arquivo de tela que não chegasse inteiro derrubava TUDO que fala com o servidor —
   * foi assim que a lista de inscritos parou de abrir.
   * ⚠️ E DESEMBRULHA: esta função devolve `j.result` CRU, enquanto `_callCF` devolve
   * `{data: ...}`. Delegar sem o `.data` quebraria quem lê `result.ok`/`result.replay`
   * (js/store.js) e `result.tournament` (js/views/tournaments-draw.js).
   * ⚠️ E leva os TRÊS textos próprios: 'login necessário', 'App não inicializado' (SEM ponto
   * — o genérico tem ponto) e 'Falha' (o genérico diz 'Falha em <fn>'). Refactor não muda
   * mensagem em produção. */
  /* ⛔⛔ A CASA DO TRANSPORTE CALLABLE É AQUI — E NÃO PODE SAIR DAQUI. (24/set/2026)
   *
   * 🔴 O QUE ACONTECEU: em 2.3.95 eu tirei a implementação daqui e a deixei delegar para
   * `window._callCF`, que mora em `js/views/tournaments-draw.js`. Parecia arrumação — era
   * uma DEPENDÊNCIA ENTRE ARQUIVOS no caminho mais quente do app: TODA chamada de servidor
   * do FirestoreDB passa por aqui, inclusive `getTournamentEnrollmentProfiles`, que é o que
   * ABRE A LISTA DE INSCRITOS. Faltando aquele arquivo, estoura
   * `window._callCF is not a function` e a tela morre. Foi o relato do dono no mesmo dia.
   *
   * ⚠️ E "faltar arquivo" NÃO é hipótese remota neste projeto: `index.html` (procure por
   * "JS QUE CHEGOU PELA METADE") registra, medido no Sentry, que os scripts chegam
   * TRUNCADOS — o Firebase serve chunked+gzip sem `content-length`, e o Service Worker
   * cacheia um 200 com metade do corpo. Já produziu `_isTeamEnrollMode is not a function`,
   * com a função existindo em `tournaments-utils.js`. Mesmo modo de falha.
   *
   * ⇒ REGRA: esta implementação mora no arquivo que CARREGA PRIMEIRO e é INDISPENSÁVEL.
   * `window._callCF` (tournaments-draw.js) é CASCA e delega para cá. Se um dia alguém
   * quiser "unificar de novo", que unifique PARA CÁ — nunca para uma view.
   *
   * ⚠️ CONTRATO, e ele é diferente do da casca: aqui o retorno é CRU (`j.result`); a casca
   * envelopa em `{data}` porque os 52 chamadores dela leem assim. Não normalize os dois.
   * O SDK `httpsCallable` não serve nestes caminhos: com usuário logado o compat tenta
   * montar o token FCM e a promessa REJEITA antes de a requisição sair. */
  _callFnMarca: 'callfn-canonico-v1',   // ⛔ a casca procura ESTA marca (ver tournaments-draw.js)

  _centralCallableUrl(name, projectId) {
    var pid = projectId;
    if (!pid) {
      try { pid = window.firebase.app().options.projectId; } catch (_) {}
    }
    if (!pid) throw Object.assign(new Error('App não inicializado'), { code: 'functions/internal' });
    return 'https://us-central1-' + pid + '.cloudfunctions.net/' + name;
  },

  /* ⛔ A CASA DO TRANSPORTE CALLABLE É AQUI — E NÃO PODE SAIR DAQUI. A casca em
   * js/views/tournaments-draw.js só encaminha; quem fala o protocolo é esta função.
   * Mover a implementação para um arquivo de TELA foi o que derrubou a lista de
   * inscritos em 24/set/2026. Ver o bloco acima e tests/pontos-frageis.js. */
  async _callFn(name, payload, msgs) {
    msgs = (typeof msgs === 'string') ? { unauth: msgs } : (msgs || {});
    var fb = window.firebase;
    var user = fb && fb.auth && fb.auth().currentUser;
    /* ⛔⛔ EXISTEM PORTAS QUE PRECISAM RODAR DESLOGADO, E ELAS PEDEM ISSO POR ESCRITO.
     * Quase toda porta exige login, e recusar aqui é a rede que evita chamada inútil. Mas a ENTRADA
     * sem senha é, por natureza, de quem ainda não entrou: exigir login ali tornava as duas etapas
     * do passkey CÓDIGO MORTO — elas nunca chegariam ao servidor. Medido na revisão de 25/set/2026,
     * antes de qualquer pessoa tocar no botão.
     * ⛔ E a permissão é EXPLÍCITA por chamada (`msgs.semLogin`), nunca por lista de nomes aqui:
     * lista neste arquivo viraria a segunda verdade sobre quais portas são públicas — quem sabe é a
     * porta, e o servidor confere de todo jeito. */
    if (!user && !msgs.semLogin) {
      throw Object.assign(new Error(msgs.unauth || 'login necessário'), { code: 'functions/unauthenticated' });
    }
    var pid = '';
    try { pid = fb.app().options.projectId; } catch (e) {}
    if (!pid) throw Object.assign(new Error(msgs.naoInicializado || 'App não inicializado'), { code: 'functions/internal' });
    var url = this._centralCallableUrl(name, pid);
    /* Sem usuário, vai SEM cabeçalho de autorização — e o servidor decide. */
    var cab = { 'Content-Type': 'application/json' };
    if (user) cab['Authorization'] = 'Bearer ' + (await user.getIdToken());
    /* ⛔⛔ O TOKEN DO APP CHECK VAI EM TODA CHAMADA, e é ele que sustenta a porta PÚBLICA.
     *
     * ⚠️ Este transporte é montado À MÃO (não é o SDK de Functions), então o cabeçalho do App Check
     * NÃO vai sozinho — o SDK é que o acrescentaria. Foi exatamente isto que a revisão apontou: o
     * cliente mandava só `Content-Type` e, havendo sessão, `Authorization`. Sem esta linha, exigir
     * App Check no servidor recusaria TODAS as chamadas, inclusive as legítimas.
     * ⚠️ E é BEST-EFFORT: se o SDK do App Check não carregou, a chamada segue sem o cabeçalho. Quem
     * recusa é a porta que EXIGE — e só as duas do passkey exigem. Derrubar o app inteiro porque um
     * bloqueador de anúncio comeu um script seria trocar um risco por um defeito. */
    try {
      if (fb.appCheck && typeof fb.appCheck === 'function') {
        var _tk = await fb.appCheck().getToken(/* forceRefresh */ false);
        if (_tk && _tk.token) cab['X-Firebase-AppCheck'] = _tk.token;
      }
    } catch (_eAC) { /* sem token: a porta pública decide, as outras não exigem */ }
    if (typeof msgs.canSend === 'function' && !msgs.canSend()) return null;
    // A fila do Modo Quadra já possui identidade, autorização e recibo próprios.
    // O roteador regional de operação normal criaria outra intenção ao repeti-la.
    var replayTypes = { assignMatchCourt:'court', endMatchOnCourt:'court',
      setTournamentPresence:'presence', setTournamentPresenceWithWOSubstitution:'presence' };
    var contingencyReplay = !!replayTypes[name] && payload?.contingencyEnvelope?.type === replayTypes[name];
    var onlineWriters = ['assignMatchCourt','endMatchOnCourt','applyMatchResult','applyTournamentWO',
      'setTournamentPresence','setTournamentPresenceWithWOSubstitution','advanceTournamentPhase','editCanonicalTournamentSlot'];
    var permit = null;
    if (!payload?.contingencyEnvelope && !payload?.probe && payload?.tournamentId && onlineWriters.includes(name)) {
      permit = await window.ScoreplaceContingencyUI?.onlineAuthority?.(String(payload.tournamentId));
    }
    if (permit) {
      payload = { ...payload, contingencyOnline:permit, operationId:payload.operationId || crypto.randomUUID() };
    }
    if (!contingencyReplay && !permit && pid === 'scoreplace-app' && window.ScoreplaceOperationRouter &&
        window.ScoreplaceOperationRouter.names.indexOf(name) !== -1) {
      return window.ScoreplaceOperationRouter.call(name, payload, cab);
    }
    if (!contingencyReplay && !permit && pid === 'scoreplace-app' && ['assignMatchCourt', 'applyMatchResult', 'setTournamentPresence',
        'setTournamentPresenceWithWOSubstitution', 'endMatchOnCourt'].indexOf(name) !== -1) {
      throw Object.assign(new Error('Atualize o aplicativo para usar as operações do torneio.'), { code: 'functions/failed-precondition' });
    }
    var r = await fetch(url, { method: 'POST', headers: cab, body: JSON.stringify({ data: payload }) });
    var j = await r.json().catch(function () { return {}; });
    if (j && j.error) {
      // Traduz o status do protocolo callable pro mesmo `code` que o SDK daria.
      var st = String(j.error.status || '').toLowerCase().replace(/_/g, '-');
      var message = j.error.message || msgs.falha || 'Falha';
      throw Object.assign(new Error(window._offlineModeMessage?.(message,j.error.details) ?? message),
        { code:'functions/' + (st || 'internal'), details:j.error.details });
    }
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { code: 'functions/internal' });
    return (j && j.result) || {};
  },



  // Escala de arbitragem: intenção mínima; autorização, perfil e transação vivem na Function.
  async manageTournamentReferee(tournamentId, action, uid) {
    return this._callFn('manageTournamentReferee', {
      tournamentId: String(tournamentId || ''), action: String(action || ''), uid: String(uid || '')
    });
  },

  // Inscrição via Cloud Function (Admin SDK, servidor). Não há fallback de escrita
  // no cliente: autorização, validação e transação pertencem à única porta canônica.
  async enrollParticipant(tournamentId, participantObj, extraUpdates, organizerManual) {
    try {
      return await this._callFn('enrollParticipant', {
        tournamentId: String(tournamentId),
        sandbox: this._ehSandbox(tournamentId),
        participantObj: participantObj,
        extraUpdates: extraUpdates || null,
        organizerManual: organizerManual === true
      });
    } catch (e) {
      if (window._warn) window._warn('[enrollParticipant] CF falhou', e);
      if (typeof window._captureException === 'function') window._captureException(e, { area: 'enrollParticipant-cf', tournamentId: String(tournamentId), code: e && e.code });
      throw e;
    }
  },

  // Leitura privada da fonte canônica: a Function confirma que quem pede já
  // pertence ao elenco (ou à organização) e devolve só a projeção estrutural.
  async loadCanonicalTournamentRoster(tournamentId) {
    // Consumidores: _montaDeSubcolecoes valida apenas inscrições tipadas;
    // Análise/card fazem a junção explícita de placeholderReservations.
    // ⛔ Sandbox e produção têm o MESMO esquema de registrations, mas coleções e
    // permissões diferentes. O tipo explícito escolhe a coleção no servidor; a
    // callable ainda confere o carimbo e o dono, sem fallback para o original.
    var result = await this._callFn('getCanonicalTournamentRoster', {
      tournamentId: String(tournamentId || ''),
      sandbox: typeof this._ehSandbox === 'function' && this._ehSandbox(tournamentId)
    }, { semLogin: true });
    // A registration is the typed canonical record. Placeholder reservations
    // stay beside it until the organizer assigns gender/category; callers that
    // render the complete roster merge them explicitly. Merging here would make
    // the typed registration reader reject placeholders that intentionally have
    // no categoryId yet.
    var data = (result && result.data) ? result.data : result;
    if (!data || !Array.isArray(data.participants)) return result;
    var reservations = Array.isArray(data.placeholderReservations) ? data.placeholderReservations : [];
    var projected = Object.assign({}, data, { participants: data.participants.slice(), placeholderReservations: reservations });
    return (result && result.data) ? Object.assign({}, result, { data: projected }) : projected;
  },

  // Split tournaments keep generic placeholder reservations beside the
  // registration roster.  Every read surface must project those reservations
  // back into participants; otherwise the detail and analysis screens show a
  // truncated roster (for example 96 instead of 128) even though the data is
  // still persisted.  Merge by the stable manual id so this is idempotent.
  _mergePlaceholderReservationsIntoRoster(tournament) {
    if (!tournament || !Array.isArray(tournament.participants)) return tournament;
    var reservations = Array.isArray(tournament.placeholderReservations) ? tournament.placeholderReservations : [];
    if (!reservations.length) return tournament;
    var seen = Object.create(null);
    var seenPlaceholderNumbers = Object.create(null);
    var markNumber = function (name) {
      var match = String(name || '').trim().match(/^Jogador\s+0*(\d+)$/i);
      if (match) seenPlaceholderNumbers[Number(match[1])] = true;
    };
    tournament.participants.forEach(function (entry) {
      if (!entry || typeof entry !== 'object') return;
      [entry.manualParticipantId, entry.p1ManualId, entry.p2ManualId].forEach(function (value) {
        var id = String(value || '').trim();
        if (id) seen[id] = true;
      });
      (Array.isArray(entry.participants) ? entry.participants : []).forEach(function (member) {
        var id = String(member && member.manualParticipantId || '').trim();
        if (id) seen[id] = true;
        markNumber(member && (member.displayName || member.name));
      });
      markNumber(entry.p1Name);
      markNumber(entry.p2Name);
      markNumber(entry.displayName || entry.name);
    });
    reservations.forEach(function (entry) {
      if (!entry || entry.isPlaceholder !== true) return;
      var id = String(entry.manualParticipantId || '').trim();
      var name = String(entry.displayName || entry.name || '').trim();
      var number = name.match(/^Jogador\s+0*(\d+)$/i);
      if (!id || !name || seen[id] || (entry.genericPlaceholderReservation === true && number && seenPlaceholderNumbers[Number(number[1])])) return;
      seen[id] = true;
      markNumber(name);
      tournament.participants.push({
        name: name,
        displayName: name,
        manualParticipantId: id,
        isPlaceholder: true,
        genericPlaceholderReservation: entry.genericPlaceholderReservation === true,
        ...(entry.categoryId ? { categoryId:entry.categoryId, category:entry.category,
          categories:Array.isArray(entry.categories) ? entry.categories : [entry.category].filter(Boolean) } : {})
      });
    });
    return tournament;
  },

  // Sair da lista de espera é decidido no servidor contra o documento fresco.
  // Não há transação ou fallback de escrita no navegador.
  async leaveStandby(tournamentId, user) {
    void user;
    return await this._callFn('leaveStandby', { tournamentId: String(tournamentId), sandbox: this._ehSandbox(tournamentId) });
  },


  // Atomic deenrollment — prevents race conditions where deenroll overwrites
  // concurrent enrollments by other users
  // v1.2.2: assinatura UID ONLY — userEmail/userDisplayName saíram porque a identidade é o
  // uid; parâmetro que ninguém lê é convite pra alguém "usar como fallback" de novo.
  async deenrollParticipant(tournamentId, userUid) {
    try {
      return await this._callFn('deenrollParticipant', {
        tournamentId: String(tournamentId),
        sandbox: this._ehSandbox(tournamentId),
        userUid: String(userUid || '')
      });
    } catch (e) {
      if (window._warn) window._warn('[deenrollParticipant] CF falhou', e);
      if (typeof window._captureException === 'function') window._captureException(e, { area: 'deenrollParticipant-cf', tournamentId: String(tournamentId), code: e && e.code });
      throw e;
    }
  },

  // Formar/desfazer DUPLA manual via Cloud Function (Admin SDK, concorrência-safe + replica
  // pro Sandbox). Thin wrappers: o chamador (_formDuplaByUids/_splitDupla) mantém a mutação
  // em memória pra UI imediata e, no CATCH, faz o saveTournament DIRETO como fallback (persiste
  // o t já mutado se a CF estiver fora). Ver pair-core.js / [[project_draw_client_to_cf_migration]].
  async formPair(tournamentId, opts) {
    return await this._callFn('formPair', {
      tournamentId: String(tournamentId),
      sandbox: this._ehSandbox(tournamentId),
      uid1: (opts && opts.uid1) || '', manualId1: (opts && opts.manualId1) || '', name1: (opts && opts.name1) || '',
      uid2: (opts && opts.uid2) || '', manualId2: (opts && opts.manualId2) || '', name2: (opts && opts.name2) || '',
      categoryId: (opts && opts.categoryId) || '',
      pairRequestId: (opts && opts.pairRequestId) || '',
      changeRule: !!(opts && opts.changeRule)
    });
  },
  // Responder convite de co-organização/transferência. CF-ONLY: o cliente não consegue
  // gravar (o aceite muda adminUids e a regra do participante não cobre) e a CF é quem
  // valida que o destinatário da transferência é quem aceita. Identidade só por uid.
  async respondHostInvite(tournamentId, inviteType, action) {
    return await this._callFn('respondHostInvite', {
      tournamentId: String(tournamentId),
      inviteType: String(inviteType || ''),
      action: String(action || '')
    });
  },
  async splitPair(tournamentId, opts) {
    return await this._callFn('splitPair', {
      tournamentId: String(tournamentId),
      sandbox: this._ehSandbox(tournamentId),
      id1: (opts && opts.id1) != null ? opts.id1 : '',
      id2: (opts && opts.id2) != null ? opts.id2 : '',
      uid1: (opts && opts.uid1) || '', manualId1: (opts && opts.manualId1) || '',
      uid2: (opts && opts.uid2) || '', manualId2: (opts && opts.manualId2) || '',
      categoryId: (opts && opts.categoryId) || ''
    });
  },
  // CF-only da DUPLA NA LISTA DE ESPERA: formar (funde _lateJoin + presença + integra na chave,
  // atômico) e desfazer. A CF (functions-autodraw) devolve `tournament` pro cliente refletir sem
  // reload. key1/key2 = uid||nome dos 2 avulsos; id1/id2 = identidade dos membros da dupla.
  async formLatePair(tournamentId, opts) {
    return await this._callFn('formLatePair', {
      tournamentId: String(tournamentId),
      key1: (opts && opts.key1) || '', key2: (opts && opts.key2) || ''
    });
  },
  async splitLatePair(tournamentId, opts) {
    return await this._callFn('splitLatePair', {
      tournamentId: String(tournamentId),
      id1: (opts && opts.id1) != null ? opts.id1 : '',
      id2: (opts && opts.id2) != null ? opts.id2 : ''
    });
  },

  // APAGAR UM TORNEIO É UMA OPERAÇÃO DO SERVIDOR. A implementação anterior fazia a remoção
  // direta do navegador e capturava o erro: a tela escondia o torneio, embora ele continuasse
  // no Firestore e voltasse no próximo carregamento. A callable autentica, autoriza pelo
  // documento fresco e só responde depois de apagar a raiz; o gatilho server-side limpa as
  // cópias/subcoleções e grava a auditoria. Sem fallback local: apagar que não confirmou NÃO
  // desaparece da tela.
  async deleteTournament(tournamentId) {
    if (!this.db) throw new Error('Banco indisponível');
    var tId = String(tournamentId);
    var send = permit => this._callFn('deleteTournament',
      permit ? { tournamentId:tId,contingencyOnline:permit } : { tournamentId:tId });
    return window.ScoreplaceContingencyUI?.deleteTournament
      ? window.ScoreplaceContingencyUI.deleteTournament(tId,send) : send();
  },

  async loadAllTournaments(opts) {
    opts = opts || {};
    if (!this.db) {
      if (opts.requireRemote) throw Object.assign(new Error('Servidor indisponível para carregar torneios.'), { code: 'unavailable' });
      return [];
    }
    try {
      // O fallback sem usuário só pode enumerar torneios gerais. Uma consulta
      // sem filtro falha diante de organizerOnly e revelaria dados privados.
      var snap = await this.db.collection('tournaments')
        .where('isPublic', '==', true).get({ source: 'server' });
      try { if (window._noteFsReads) window._noteFsReads(snap.size, 'load-all-tourns'); } catch (e) {}
      var tournaments = [];
      snap.forEach(function(doc) {
        var d = doc.data();
        if (d) tournaments.push(typeof window._projectTournamentPhasesForRead === 'function' ? window._projectTournamentPhasesForRead(d) : d);
      });
      // Torneios carregados do Firestore
      return tournaments;
    } catch (e) {
      window._error('Erro ao carregar torneios:', e);
      if (typeof window._captureException === 'function') {
        window._captureException(e, { area: 'loadAllTournaments', code: e && e.code });
      }
      if (opts.requireRemote) throw e;
      return [];
    }
  },

  // Scoped load: returns only tournaments the user has a relationship with
  // (creator / organizer / active co-host / participant) via the denormalized
  // `memberUids` field. Replaces `loadAllTournaments()` at login once the
  // backfill is complete and the composite index is live. Kept side-by-side
  // for now so the swap is a one-line change.
  // v1.2.2: UID ONLY (era loadMyTournaments(email) → where memberEmails).
  async loadMyTournaments(uid, opts) {
    opts = opts || {};
    if (!this.db || !uid) {
      if (opts.requireRemote) throw Object.assign(new Error('Servidor indisponível para carregar torneios.'), { code: 'unavailable' });
      return [];
    }
    // ⭐ 2.0.95 — "MEUS TORNEIOS" LÊ O ÍNDICE, não o torneio inteiro.
    //
    // Esta tela desenha CARTÕES, e cartão não usa jogos, inscritos nem histórico. Lendo o
    // documento completo ela arrastava o torneio inteiro pra cada linha da lista.
    // MEDIDO no uid do organizador da Confra (scripts/medir-meus-torneios.js):
    //     documento COMPLETO ... 518 KB      RESUMO ... 25 KB
    // Abrir o torneio segue trocando o resumo pelo completo (`_ensureTournamentLoaded`).
    //
    // ⚠️ REDE: resumo vazio ⇒ cai no caminho antigo. Lista vazia por causa da migração
    // seria MUITO pior que lista pesada — o torneio da pessoa sumir da tela dela.
    // O espelho é conferido todo dia por scripts/conferir-banco-novo.js (39/39 idênticos).
    var _viaResumo = [];
    var _resumosFullRead = [];
    try {
      var snapS = await this.db.collection('tournaments_summary')
        .where('memberUids', 'array-contains', uid)
        .get({ source: 'server' });
      var refereeSnapS = await this.db.collection('tournaments_summary')
        .where('refereeUids', 'array-contains', uid)
        .where('isSandbox', '==', false)
        .get({ source: 'server' });
      try { if (window._noteFsReads) window._noteFsReads(snapS.size, 'meus-torneios-resumo'); } catch (e) {}
      var seenSummaryIds = Object.create(null);
      [snapS, refereeSnapS].forEach(function (querySnap) { querySnap.forEach(function (doc) {
        if (seenSummaryIds[doc.id]) return;
        seenSummaryIds[doc.id] = true;
        var d = doc.data();
        if (!d) return;
        if (d.organizerOnly === true && d.creatorUid !== uid && !(Array.isArray(d.memberUids) && d.memberUids.indexOf(uid) !== -1) && !(Array.isArray(d.refereeUids) && d.refereeUids.indexOf(uid) !== -1)) return;
        // Um resumo marcado pelo servidor como incompleto nunca é tratado como
        // estado atual: buscamos o canônico diretamente, com source=server.
        // Isso mantém o caminho leve para todos os demais torneios.
        if (d.requiresFullRead === true) {
          _resumosFullRead.push(doc.id);
          return;
        }
        d._docId = doc.id;
        if (!d.id) d.id = doc.id;
        // sentinela: se alguém pedir jogo/inscrito a este documento leve, o app avisa
        // com o rastro de quem pediu (ver `_marcaResumo` em store.js)
        if (typeof window._marcaResumo === 'function') window._marcaResumo(d);
        _viaResumo.push(typeof window._projectTournamentPhasesForRead === 'function' ? window._projectTournamentPhasesForRead(d) : d);
      }); });
    } catch (eR) {
      window._warn('[meus torneios] resumo indisponível, caindo no caminho antigo:', eR && eR.message);
    }
    if (_resumosFullRead.length) {
      var completos = await Promise.all(_resumosFullRead.map(async (id) => {
        try {
          var d = await this._loadCompleteTournamentFromServer(id);
          if (!d) return null;
          if (!d || d.testModeEnabled === true) return null;
          var hosts = Array.isArray(d.coHosts) ? d.coHosts : [];
          var relacionado = d.creatorUid === uid || d.organizerUid === uid || d.organizerId === uid ||
            (Array.isArray(d.memberUids) && d.memberUids.indexOf(uid) !== -1) ||
            (Array.isArray(d.adminUids) && d.adminUids.indexOf(uid) !== -1) ||
            (Array.isArray(d.refereeUids) && d.refereeUids.indexOf(uid) !== -1) ||
            hosts.some((host) => host && (host.uid || host) === uid && host.status !== 'revoked');
          if (!relacionado) return null;
          d._docId = d._docId || id;
          if (!d.id) d.id = id;
          return d;
        } catch (error) {
          window._warn('[meus torneios] canônico indisponível para resumo incompleto:', id, error && error.message);
          var code = String(error && error.code || '').toLowerCase();
          // Um resumo antigo pode continuar indexado depois que o acesso privado
          // foi revogado. Nesse caso o servidor é a autoridade: omita o torneio.
          if (code === 'permission-denied' || code === 'not-found' || code === '5' || code === '7') return null;
          // Só erros transitórios justificam abortar a lista; falhas permanentes
          // num resumo isolado não podem derrubar todos os outros torneios.
          if (['aborted', 'unavailable', 'deadline-exceeded', 'internal', 'resource-exhausted', '10', '14', '4', '8'].indexOf(code) >= 0) throw error;
          return null;
        }
      }));
      completos.forEach(function (d) { if (d) _viaResumo.push(d); });
    }
    if (_viaResumo.length) return _viaResumo;

    try {
      var snap = await this.db.collection('tournaments')
        .where('memberUids', 'array-contains', uid)
        .get({ source: 'server' });
      var refereeSnap = await this.db.collection('tournaments')
        .where('refereeUids', 'array-contains', uid)
        .get({ source: 'server' });
      try { if (window._noteFsReads) window._noteFsReads(snap.size, 'meus-torneios-completo'); } catch (e) {}
      var tournaments = [];
      var seenTournamentIds = Object.create(null);
      [snap, refereeSnap].forEach(function(querySnap) { querySnap.forEach(function(doc) {
        if (seenTournamentIds[doc.id]) return;
        seenTournamentIds[doc.id] = true;
        var d = doc.data();
        if (d) tournaments.push(typeof window._projectTournamentPhasesForRead === 'function' ? window._projectTournamentPhasesForRead(d) : d);
      }); });
      return tournaments;
    } catch (e) {
      window._error('Erro ao carregar torneios do usuário:', e);
      if (opts.requireRemote) throw e;
      return [];
    }
  },

  /* ⛔⛔ `loadPublicOpenTournaments` FOI APAGADA (24/set/2026), e ela era uma ARMADILHA.
   *
   * Ela já não era usada: quem carrega a descoberta é `loadAllPublicTournaments`, abaixo. Mas
   * ficava como QUEDA em `store.js` (`loadAllPublicTournaments || loadPublicOpenTournaments`),
   * e a queda estava quebrada de duas formas — as duas silenciosas:
   *   ① a consulta era `isPublic == true` + `orderBy('createdAt','desc')`, e o índice declarado
   *      é `isPublic + status + createdAt`, que NÃO serve essa forma. MEDIDO: rodando a consulta
   *      no projeto, ela falha com FAILED_PRECONDITION;
   *   ② o `catch` dela devolvia LISTA VAZIA. Se a função boa faltasse, a descoberta ficaria em
   *      branco sem uma única mensagem na tela.
   * ⛔ Queda que devolve dado silenciosamente errado é pior que não ter queda: o repositório já
   * registra que NÃO FECHAR vence FECHAR ERRADO. E o `orderBy` tinha um segundo defeito
   * conhecido — exclui em silêncio quem não tem `createdAt`, que é exatamente por que a função
   * boa o removeu.
   * ⚠️ Ela também me custou tempo HOJE: li a consulta dela, vi o índice faltando e quase
   * relatei que a descoberta pública estava quebrada em produção. Não estava.
   * [[feedback_fallback_local_recria_a_divergencia]] [[feedback_engolir_erro_custa_horas_do_dono]] */

  // v0.16.57: novo loader que retorna TODOS os torneios públicos (sem filtro
  // de status). Diferente de `loadPublicOpenTournaments`, que filtra apenas
  // os "open"/Liga-aceitando-inscrição, este traz tudo (open, closed, active,
  // finished). Usado pelo dashboard pra mostrar 4 categorias separadas:
  // (a) inscrições abertas, (b) em andamento, (c) inscrições encerradas sem
  // sorteio, (d) encerrados. Categorização vai pra client-side.
  // ⭐ 2.0.91 — BUSCA NO SERVIDOR. Ordem do dono: "as buscas e filtro precisam voltar
  // a funcionar… achava, mas não mostrava, e achar e não mostrar é não achar".
  // A busca da tela inicial só filtrava os cartões JÁ DESENHADOS: torneio antigo, de
  // outra cidade ou que a pessoa não participa era INENCONTRÁVEL — não por estar
  // escondido, mas por nunca ter chegado ao aparelho.
  // O resumo (`tournaments_summary`) já carrega `nameLower` e `tokens` SEM ACENTO
  // exatamente pra isto. Duas consultas baratas, sobre documentos de ~2 KB:
  //   · `tokens array-contains` → casa PALAVRA inteira ("confra", "clinica")
  //   · `nameLower` por FAIXA   → casa PREFIXO ("conf" acha "Confra")
  // ⛔ Ambas são índice de campo ÚNICO: o Firestore cria sozinho, sem migração.
  async buscarTorneios(q, limite) {
    if (!this.db) return [];
    var termo = String(q || '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (termo.length < 3) return [];      // 1-2 letras casaria com meio banco
    var lim = Math.max(1, Math.min(40, limite || 20));
    var achados = {};
    var fullReadIds = [];
    var colher = function (snap) {
      snap.forEach(function (doc) {
        var d = doc.data(); if (!d) return;
        if (d.requiresFullRead === true) { fullReadIds.push(doc.id); return; }
        d._docId = doc.id; if (!d.id) d.id = doc.id;
        achados[String(d.id)] = d;
      });
    };
    try {
      var col = this.db.collection('tournaments_summary');
      var r = await Promise.all([
        col.where('tokens', 'array-contains', termo).limit(lim).get().catch(function () { return { forEach: function () {} }; }),
        col.where('nameLower', '>=', termo).where('nameLower', '<=', termo + '\uf8ff').limit(lim).get().catch(function () { return { forEach: function () {} }; })
      ]);
      r.forEach(colher);
      try { if (window._noteFsReads) window._noteFsReads(Object.keys(achados).length, 'busca-torneios'); } catch (e) {}
    } catch (e) {
      window._warn('[busca] falhou:', e && e.message);
      return [];
    }
    if (fullReadIds.length) {
      var fullRead = await Promise.all(fullReadIds.map(async (id) => {
        try {
          var d = await this._loadCompleteTournamentFromServer(id);
          if (!d) return null;
          if (!d || d.testModeEnabled === true) return null;
          d._docId = d._docId || String(id);
          return d;
        } catch (error) {
          window._warn('[busca] canônico indisponível para resumo incompleto:', id, error && error.message);
          var code = String(error && error.code || '').toLowerCase().replace(/^firestore\//, '');
          // Ausência e regras de acesso significam que esse marcador não pode
          // ser exibido. Falhas de rede/servidor precisam chegar à UI para que
          // a busca não esconda silenciosamente um torneio válido.
          if (code === 'permission-denied' || code === 'not-found' || code === '7' || code === '5') return null;
          throw error;
        }
      }));
      fullRead.forEach(function (d) { if (d) achados[String(d.id)] = d; });
    }
    return Object.keys(achados).map(function (k) { return achados[k]; });
  },

  async loadAllPublicTournaments(opts) {
    if (!this.db) return { tournaments: [], nextCursor: null, hasMore: false };
    opts = opts || {};
    try {
      // v0.16.62: REMOVIDO `.orderBy('createdAt', 'desc')` da query Firestore.
      // Causa-raiz do bug "Nelson não vê torneios públicos" mesmo com Liga
      // existindo no banco com isPublic=true: Firestore EXCLUI docs do
      // resultado de orderBy quando o campo de ordenação está ausente OU
      // num tipo inconsistente. Como `createdAt` é salvo como ISO string
      // em alguns paths, mas pode estar undefined em docs criados via
      // outros caminhos (ou via update sem o campo), a query orderBy zerava
      // tudo silenciosamente. Fix: query single-field `where('isPublic',
      // '==', true).limit(N)` SEM orderBy. Ordenação por createdAt vira
      // client-side. Custo: paginação por cursor não funciona temporaria-
      // mente (volume alpha é baixo, aceitável). Quando crescer a base,
      // backfill `createdAt` em todos os docs e voltar pro orderBy server-side.
      // ⭐ 2.0.90 — A VITRINE LÊ O RESUMO, NÃO O TORNEIO INTEIRO.
      // MEDIDO na base real: o documento do Confra tem 236 KB; o resumo dele, 11 KB.
      // Na medição da migração, 421 KB → 62 KB (85% menos). Antes, a vitrine
      // lia documentos COMPLETOS — jogos, inscritos e histórico — para cartões
      // de duas linhas. Ver docs/ARQUITETURA-DE-DADOS.md.
      // ⛔ O resumo vem marcado com `_resumo: true`: quem ABRE o torneio troca pelo
      // documento completo (`_ensureTournamentLoaded`), e a tela de detalhe não muda.
      // ⚠️ REDE: se a coleção de resumo vier vazia (regra, backfill em falta, projeto
      // novo), cai no caminho ANTIGO. Vitrine vazia por causa de migração seria pior
      // que vitrine pesada.
      var tournaments = [];
      var _resumosFullRead = [];
      var _viaResumo = false;
      /* ⛔ R1.3 · A CONTAGEM TEM QUE SOBREVIVER AOS DOIS CAMINHOS. O log final lia
       * `snap.size` — e `snap` só nasce dentro do `if (!_viaResumo)`. Quando o caminho do
       * RESUMO dava certo (o normal desde a 2.0.90), `snap` era `undefined`, o log lançava
       * `TypeError: Cannot read properties of undefined (reading 'size')`, e o `catch` lá
       * embaixo devolvia `{ tournaments: [] }`. Ou seja: a vitrine voltava VAZIA depois de
       * ter lido os resumos com sucesso — o dado estava na mão e era jogado fora por uma
       * linha de LOG. Medido em produção na 2.1.73: 5 exceções por carregamento.
       * ⚠️ `var` hoisted engana: a variável existe, só não tem valor. Nada avisa.
       * [[project_vitrine_volta_vazia_snap_indefinido]] */
      var _lidos = 0;
      try {
        var qs = this.db.collection('tournaments_summary')
          .where('isPublic', '==', true);
        var snapS = await qs.get({ source: 'server' });
        _lidos = snapS.size;
        try { if (window._noteFsReads) window._noteFsReads(snapS.size, 'load-all-public-resumo'); } catch (e) {}
        snapS.forEach(function (doc) {
          var d = doc.data();
          if (!d) return;
          d._docId = doc.id;
          if (!d.id) d.id = doc.id;
          // A fallback marker is an index-only document, not a card projection.
          // Hydrate these rare cases from the canonical server document so the
          // public list never renders a plausible but incomplete tournament.
          if (d.requiresFullRead === true) {
            _resumosFullRead.push(doc.id);
            return;
          }
          // ⭐ sentinela: se alguém pedir jogo/inscrito a este documento leve, o app
          // avisa com o rastro de quem pediu (ver `_marcaResumo` em store.js).
          if (typeof window._marcaResumo === 'function') window._marcaResumo(d);
          tournaments.push(d);
        });
        _viaResumo = tournaments.length > 0;
      } catch (eR) {
        window._warn('[vitrine] resumo indisponível, caindo no caminho antigo:', eR && eR.message);
      }

      if (_resumosFullRead.length) {
        var fullReadFailed = false;
        var completosResumo = await Promise.all(_resumosFullRead.map(async (id) => {
          try {
            var d = await this._loadCompleteTournamentFromServer(id);
            if (!d) return null;
            if (!d || d.isPublic !== true || d.testModeEnabled === true || d.organizerOnly === true) return null;
            d._docId = d._docId || String(id);
            return d;
          } catch (error) {
            fullReadFailed = true;
            window._warn('[vitrine] canônico indisponível para resumo incompleto:', id, error && error.message);
            return null;
          }
        }));
        completosResumo.forEach(function (d) { if (d) tournaments.push(d); });
        _lidos += _resumosFullRead.length;
        _viaResumo = tournaments.length > 0;
        if (fullReadFailed) {
          // Don't silently hide a public tournament if its canonical fallback
          // was temporarily unavailable; use the existing complete-list path.
          tournaments = [];
          _viaResumo = false;
        }
      }

      if (!_viaResumo) {
        // Contingência cara: se a consulta de resumos vier vazia ou falhar,
        // ler todos os documentos públicos completos. Um teto aqui voltaria
        // a ocultar torneios sem existir paginação funcional na dashboard.
        // Esta leitura cresce com a base; manter o custo observável em _noteFsReads.
        var q = this.db.collection('tournaments')
          .where('isPublic', '==', true);
        var snap = await q.get({ source: 'server' });
        _lidos = snap.size;
        try { if (window._noteFsReads) window._noteFsReads(snap.size, 'load-all-public'); } catch (e) {}
        snap.forEach(function(doc) {
          var d = doc.data();
          if (!d) return;
          d._docId = doc.id;
          tournaments.push(d);
        });
      }
      // Sort client-side por createdAt desc. Docs sem createdAt vão pro fim.
      tournaments.sort(function(a, b) {
        var aT = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        var bT = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return bT - aT;
      });
      window._log('[loadAllPublicTournaments v0.16.62]',
        { via: _viaResumo ? 'resumo' : 'completo', lidos: _lidos, returned: tournaments.length, hasMore: false });
      return {
        tournaments: tournaments,
        nextCursor: null, // paginação por cursor desabilitada temporariamente
        hasMore: false
      };
    } catch (e) {
      window._error('Erro ao carregar todos os torneios públicos:', e);
      if (opts.requireRemote) throw e;
      return { tournaments: [], nextCursor: null, hasMore: false };
    }
  },

  // Scan open tournaments across the whole DB — used by the nearby/sport-match
  // notification check, which has to look outside the current user's scoped
  // load (that's the whole point: show tournaments they aren't part of yet).
  // Filtra client-side por status ausente OU 'open' — docs legacy criados
  // antes do default explícito (v0.15.5) não têm status. Mesmo pattern
  // aplicado em loadPublicOpenTournaments.
  async loadOpenTournaments() {
    if (!this.db) return [];
    try {
      // O aviso de proximidade divulga torneios a quem não está inscrito:
      // somente os gerais entram nessa consulta, inclusive no app antigo.
      var snap = await this.db.collection('tournaments')
        .where('isPublic', '==', true).get();
      try { if (window._noteFsReads) window._noteFsReads(snap.size, 'load-all-tourns2'); } catch (e) {}
      var tournaments = [];
      snap.forEach(function(doc) {
        var d = doc.data();
        if (!d) return;
        var st = d.status;
        if (!st || st === 'open') tournaments.push(d);
      });
      return tournaments;
    } catch (e) {
      window._error('Erro ao carregar torneios abertos:', e);
      return [];
    }
  },

  // Fetch one tournament by id — used by direct/invite links when the
  // tournament isn't in the scoped load (e.g. public tournament the user
  // hasn't joined yet).
  /* ── FASE 2a · O LEITOR SABE MONTAR O TORNEIO DAS SUBCOLEÇÕES ───────────────────
   *
   * Ainda NÃO muda nada: enquanto o documento carregar os jogos, é dele que eles saem.
   * Isto existe pra que o passo seguinte (tirar os jogos do documento, que é o que
   * REMOVE O TETO de 1 MB) possa acontecer torneio a torneio, sem release nenhum: basta
   * o documento passar a dizer `_semPesados: ['matches']` e este leitor assume.
   *
   * ⛔ O GATILHO É O MARCADOR, NUNCA A AUSÊNCIA. Torneio recém-criado também não tem
   * jogo — se eu disparasse por "não tem rounds", ele iria buscar subcoleção vazia e o
   * torneio abriria vazio. Ausência não é a mesma coisa que "mudou de lugar".
   *
   * ⚠️ E ISTO CUSTA LEITURA: o documento é 1 leitura; a subcoleção de jogos do Confra são
   * 112. A troca vale porque ABRIR acontece às vezes e LANÇAR PLACAR acontece o tempo
   * todo (hoje cada placar reescreve e ecoa 238 KB pra toda tela aberta). Por isso só o
   * que a tela precisa é buscado — `history` fica no documento até ter motivo pra sair.
   * Ver docs/FASE2-JOGOS-EM-SUBCOLECAO.md.
   */
  async _montaDeSubcolecoes(id, config, quais) {
    // ⭐ UM CAMINHO SÓ: quem sabe quais partes existem, em que coleção cada uma mora e o
    // que fazer quando falta é `montarDoBanco` (split-core, vendorizado). Aqui fica só o
    // que de fato é DAQUI: como se lê uma coleção com o SDK do cliente.
    var S = (typeof window !== 'undefined') ? window._tSplit : null;
    if (!S || typeof S.montarDoBanco !== 'function') {
      window._error('[fase2] falta o tradutor (_tSplit) — o torneio abriria sem jogos');
      throw new Error('tradutor indisponível');
    }
    var self = this;
    var lidos = 0;
    try {
      var t = await S.montarDoBanco(config, async function (colecao) {
        /* ⛔ Um torneio migrado tem UM elenco: registrations via callable. Não
         * consultar `inscritos` nem por um instante; o espelho antigo de 96
         * Jogador NN já foi exibido como se fosse a verdade em produção. */
        if (colecao === 'inscritos' && config && config.canonicalRegistrationMigration &&
            config.canonicalRegistrationMigration.fingerprint) return [];
        // pela porta única (`_tSub`): é ela que decide entre tournaments e sandboxes
        /* A abertura de uma chave decide W.O., dupla e placar. A resposta padrão do
         * Firestore pode ser o IndexedDB local; tratá-la como "carregado" transforma
         * um retrato antigo em verdade e a tela passa a divergir do servidor. Para uma
         * parte dividida, só o servidor pode satisfazer a abertura. Sem rede, a chamada
         * falha e a interface permanece em carregamento/erro — nunca exibe o elenco
         * antigo como se estivesse confirmado. */
        var snap = await self._tSub(id, colecao).get({ source: 'server' });
        lidos += snap.size;
        var arr = []; snap.forEach(function (d) { var v = d.data(); if (v) arr.push(v); });
        return arr;
      });
      var _migration = (t && t.canonicalRegistrationMigration) || {};
      if (_migration.fingerprint) {
        if (typeof self.loadCanonicalTournamentRoster !== 'function') throw new Error('leitor canônico de inscrições indisponível');
        var _canonical = await self.loadCanonicalTournamentRoster(id);
        if (!_canonical || !Array.isArray(_canonical.participants)) throw new Error('resposta canônica de inscrições inválida');
        var _expected = Number(_migration.registrationCount || 0);
        if (Number(_canonical.registrationCount || 0) !== _expected) {
          throw new Error('inscrições canônicas divergentes: esperado ' + _expected + ', recebido ' + Number(_canonical.registrationCount || 0));
        }
        var _categoryLabels = {};
        (Array.isArray(_canonical.categoryDefinitions) ? _canonical.categoryDefinitions : []).forEach(function (definition) {
          if (definition && definition.id && definition.label) _categoryLabels[String(definition.id)] = String(definition.label);
        });
        var _projectCanonicalEntry = function (entry) {
          if (!entry || typeof entry !== 'object') throw new Error('participante canônico inválido');
          var projected = Object.assign({}, entry);
          var categoryId = String(projected.categoryId || projected.category || '').trim();
          var categoryLabel = _categoryLabels[categoryId];
          // Reservas de placeholder pareadas em torneio de duplas usam a
          // sentinela canônica até o organizador atribuir a categoria.
          if (!categoryLabel && categoryId === '__uncategorized__') categoryLabel = 'Sem categoria';
          if (!categoryId || !categoryLabel) throw new Error('categoria canônica sem rótulo tipado');
          // Compatibilidade de desenho: o legado continua exibindo `category`,
          // mas toda ação nova lê `categoryId` (o valor estrutural).
          projected.categoryId = categoryId;
          projected.category = categoryLabel;
          projected.categories = [categoryLabel];
          return projected;
        };
        t.participants = _canonical.participants.map(_projectCanonicalEntry);
        t.standbyParticipants = (Array.isArray(_canonical.standbyParticipants)
          ? _canonical.standbyParticipants : []).map(_projectCanonicalEntry);
        // O espelho legado nunca complementa uma leitura canônica, nem para
        // usuários sem permissão de ver quem ainda aguarda vaga.
        t.waitlist = [];
        t.monarchWaitlist = {};
        // O contador `_nPartes.participants` pertence ao espelho legado. No Neon ele
        // ainda anuncia 192 embora a projeção canônica atual contenha 128 pessoas.
        // O recibo da callable, conferido acima com o documento do servidor, é a
        // prova de que ESTA versão do elenco terminou de carregar.
        Object.defineProperty(t, '_canonicalRosterReceipt', {
          value: String(_migration.fingerprint) + ':' + _expected,
          writable: true, configurable: true, enumerable: false
        });
        // Reserva de vaga não é inscrição e portanto não tem categoryId. Ela é
        // persistida separadamente e só integra a projeção visual/organizacional
        // até que uma pessoa real seja inscrita na categoria apropriada.
        var _reservationSeen = {};
        var _reservationNumbers = {};
        var _markReservationNumber = function (name) {
          var match = String(name || '').trim().match(/^Jogador\s+0*(\d+)$/i);
          if (match) _reservationNumbers[Number(match[1])] = true;
        };
        t.participants.forEach(function (entry) {
          if (!entry || typeof entry !== 'object') return;
          [entry.manualParticipantId, entry.p1ManualId, entry.p2ManualId].forEach(function (value) {
            var id = String(value || '').trim();
            if (id) _reservationSeen[id] = true;
          });
          (Array.isArray(entry.participants) ? entry.participants : []).forEach(function (member) {
            var id = String(member && member.manualParticipantId || '').trim();
            if (id) _reservationSeen[id] = true;
            _markReservationNumber(member && (member.displayName || member.name));
          });
          _markReservationNumber(entry.p1Name);
          _markReservationNumber(entry.p2Name);
          _markReservationNumber(entry.displayName || entry.name);
        });
        var _reservations = Array.isArray(t.placeholderReservations) ? t.placeholderReservations : [];
        _reservations.forEach(function (entry) {
          if (!entry || entry.isPlaceholder !== true) return;
          var manualId = String(entry.manualParticipantId || '').trim();
          var name = String(entry.displayName || entry.name || '').trim();
          var number = name.match(/^Jogador\s+0*(\d+)$/i);
          if (!manualId || !name || _reservationSeen[manualId] || (entry.genericPlaceholderReservation === true && number && _reservationNumbers[Number(number[1])])) return;
          _reservationSeen[manualId] = true;
          _markReservationNumber(name);
          t.participants.push({ name: name, displayName: name, manualParticipantId: manualId, isPlaceholder: true,
            genericPlaceholderReservation: entry.genericPlaceholderReservation === true,
            ...(entry.categoryId ? { categoryId:entry.categoryId, category:entry.category,
              categories:Array.isArray(entry.categories) ? entry.categories : [entry.category].filter(Boolean) } : {}) });
        });
        t.categoryDefinitions = _canonical.categoryDefinitions;
      }
      try { if (window._noteFsReads) window._noteFsReads(lidos, 'abrir-torneio-subcolecao'); } catch (e) {}
      return (typeof window._projectTournamentPhasesForRead === 'function') ? window._projectTournamentPhasesForRead(t) : t;
    } catch (e) {
      // ⛔ NÃO devolver o config cru: config cru é torneio SEM JOGOS, e entregar isso em
      // silêncio foi o que pintou chave vazia pra todo mundo em 26/ago.
      window._error('[fase2] não consegui montar ' + id, e);
      throw e;
    }
  },

  /* ── ENFILEIRA A INTENÇÃO DE PLACAR (2.0.103) ─────────────────────────────────
   * Chamada quando a CF `applyMatchResult` NÃO respondeu (rede, CF fora, aparelho sem
   * sinal na quadra). Antes disso a queda era o MOTOR LOCAL — e o dono proibiu:
   * _"imagina diferentes clientes com diferentes versões encerrando as rodadas e gerando
   * a seguinte cada um com um código. de forma alguma. tudo na cf"_.
   *
   * ⭐ POR QUE UMA ESCRITA COMUM, E NÃO OUTRA CHAMADA. `enablePersistence` está ligado —
   * o log do boot diz "persistência offline ATIVA: saves sobrevivem a fechar o app". Uma
   * escrita de Firestore sem sinal NÃO falha: o SDK enfileira e entrega sozinho quando a
   * rede volta, mesmo que o app tenha sido fechado no meio. Uma CF chamável não tem nada
   * disso — falha na hora. Por isso a intenção vai por escrita, e quem APLICA é o gatilho
   * `applyQueuedResult`, no servidor, com a MESMA função da porta chamável.
   *
   * ⭐ O ID SAI DA INTENÇÃO, não é sorteado: reenviar a mesma coisa cai no MESMO documento
   * e o gatilho roda uma vez só. A CF chamável pode ter aplicado e a resposta ter se
   * perdido na volta — nesse caso o cliente enfileira sem saber, e aplicar placar DUAS
   * vezes é o pior erro possível aqui. (2ª trava: o motor recusa sozinho quando o jogo já
   * tem aquele resultado, e recusa é resposta legítima.)
   *
   * ⛔ NÃO devolve promessa de que o servidor aplicou — devolve que a intenção FOI ACEITA
   * localmente. É por isso que quem chama avisa "vai entrar quando a conexão voltar" em
   * vez de "pronto": prometer o que não aconteceu é pior que avisar que falta.
   */
  async enfileirarPlacar(tournamentId, matchId, payload, logMessage, actor) {
    if (!this.db || !tournamentId || !matchId || !actor || !actor.uid) return false;
    var _hash = function (txt) {
      var h = 0x811c9dc5;
      for (var i = 0; i < txt.length; i++) { h ^= txt.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
      return h.toString(36);
    };
    var corpo = JSON.stringify({ m: String(matchId), p: payload, l: logMessage || '' });
    var id = String(matchId).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60) + '-' +
             String(actor.uid).slice(0, 8) + '-' + _hash(corpo);
    var item = {
      matchId: String(matchId),
      operationId: (window.crypto && typeof window.crypto.randomUUID === 'function') ? window.crypto.randomUUID() : undefined,
      payload: payload,
      logMessage: logMessage || '',
      actorUid: String(actor.uid),
      actorEmail: actor.email || '',
      at: Date.now(),
      appVersion: (typeof window !== 'undefined' && window.SCOREPLACE_VERSION) || ''
    };
    // ⚠️ SEM await no set: offline ele SÓ resolve quando a rede voltar (pode ser horas), e
    // esperar aqui travaria a tela na quadra — que é justamente o caso que isto atende.
    // O SDK já persistiu localmente quando `set` retorna o objeto; a promessa é a
    // confirmação do SERVIDOR, e essa a gente não espera de propósito.
    try {
      this._tSub(tournamentId, 'resultQueue').doc(id).set(item)
        .catch(function (e) { if (window._warn) window._warn('[filaPlacar] servidor recusou a intenção', e); });
      return true;
    } catch (e) {
      if (window._error) window._error('[filaPlacar] não consegui enfileirar', e);
      return false;
    }
  },

  /* ── O LOG INTEIRO, QUANDO O DOCUMENTO SÓ TEM A CAUDA ──────────────────────────
   * O histórico é o único campo do torneio que cresce PRA SEMPRE (`rounds` para quando o
   * torneio acaba; o log não). Medido em 26/ago: 37 KB dos 245 KB do Confra. Por isso a
   * cauda dele é podada do documento — e o que foi podado continua inteiro na subcoleção,
   * que o gatilho mantém em modo "só cresce".
   *
   * ⛔ PODAR SEM ISTO SERIA APAGAR DA TELA. Rastro de auditoria que some em silêncio é
   * exatamente o que custou uma tarde pra reconstruir o sumiço do Gersom. Quem poda tem
   * que oferecer de volta o que podou.
   * ⚠️ A ordem sai de `item.date`, NUNCA de índice: índice anda com a poda (foi o defeito
   * corrigido na 2.0.99b). Ver [[feedback_chave_de_espelho_nunca_e_posicao]].
   */
  async carregarHistoricoCompleto(id) {
    if (!this.db || !id) return null;
    try {
      var snap = await this._tSub(id, 'history').get();
      var arr = [];
      snap.forEach(function (d) { var v = d.data(); if (v && v.item) arr.push(v.item); });
      try { if (window._noteFsReads) window._noteFsReads(snap.size, 'historico-completo'); } catch (e) {}
      arr.sort(function (a, b) { return String(a && a.date || '').localeCompare(String(b && b.date || '')); });
      return arr;
    } catch (e) {
      // falhar aqui NÃO pode derrubar a tela: ela já mostra a cauda do documento
      if (window._warn) window._warn('[historico] não consegui buscar o log completo de ' + id, e);
      return null;
    }
  },

  /* Porta isolada para a 3.2.6. Nenhum consumidor a usa antes da integração 3.2.7.
   * A prova de cobertura e a lista filtrada usam o MESMO snapshot read-only. */
  async loadTournamentPhaseGames(id, phaseIndex, options) {
    var self = this;
    var fallbackPromise = null;
    async function fallback() {
      if (options && options.skipFullFallback === true) {
        return { mode: 'fullFallback', readOnly: true, tournament: null };
      }
      if (!fallbackPromise) fallbackPromise = Promise.resolve().then(function () {
        return self.loadTournamentById(id);
      }).then(function (tournament) {
        return { mode: 'fullFallback', readOnly: true, tournament: tournament };
      });
      return fallbackPromise;
    }
    var core = window._phaseGamesRead;
    if (!this.db || !id || !core ||
        (phaseIndex !== 'current' && (!Number.isSafeInteger(phaseIndex) ||
          phaseIndex < 0 || phaseIndex >= 30)) ||
        !/^[^/]+$/.test(String(id)) || this._ehSandbox(id)) return fallback();
    var fb = window.firebase;
    var project = '';
    try { project = fb.app().options.projectId; } catch (e) {}
    if (!project || !/^[a-zA-Z0-9-]+$/.test(project) || typeof fetch !== 'function') return fallback();
    var headers = { 'Content-Type': 'application/json' };
    try {
      var user = fb.auth && fb.auth().currentUser;
      if (user) headers.Authorization = 'Bearer ' + (await user.getIdToken());
      if (fb.appCheck && typeof fb.appCheck === 'function') {
        var appToken = await fb.appCheck().getToken(false);
        if (appToken && appToken.token) headers['X-Firebase-AppCheck'] = appToken.token;
      }
    } catch (e) { return fallback(); }
    var base = 'https://firestore.googleapis.com/v1/projects/' + project + '/databases/(default)/documents';
    var parent = base + '/tournaments/' + encodeURIComponent(String(id));
    var tx = null;
    var now = (typeof this._phaseGamesNow === 'function') ? this._phaseGamesNow.bind(this) : Date.now;
    var deadline = now() + 15000;
    async function request(url, body, timeout, cleanup) {
      var remaining = cleanup ? Infinity : deadline - now();
      if (remaining <= 0) throw new Error('phase REST deadline');
      var ctrl = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, Math.min(timeout || 10000, remaining));
      try {
        var response = await fetch(url, { method: 'POST', headers: headers,
          body: JSON.stringify(body), signal: ctrl.signal });
        if (!response.ok) throw new Error('phase REST ' + response.status);
        return await response.json();
      } finally { clearTimeout(timer); }
    }
    function filter(op, n) {
      return { fieldFilter: { field: { fieldPath: '_phaseIndex' }, op: op,
        value: { integerValue: String(n) } } };
    }
    function aggregation(where) {
      var q = { from: [{ collectionId: 'matches' }] };
      if (where) q.where = where;
      return { transaction: tx, structuredAggregationQuery: {
        structuredQuery: q, aggregations: [{ alias: 'n', count: {} }]
      } };
    }
    function numberOf(rows) {
      var value = rows && rows[0] && rows[0].result && rows[0].result.aggregateFields &&
        rows[0].result.aggregateFields.n;
      return value && value.integerValue !== undefined ? core.count(value.integerValue) : null;
    }
    function field(value) {
      if (!value || typeof value !== 'object') throw new Error('phase REST field');
      if ('nullValue' in value) return null;
      if ('stringValue' in value) return value.stringValue;
      if ('integerValue' in value) {
        var integer = Number(value.integerValue);
        if (!Number.isSafeInteger(integer)) throw new Error('phase REST integer');
        return integer;
      }
      if ('doubleValue' in value) return Number(value.doubleValue);
      if ('booleanValue' in value) return value.booleanValue;
      if ('timestampValue' in value) return new Date(value.timestampValue);
      if ('referenceValue' in value) return value.referenceValue;
      if ('bytesValue' in value) return value.bytesValue;
      if ('geoPointValue' in value) return value.geoPointValue;
      if ('arrayValue' in value) return (value.arrayValue.values || []).map(field);
      if ('mapValue' in value) {
        var out = {};
        Object.keys(value.mapValue.fields || {}).forEach(function (key) {
          if (key === '__proto__' || key === 'constructor') throw new Error('phase REST unsafe key');
          out[key] = field(value.mapValue.fields[key]);
        });
        return out;
      }
      throw new Error('phase REST unknown value');
    }
    try {
      var started = await request(base + ':beginTransaction', { options: { readOnly: {} } });
      tx = started && started.transaction;
      if (!tx) throw new Error('phase REST without transaction');
      var rootName = 'projects/' + project + '/databases/(default)/documents/tournaments/' + String(id);
      var rootRows = await request(base + ':batchGet', { documents: [rootName], transaction: tx });
      if (!Array.isArray(rootRows) || rootRows.length !== 1 || !rootRows[0].found ||
          rootRows[0].found.name !== rootName) return await fallback();
      var root = field({ mapValue: { fields: rootRows[0].found.fields || {} } });
      var resolvedPhaseIndex = phaseIndex === 'current' ? root.currentPhaseIndex : phaseIndex;
      if (!Array.isArray(root.phases) || !Number.isSafeInteger(resolvedPhaseIndex) ||
          resolvedPhaseIndex < 0 || resolvedPhaseIndex >= 30 ||
          resolvedPhaseIndex >= root.phases.length) return await fallback();
      var total = numberOf(await request(parent + ':runAggregationQuery', aggregation(null)));
      /* IN cobre somente fases inteiras 0..29. Um valor fora desse conjunto
       * derruba a leitura seletiva do torneio inteiro para o fallback. */
      var indexed = numberOf(await request(parent + ':runAggregationQuery',
        aggregation({ fieldFilter: { field: { fieldPath: '_phaseIndex' }, op: 'IN',
          value: { arrayValue: { values: Array.from({ length: 30 }, function (_, n) {
            return { integerValue: String(n) };
          }) } } } })));
      var phaseCount = numberOf(await request(parent + ':runAggregationQuery',
        aggregation(filter('EQUAL', resolvedPhaseIndex))));
      if (total === null || indexed === null || phaseCount === null ||
          phaseCount === 0 || total !== indexed) return await fallback();
      var rows = await request(parent + ':runQuery', { transaction: tx, structuredQuery: {
        from: [{ collectionId: 'matches' }], where: filter('EQUAL', resolvedPhaseIndex)
      } });
      if (!Array.isArray(rows) || rows.some(function (row) { return !row.document &&
        !(row && row.readTime && !row.error); })) return await fallback();
      var envelopes = rows.filter(function (row) { return !!row.document; }).map(function (row) {
        return field({ mapValue: { fields: row.document.fields || {} } });
      });
      if (!await core.valid({ root: root, phaseIndex: resolvedPhaseIndex, total: total, indexed: indexed,
        phaseCount: phaseCount, envelopes: envelopes }, window._tSplit)) return await fallback();
      return Object.freeze({ mode: 'partial', readOnly: true, phaseIndex: resolvedPhaseIndex,
        root: { name: root.name, currentPhaseIndex: root.currentPhaseIndex, phases: root.phases },
        games: envelopes });
    } catch (e) {
      return fallback();
    } finally {
      if (tx) {
        /* Cleanup não pode atrasar a abertura nem transformar sucesso em erro. */
        request(base + ':rollback', { transaction: tx }, 1500, true).catch(function () {});
      }
    }
  },

  async loadTournamentById(id) {
    if (!this.db || !id) return null;
    try {
      /* ⚠️ A PRIMEIRA LEITURA PODE FALHAR EM VEZ DE "NÃO EXISTIR", e ignorar isso foi o que
       * me fez publicar o fallback abaixo sem ele nunca rodar (medido no Emulator): a regra
       * de `tournaments/{id}` desreferencia `resource.data`, e num documento INEXISTENTE
       * `resource` é nulo — a avaliação erra e o SDK devolve `permission-denied`, não um
       * snapshot vazio. Por isso o erro é guardado, não relançado: quem decide se é "não
       * encontrado" é o fim desta função, depois de perguntar também a `sandboxes`. */
      var doc = null, _erro1 = null;
      /* Não promover a cópia persistida do aparelho a dado confirmado. `get()` sem
       * source pode resolver no cache, inclusive antes de o SDK alcançar as mudanças
       * de W.O. feitas por outro aparelho. */
      try { doc = await this._tRef(id).get({ source: 'server' }); } catch (_e1) { _erro1 = _e1; }
      /* ⭐ ABERTURA FRIA DE SANDBOX — O LINK DIRETO NÃO TEM CONTEXTO (2.1.88).
       * `_ehSandbox` decide por FATO: o ouvinte registrou o id, ou o objeto em memória diz
       * `isSandbox`. Num navegador que ACABOU DE ABRIR em `#tournaments/{sbId}` não existe
       * fato nenhum — sem lista, sem cache, sem `_sbIdsConhecidos` —, então a rota cai em
       * `tournaments`, o documento não está lá e a tela dizia "não encontrado".
       * ⇒ Aqui o fato é CRIADO: não achou em `tournaments`, pergunta a `sandboxes`; achando,
       * REGISTRA o id, e a partir daí as partes (`_montaDeSubcolecoes`) e toda leitura e
       * escrita seguintes já roteiam sozinhas. A limpeza do índice legado também.
       * ⛔ E isto não abre nada pra ninguém: as Rules de `sandboxes` entregam só ao
       * `sandboxOwnerUid`. Pra qualquer outra pessoa a leitura é NEGADA e o desfecho é o
       * mesmo "não encontrado" — o `catch` existe pra isso, não pra esconder erro. */
      if ((!doc || !doc.exists) && !this._ehSandbox(id)) {
        try {
          var _sbDoc = await this.db.collection('sandboxes').doc(String(id)).get();
          if (_sbDoc && _sbDoc.exists) {
            window._sbIdsConhecidos = window._sbIdsConhecidos || {};
            window._sbIdsConhecidos[String(id)] = true;
            doc = _sbDoc;
          }
        } catch (_eSbFrio) { /* negado = não é seu sandbox; segue como não encontrado */ }
      }
      // O prefixo sb_ já encaminha a primeira leitura à coleção privada. Registre
      // também esse fato após a leitura confirmada, inclusive na abertura fria.
      if (doc && doc.exists && this._ehSandbox(id)) {
        window._sbIdsConhecidos = window._sbIdsConhecidos || {};
        window._sbIdsConhecidos[String(id)] = true;
      }
      if (!doc || !doc.exists) {
        // não achou em lugar nenhum: se a primeira leitura tinha erro DE VERDADE, ele
        // aparece agora — engoli-lo faria "sem permissão" e "não existe" virarem a mesma coisa.
        if (_erro1) throw _erro1;
        return null;
      }
      var _t = doc.data();
      /* ⛔ A abertura fria não pode decidir pelo marcador legado: todo torneio usa as
       * subcoleções canônicas e uma fotografia antiga pode chegar sem `_semPesados`.
       * `partesDe` preserva a compatibilidade do campo para o nativo, mas garante que a
       * web nunca devolva o documento magro como se fosse um torneio vazio. */
      var _splitAbrir = (typeof window !== 'undefined') ? window._tSplit : null;
      var _fora = (_splitAbrir && typeof _splitAbrir.partesDe === 'function') ? _splitAbrir.partesDe(_t) : null;
      if (_fora && _fora.length) _t = await this._montaDeSubcolecoes(id, _t, _fora);
      // The split reader may have rebuilt the real registrations from a
      // subcollection while leaving placeholderReservations on the root config.
      // Project the complete canonical roster before any view/count consumes it.
      _t = this._mergePlaceholderReservationsIntoRoster(_t);
      // Rei/Rainha: o doc traz grupos só com matchIds — reidrata group.matches como refs.
      try { if (typeof window !== 'undefined' && typeof window._hydrateMonarchGroups === 'function') window._hydrateMonarchGroups(_t); } catch (_hmErr) {}
      return (typeof window._projectTournamentPhasesForRead === 'function') ? window._projectTournamentPhasesForRead(_t) : _t;
    } catch (e) {
      window._error('Erro ao carregar torneio:', e);
      return null;
    }
  },

  // ---- User Profiles ----

  // Criação inicial é exclusivamente no servidor: ele grava o perfil do UID
  // autenticado na mesma transação. O navegador nunca cria users/{uid} direto;
  // displayName é apresentação exclusiva por decisão de produto, mas nunca
  // substitui o UID como identidade.
  async initializeUserProfile(profileData) {
    return this._callFn('initializeUserProfile', { profile: profileData || {} });
  },

  // Estado privado, servido por Callable. Nunca ler `accountIdentity` direto:
  // a coleção existe para a barreira de ciclo de vida, não como perfil público.
  async getOwnIdentityStatus() {
    return this._callFn('getOwnIdentityStatus', {});
  },

  // Preferências de interface também são gravadas pelo servidor. O uid vem do
  // token da chamada; o navegador não escolhe o documento de destino.
  async saveInterfacePreferences(preferences) {
    return this._callFn('updateOwnInterfacePreferences', { preferences: preferences || {} });
  },

  async savePreferredLocations(locations) {
    return this._callFn('updateOwnPreferredLocations', { locations: Array.isArray(locations) ? locations : [] });
  },

  async saveNotificationPreferences(preferences) {
    return this._callFn('updateOwnNotificationPreferences', { preferences: preferences || {} });
  },

  async savePresencePreferences(preferences) {
    return this._callFn('updateOwnPresencePreferences', { preferences: preferences || {} });
  },

  async acceptCurrentTerms(grandfathered) {
    return this._callFn('acceptOwnTerms', { mode: grandfathered === true ? 'grandfather' : 'explicit' });
  },

  async recordPhoneVerificationAttempt(attempt) {
    return this._callFn('recordPhoneVerificationAttempt', attempt || {});
  },

  // O import volumoso do Letzplay pertence ao usuário autenticado e é salvo pelo
  // servidor no subdocumento próprio. O navegador não escolhe mais o caminho nem
  // atualiza o handle do perfil diretamente.
  async saveOwnLetzplayImport(imp) {
    return this._callFn('saveOwnLetzplayImport', { import: imp || {} });
  },

  async reconcileOwnTrophies() {
    return this._callFn('reconcileOwnTrophies', {});
  },

  async openCasualSeries(roomId) {
    return this._callFn('casualSeriesOperation', { action: 'open', roomId: roomId });
  },

  async confirmCasualSeriesRound(roomId, intent) {
    return this._callFn('casualSeriesOperation', { action: 'confirm', roomId: roomId, intent: intent });
  },

  async casualLinkOperation(intent) {
    return this._callFn('casualLinkOperation', intent);
  },

  async materializeOwnCasualMatchHistory(casualMatchId) {
    return this._callFn('materializeOwnCasualMatchHistory', { casualMatchId: String(casualMatchId || '') });
  },

  async removeOwnCasualMatchHistory(casualMatchId) {
    return this._callFn('removeOwnCasualMatchHistory', { casualMatchId: String(casualMatchId || '') });
  },

  async saveTournamentPreference(field, tournamentId, add) {
    return this._callFn('updateOwnTournamentPreference', { field: field, tournamentId: String(tournamentId || ''), add: add === true });
  },

  async saveFriendRequestPreference(accept) {
    return this._callFn('updateOwnFriendRequestPreference', { accept: accept === true });
  },

  async saveContactPrivacy(privacy) {
    return this._callFn('updateOwnContactPrivacy', { privacy: privacy || {} });
  },

  async saveLiveAlerts(who) {
    return this._callFn('updateOwnLiveAlerts', { who: who });
  },

  async setActiveCasualRoom(roomCode) {
    return this._callFn('setOwnActiveCasualRoom', { roomCode: roomCode == null ? null : roomCode });
  },

  async saveLiveScorePreferences(preferences) {
    return this._callFn('updateOwnLiveScorePreferences', { preferences: preferences || {} });
  },

  async saveCasualLast(preference) {
    return this._callFn('updateOwnCasualLast', { preference: preference || {} });
  },

  async saveCasualScoringPreferences(preferences) {
    return this._callFn('updateOwnCasualScoringPreferences', { preferences: preferences || {} });
  },

  async saveUserProfile(uid, profileData, eraseFields) {
    var current = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    if (!uid || !current || String(uid) !== String(current.uid)) throw new Error('saveUserProfile exige o próprio uid autenticado');
    var toSave = Object.assign({}, profileData || {});
    ['updatedAt', 'email_lower', 'emailVerified'].forEach(function (field) { delete toSave[field]; });
    if (toSave.displayName && typeof window._normalizeDisplayName === 'function') {
      toSave.displayName = window._normalizeDisplayName(toSave.displayName);
      // Mantém a derivação imediatamente após o saneamento como contrato de
      // busca; a Function recalcula e não aceita este campo do navegador.
      toSave.displayName_lower = toSave.displayName.toLowerCase();
    }
    delete toSave.displayName_lower;
    return await this._callFn('updateOwnProfile', { profile: toSave, eraseFields: eraseFields || [] });
  },

  async completeOwnEligibilityProfile(eligibility) {
    return this._callFn('completeOwnEligibilityProfile', { eligibility: eligibility || {} });
  },

  async savePushToken(uid, token, platform) {
    var current = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    if (!uid || !current || String(uid) !== String(current.uid)) throw new Error('savePushToken exige o próprio uid autenticado');
    return await this._callFn('updateOwnPushToken', { token: token, platform: platform });
  },

  async unlinkOwnLinkedPhone(uid, phone) {
    var current = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    if (!uid || !current || String(uid) !== String(current.uid)) throw new Error('unlinkOwnLinkedPhone exige o próprio uid autenticado');
    return await this._callFn('unlinkOwnLinkedPhone', { phone: phone });
  },

  async saveGooglePhotoMarker(uid, hasGooglePhotoReal) {
    var current = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    if (!uid || !current || String(uid) !== String(current.uid)) throw new Error('saveGooglePhotoMarker exige o próprio uid autenticado');
    return await this._callFn('updateOwnGooglePhotoMarker', { hasGooglePhotoReal: hasGooglePhotoReal });
  },

  async setOwnBlockedUser(targetUid, block) {
    var current = window.firebase && window.firebase.auth && window.firebase.auth().currentUser;
    if (!current || !current.uid) throw new Error('setOwnBlockedUser exige sessão autenticada');
    return await this._callFn('updateOwnBlockedUser', { targetUid: targetUid, block: block });
  },

  /* L13.P2 — O ÚNICO SINAL DE PARQUE QUE O PRODUTO TEM.
   *
   * MEDIDO em 11/set/2026: 277 perfis, 91 campos, NENHUM de versão do app — a política de corte
   * nativo exige medida de adoção e o dado não existia. O único sinal de plataforma era
   * `fcmTokenPlatform`, em 30 perfis e só de quem registrou push.
   * ⭐ E `lastSeenAt` já era um CAMPO-FANTASMA: lido em `js/views/todas-pessoas.js:76` e em
   * `js/views/explore.js` (3 pontos), escrito em lugar NENHUM, presente em 0 dos 277 documentos.
   * Os leitores caíam em `updatedAt`, então "visto por último" queria dizer, calado, "última vez
   * que mexeu no perfil". Aqui ele ganha writer.
   *
   * ⛔ FORA DO CAMINHO QUENTE: uma escrita por dia e por versão (freio no localStorage + na
   * memória), fire-and-forget — a tela nunca espera por ela. `.catch()` explícito porque
   * try/catch NÃO pega promessa; se falhar, o freio é liberado e a próxima sessão tenta.
   * ⛔ LÁPIDE NÃO É CONTA VIVA: conta com `mergedInto` não é carimbada — marcá-la ressuscitaria
   * a aparência de conta viva nas telas que leem `lastSeenAt`. O call-site (auth.js, depois do
   * gate de e-mail) já está DEPOIS dos três `return` de lápide/redirect/verificação; esta guarda
   * é o cinto além do suspensório.
   * Formato ISO, igual a `updatedAt` na base — os leitores fazem `new Date(raw).getTime()`.
   */
  marcarSessao(uid, perfil) {
    if (!uid || !this.ensureDb()) return false;
    if (perfil && perfil.mergedInto) return false;
    var versao = (typeof window !== 'undefined' && window.SCOREPLACE_VERSION) || '';
    var plataforma = (typeof window !== 'undefined' && window.SCOREPLACE_PLATFORM) || 'web';
    var agora = new Date();
    var carimbo = String(uid) + '|' + versao + '|' + plataforma + '|' + agora.toISOString().slice(0, 10);
    if (this._sessaoMarcada === carimbo) return false;
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('sp_sessao_marcada') === carimbo) {
        this._sessaoMarcada = carimbo;
        return false;
      }
    } catch (e) {}
    this._sessaoMarcada = carimbo;
    var self = this;
    this._callFn('markOwnSession', { version: versao, platform: plataforma }).then(function () {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem('sp_sessao_marcada', carimbo); } catch (e) {}
    }).catch(function (e) {
      self._sessaoMarcada = null;   // falhou: a próxima sessão tenta de novo
      if (window._warn) window._warn('[sessao] carimbo de versão/plataforma falhou', e);
    });
    return true;
  },

  /* ⭐ FICHA DE TERCEIRO VEM DO ESPELHO PÚBLICO — nome, foto, gênero, nível, categoria.
   * Sem e-mail, sem telefone, sem e-mails vinculados. Use esta quando a tela mostra ALGUÉM;
   * `loadUserProfile` só para o PRÓPRIO perfil ou quando um campo privado é mesmo necessário.
   *
   * ⛔ NÃO cai para `users` quando o espelho não tem o documento. A queda anularia a leva
   * inteira: bastaria o espelho faltar para o app voltar a baixar a ficha cheia — e falha
   * silenciosa que "conserta sozinha" é como a exposição volta sem ninguém ver. Espelho
   * ausente devolve `null`, e quem chama já trata isso (todos tratam: a lista de amigos, o
   * gênero do participante e o cartão do jogo já lidam com perfil vazio). */
  async carregarPerfilPublico(uid) {
    if (!this.db || !uid) return null;
    try {
      var doc = await this.db.collection(window._COLECAO_PERFIL_PUBLICO).doc(uid).get({ source: 'server' });
      return doc.exists ? doc.data() : null;
    } catch (e) {
      window._warn('[perfil público] não carregou ' + uid + ':', e && e.message);
      return null;
    }
  },

  /* ⚠️ ESTA LÊ O DOCUMENTO INTEIRO, com e-mail e telefone. Serve ao PRÓPRIO perfil e aos
   * poucos caminhos que precisam de campo privado (o envio de notificação resolve o e-mail
   * do destinatário aqui — e é justamente o que a migração da fila de e-mail vai tirar).
   * Para MOSTRAR alguém na tela, use `carregarPerfilPublico`. */
  async loadUserProfile(uid) {
    if (!this.db || !uid) return null;
    // Documento privado é exclusivamente da conta autenticada. Para pessoas
    // na tela, use carregarPerfilPublico; não transforme uma falha de espelho
    // numa leitura ampla da ficha.
    try {
      var me = (typeof firebase !== 'undefined' && firebase.auth) ? firebase.auth().currentUser : null;
      if (!me || String(me.uid) !== String(uid)) return null;
    } catch (e) { return null; }
    try {
      var doc = await this.db.collection('users').doc(uid).get({ source: 'server' });
      return doc.exists ? doc.data() : null;
    } catch (e) {
      window._error('Erro ao carregar perfil:', e);
      return null;
    }
  },

  /* ⭐ O IMPORT DO LETZPLAY MORA FORA DO PERFIL — e é buscado só por quem pede.
   * MEDIDO em 13/set/2026: 18 dos 279 perfis têm import, 2.292 jogos somados, e o MAIOR
   * ocupa **499 KB dentro do documento de perfil**. O Firestore entrega o documento inteiro
   * ou nada, então qualquer leitura da ficha dessas 18 pessoas pagava meio megabyte —
   * inclusive o próprio dono, a cada login.
   * ⚠️ Enquanto a migração não passa, cai para o campo antigo. Não é o "fallback que recria
   * a divergência": não há duas fontes disputando, há uma fonte mudando de lugar — o
   * documento novo VENCE sempre. [[project_email_no_doc_publico]] */
  async carregarLetzplayImport(uid, perfilJaLido) {
    if (!this.db || !uid) return null;
    var _sub = null;
    try {
      var d = await this.db.collection('users').doc(String(uid))
        .collection('letzplay').doc('import').get();
      if (d && d.exists) _sub = d.data() || null;
    } catch (e) { window._warn('[letzplay] subdoc não leu ' + uid + ':', e && e.message); }
    if (_sub && Array.isArray(_sub.games)) return _sub;
    if (perfilJaLido && perfilJaLido.letzplayImport) return perfilJaLido.letzplayImport;
    /* ⚠️ Sem perfil em mãos NÃO buscamos a ficha inteira só para cair no campo antigo: isso
     * desfaria o ganho. Quem tem o perfil passa; quem não tem, recebe null e segue. */
    return null;
  },


  /* ⭐ A PORTA ESTREITA DO CONTATO — só o organizador, só o elenco dele, só o que a tela usa.
   *
   * ⛔ POR QUE ELA EXISTE. A tela de inscritos mostra, PARA O ORGANIZADOR, se cada jogador
   * já tem celular registrado ("📱 contato" pendente vs 💬 abrir o WhatsApp) e se já tem @
   * do letzplay. Esses campos são privados e NÃO estão no espelho público — de propósito.
   * Antes eles vinham de carona na hidratação geral, que baixava o documento inteiro de
   * todo mundo para todo mundo. Tirar a ficha da hidratação sem esta porta apagaria o
   * recurso do organizador; abrir a ficha para todos para manter o recurso é o que a
   * auditoria mandou parar de fazer. A porta separa as duas coisas.
   *
   * ⛔ E ELA CONSERTA UM SILÊNCIO MEDIDO. `phoneSource`, `phoneCountry`, `omitPhone` e
   * `letzplayHandle` NUNCA estiveram no cache — a hidratação guardava oito campos e nenhum
   * deles era esses quatro —, então a tela lia `undefined` e decidia errado, sem erro
   * nenhum: o balãozinho do WhatsApp aparecia inclusive para quem marcou "não mostrar meu
   * telefone" (o comentário ali jura que respeita `omitPhone`), o número registrado pela
   * organização era pintado de verde como se a pessoa tivesse confirmado por SMS, e o botão
   * "🎾 letzplay" era oferecido para quem já tinha o @ preenchido.
   *
   * ⭐ A FRONTEIRA É A CALLABLE `getTournamentRosterContacts`: o navegador não lê mais
   * `users` nem decide a autorização. O servidor relê o torneio hidratado, confirma o UID
   * da organização e entrega uma projeção com seis campos — nunca e-mail ou perfil inteiro.
   * [[project_email_no_doc_publico]] */
  async carregarContatosDoElenco(tournamentId, uids) {
    if (!tournamentId || !Array.isArray(uids) || !uids.length) return 0;
    var alvos = [];
    uids.forEach(function (u) {
      if (u && typeof u === 'string' && u.indexOf(' ') === -1 && alvos.indexOf(u) === -1) alvos.push(u);
    });
    if (!alvos.length) return 0;
    /* ⛔ A ORDEM IMPORTA E QUASE ME CUSTOU OS NOMES DA TELA. `_preloadUserProfiles` PULA
     * uid que já esteja no cache. Se esta porta chegasse primeiro e criasse a entrada,
     * a carga de nomes acharia que já tinha carregado e nunca buscaria o nome — a lista
     * do organizador ficaria com "…" para sempre. Então: a carga de nomes PRIMEIRO, e
     * aqui só se VESTE o que já existe, nunca se inventa entrada.
     * [[feedback_chave_de_espelho_nunca_e_posicao]] */
    if (typeof window._preloadUserProfiles === 'function') {
      try { await window._preloadUserProfiles(alvos); } catch (e) {}
    }
    var cache = (window._userProfileCache = window._userProfileCache || {});
    var vestir = function (uid, d) {
      var alvo = cache[uid];
      if (!alvo) return;   // a carga de nomes falhou para este uid: a próxima passada refaz
      alvo.phone = d.phone || '';
      alvo.phoneCountry = d.phoneCountry || '';
      alvo.phoneSource = d.phoneSource || '';
      alvo.omitPhone = d.omitPhone === true;
      alvo.letzplayHandle = d.letzplayHandle || '';
      alvo.letzplaySource = d.letzplaySource || '';
    };
    var n = 0;
    try {
      var resposta = await this._callFn('getTournamentRosterContacts', {
        tournamentId: String(tournamentId), uids: alvos
      });
      var contatos = (resposta && resposta.contacts && typeof resposta.contacts === 'object') ? resposta.contacts : {};
      Object.keys(contatos).forEach(function (uid) {
        if (!cache[uid]) return;
        vestir(uid, contatos[uid] || {}); n++;
      });
    } catch (e) {
      window._warn('[contatos do elenco] falhou:', e && e.message);
    }
    return n;
  },

  /* Contato de UMA pessoa no contexto de um torneio. A função no servidor aceita
   * participante↔participante, participante→organização e organização→elenco;
   * ela não transforma `loadUserProfile` numa ficha privada disponível a todos. */
  async carregarContatoDoTorneio(tournamentId, uid) {
    if (!tournamentId || !uid) return null;
    try {
      var resposta = await this._callFn('getTournamentParticipantContact', {
        tournamentId: String(tournamentId), uid: String(uid)
      });
      if (!resposta || !resposta.contact || typeof resposta.contact !== 'object') return null;
      return Object.assign({ uid: String(resposta.uid || uid) }, resposta.contact);
    } catch (e) {
      window._warn('[contato do torneio] falhou:', e && e.message);
      return null;
    }
  },

  /* Perfis mínimos para a Análise de inscritos. A callable confirma no servidor
   * que o solicitante organiza o torneio e que cada linha pertence ao elenco;
   * não há leitura de `users` pelo navegador e nenhum e-mail retorna. */
  async carregarPerfisDaAnalise(tournamentId, rows) {
    var tournament = tournamentId && typeof tournamentId === 'object' ? tournamentId : null;
    // Objeto sem ID não pode virar a string técnica "[object Object]". A
    // Análise falha fechada e explicita que a fotografia ainda não está pronta.
    var id = tournament ? String(tournament.id || '') : String(tournamentId || '');
    if (!id && tournament) throw Object.assign(new Error('torneio sem identidade confirmada'), { code: 'functions/failed-precondition' });
    if (!id || !Array.isArray(rows) || !rows.length) return [];
    var clean = rows.slice(0, 500).map(function (row, index) {
      row = row || {};
      return {
        key: String(row.key != null ? row.key : index),
        uid: String(row.uid || '').trim()
      };
    });
    try {
      var resposta = await this._callFn('getTournamentEnrollmentProfiles', {
        // A Análise passa o objeto já carregado, portanto o tipo não depende de
        // o listener global reconhecer o ID antes desta chamada (URL direta).
        tournamentId: id, sandbox: this._ehSandbox(tournament || id), rows: clean
      });
      return resposta && Array.isArray(resposta.rows) ? resposta.rows : [];
    } catch (e) {
      window._warn('[análise de inscritos] perfis restritos falharam:', e && e.message);
      // Falhar fechado: [] fazia a Análise pintar UID como nome e aparentar
      // um elenco diferente do canônico, especialmente no sandbox dividido.
      throw e;
    }
  },

  /* Pares de CONTA DUPLICADA no elenco, para o ORGANIZADOR.
   *
   * ⛔ ESTA PONTE PROPAGA O ERRO, ao contrário da de cima. `carregarPerfisDaAnalise`
   * devolve `[]` em qualquer falha — e aqui isso seria o pior desfecho possível: falha de
   * leitura ficaria IDÊNTICA a "nenhuma duplicata encontrada", numa tela cujo assunto é
   * exatamente "existe duplicata aqui?". Quem chama tem de conseguir pintar a faixa de
   * erro em vez de dizer que está tudo limpo.
   *
   * ⚠️ `failed-precondition` significa que a análise MUDOU no meio da paginação (alguém
   * se inscreveu, um perfil mudou, uma dispensa entrou). Não é erro: é REINICIAR. */
  async carregarDuplicatasDoElenco(tournamentId, opcoes) {
    if (!tournamentId) throw new Error('tournamentId é obrigatório');
    var o = opcoes || {};
    var payload = { tournamentId: String(tournamentId) };
    if (o.cursor) payload.cursor = String(o.cursor);
    if (o.pageSize) payload.pageSize = o.pageSize;
    var r = await this._callFn('getTournamentDuplicateAccounts', payload);
    return {
      pairs: (r && Array.isArray(r.pairs)) ? r.pairs : [],
      nextCursor: (r && r.nextCursor) || null,
      unmeasuredCount: (r && r.unmeasuredCount) || 0
    };
  },

  /* Candidatas a fusão da PRÓPRIA conta autenticada. A prova do e-mail vem do
   * token do Firebase; por isso o navegador não recebe autorização para buscar
   * `users` por e-mail nem recebe campos fora dos usados no bootstrap. */
  async carregarCandidatasDeFusaoDaConta() {
    try {
      var resposta = await this._callFn('getOwnEmailMergeCandidates', {});
      return resposta && Array.isArray(resposta.matches) ? resposta.matches : [];
    } catch (e) {
      window._warn('[fusão de conta] candidatas restritas falharam:', e && e.message);
      return [];
    }
  },

  // Recentes apenas entre as pessoas que o servidor autorizou descobrir.
  async listRecentUsers(days, limit) {
    try {
      var scoped = await this.listInvitableUsers();
      return scoped.sort(function (a, b) {
        return new Date(b.lastSeenAt || b.updatedAt || b.createdAt || 0) -
          new Date(a.lastSeenAt || a.updatedAt || a.createdAt || 0);
      }).slice(0, Math.max(1, Math.min(50, parseInt(limit, 10) || 30)));
    } catch (e) { window._warn('listRecentUsers err', e && e.message); return []; }
  },

  // ---- Explore: list users who accept friend requests ----

  // ⛔ NOME DE EXIBIÇÃO NÃO IDENTIFICA PESSOA. Nome digitado nunca resolve
  // conta ou concede consentimento para vínculo.
  async resolveNameToAccounts(name) {
    return { status: 'none' }; // nome não autoriza descobrir nem vincular uma conta
  },

  // Busca local na lista já autorizada; e-mail não é chave de descoberta.
  async searchUsers(queryText, opts) {
    try {
      var scoped = await this.listInvitableUsers();
      var foldName = function (value) { return String(value || '').toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, ''); };
      var qScoped = foldName(String(queryText || '').trim());
      if (!qScoped) return [];
      return scoped.filter(function (u) {
        return foldName(u.displayName).indexOf(qScoped) !== -1;
      }).slice(0, Math.max(1, Math.min(50, (opts && opts.limit) || 20)));
    } catch (e) { window._warn('searchUsers err', e && e.message); return []; }
  },

  // O servidor decide a relação; o cliente só mantém cache curto dessa resposta.
  async listInvitableUsers() {
    if (!this.db) return [];
    var scopedCache = window._invitableUsersCache;
    var viewerUid = String((window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid) || '');
    if (!viewerUid) return [];
    if (scopedCache && scopedCache.uid === viewerUid && Date.now() - scopedCache.at < 300000) return scopedCache.data.slice();
    try {
      var answer = await this._callFn('listDiscoverableUsers', {});
      if (String((window.AppStore && window.AppStore.currentUser && window.AppStore.currentUser.uid) || '') !== viewerUid) return [];
      var scopedUsers = answer && Array.isArray(answer.users) ? answer.users : [];
      window._invitableUsersCache = { uid: viewerUid, at: Date.now(), data: scopedUsers };
      return scopedUsers.slice();
    } catch (e) { window._warn('listInvitableUsers err', e && e.message); return []; }
  },

  // ---- Friend Requests ----

  /* ⛔ AS CINCO OPERAÇÕES DE AMIZADE SAÍRAM DAQUI (v2.1.48, 29/ago/2026).
   * Elas escreviam nos perfis dos DOIS lados por `arrayUnion`/`arrayRemove`, e a regra
   * que permitia isso (`isFriendArrayDiff`) não perguntava QUEM estava escrevendo — era
   * uma escalada de privilégio: qualquer conta se punha no `friends` de qualquer pessoa
   * e passava a ler estatísticas marcadas como "só amigos".
   * Agora a autoridade é a CF (functions/index.js → _amizadeAplicar), que decide pela
   * máquina de estados em functions/amizade-authority-core.js e grava relação +
   * projeção + cache numa transação só. O convite CRUZADO (os dois se convidam ⇒ vira
   * amizade) e a notificação também são do servidor agora — o cliente não sabe mais o
   * suficiente pra decidir isso, e é bom que não saiba.
   * A assinatura dos cinco métodos foi PRESERVADA: `fromUid`/`myUid` são ignorados (o
   * ator vem do token), e os ~12 chamadores em explore.js/tournaments-analytics.js
   * seguem chamando igual. */
  async sendFriendRequest(fromUid, toUid, fromData) {
    if (!toUid) return;
    var r = await this._callFn('sendFriendRequest', { toUid: String(toUid) });
    return (r && r.evento === 'auto-aceito') ? 'auto-accepted' : undefined;
  },

  async acceptFriendRequest(myUid, friendUid) {
    if (!friendUid) return;
    return this._callFn('acceptFriendRequest', { friendUid: String(friendUid) }).then(function () {
      setTimeout(function () {
        if (typeof window._trophyOnFriendAdded === 'function') window._trophyOnFriendAdded();
      }, 500);
    });
  },

  /* ⭐ A lista de amizades antigas a reconfirmar (v2.1.48). Vem do servidor porque só ele
   * pode enumerar `friendships` sem abrir a porta pra enumerar relação de terceiro — o
   * `uidA`/`uidB` da consulta é o do token, nunca do corpo. */
  async listLegacyFriendships() {
    var r = await this._callFn('listLegacyFriendships', {});
    return (r && Array.isArray(r.relacoes)) ? r.relacoes : [];
  },

  async removeFriend(myUid, friendUid) {
    if (!friendUid) return;
    return this._callFn('removeFriend', { friendUid: String(friendUid) });
  },

  async cancelFriendRequest(fromUid, toUid) {
    if (!toUid) return;
    return this._callFn('cancelFriendRequest', { toUid: String(toUid) });
  },

  async rejectFriendRequest(myUid, friendUid) {
    if (!friendUid) return;
    return this._callFn('rejectFriendRequest', { friendUid: String(friendUid) });
  },

  // ---- Notifications ----

  async addNotification(uid, notifData) {
    if (!uid) return;
    try {
      // A caixa de terceiro é servidor-only. A Function determina autoria,
      // instante, idempotência e a relação que torna o aviso legítimo.
      return await this._callFn('sendRelatedNotification', {
        targetUid: String(uid),
        notification: notifData || {}
      });
    } catch (e) {
      window._error('Erro ao criar notificação:', e);
      throw e;
    }
  },

  async getNotifications(uid, limit) {
    if (!this.db || !uid) return [];
    try {
      var query = this.db.collection('users').doc(uid).collection('notifications')
        .orderBy('createdAt', 'desc');
      if (limit) query = query.limit(limit);
      var snap = await query.get();
      var notifs = [];
      snap.forEach(function(doc) {
        var data = doc.data();
        data._id = doc.id;
        notifs.push(data);
      });
      return notifs;
    } catch (e) {
      window._error('Erro ao carregar notificações:', e);
      return [];
    }
  },

  async markNotificationRead(uid, notifId) {
    if (!uid || !notifId) return;
    try {
      return await this.markNotificationsRead(uid, [String(notifId)]);
    } catch (e) {
      window._error('Erro ao marcar notificação como lida:', e);
    }
  },

  async markNotificationsRead(uid, notificationIds) {
    if (!uid || !Array.isArray(notificationIds) || !notificationIds.length) return { ok: true, changed: 0 };
    return this._callFn('markOwnNotificationsRead', {
      notificationIds: notificationIds.map(function (id) { return String(id); })
    });
  },

  // ── v1.8.92: TODA notificação não lida tem que ser ALCANÇÁVEL ───────────────
  // A tela pede as 50 MAIS RECENTES; o sino conta TODAS as não lidas. Quando a não
  // lida é mais antiga que a 50ª, o ponto vermelho aponta pra algo que a tela não
  // consegue mostrar — e não existe gesto que resolva. Foi exatamente o caso: 466
  // notificações, 60 não lidas, TODAS de 11–15/jul, enquanto as 50 recentes (agosto)
  // estavam todas lidas. Medido, não deduzido.
  //
  // ⚠️ Sem `orderBy` de propósito: combinar `where` com `orderBy` num campo opcional
  // EXCLUI silenciosamente quem não tem o campo — foi assim que a Liga sumiu do
  // discovery (v0.16.62). A ordenação fica no cliente, que já ordena a lista.
  async getUnreadNotifications(uid, limit) {
    if (!this.db || !uid) return [];
    try {
      var q = this.db.collection('users').doc(uid).collection('notifications')
        .where('read', '==', false);
      if (limit) q = q.limit(limit);
      var snap = await q.get();
      var out = [];
      snap.forEach(function (d) { var o = d.data() || {}; o._id = d.id; out.push(o); });
      return out;
    } catch (e) {
      // Falhar aqui NÃO pode esvaziar a tela: o caller funde isto com as recentes,
      // então devolver [] degrada pro comportamento anterior em vez de quebrar.
      return [];
    }
  },

  // Marca TODAS as não lidas de uma vez. Existe porque, com 60 não lidas de um mês
  // atrás, exigir que cada uma fique 5s na tela é um pedido irreal.
  async markAllNotificationsRead(uid) {
    if (!this.db || !uid) return 0;
    try {
      var pend = await this.getUnreadNotifications(uid);
      if (!pend.length) return 0;
      // Lotes de 400: o teto do batch do Firestore é 500.
      for (var i = 0; i < pend.length; i += 400) {
        await this.markNotificationsRead(uid, pend.slice(i, i + 400).map(function (n) { return String(n._id); }));
      }
      return pend.length;
    } catch (e) {
      return 0;
    }
  },

  // ── CONTAR NÃO É BAIXAR (1.9.24) ──────────────────────────────────────────
  // Este é o primeiro pedido de dados que o app faz depois do login: o badge do
  // sino (`_updateNotificationBadge`, chamado por auth.js no boot). Ele pedia
  // `.get()` na consulta inteira e usava só o `snap.size` — ou seja, baixava o
  // CORPO de toda notificação não lida pra devolver um número. Com as fotos em
  // base64 que viajavam no `fromPhoto` (ver `addNotification`), isso eram **285 KB
  // de JPEG na frente da fila** na noite de 17/ago; no 4G do celular, o dashboard
  // ficava no ar sem dados enquanto elas desciam.
  // A agregação `count()` resolve no SERVIDOR: uma resposta com um inteiro.
  // ⚠️ O fallback não é enfeite: `count()` existe no SDK a partir da 9.11, e o app
  // roda dentro de WebView nativa com SDK possivelmente mais velho — sem ele o
  // badge zeraria em silêncio, que é pior que ser lento. Ver
  // [[feedback_no_load_fallback]]: fallback de LEITURA é proibido, este é de
  // CAPACIDADE do SDK — o dado é o mesmo, muda só quem conta.
  async getUnreadNotificationCount(uid) {
    if (!this.db || !uid) return 0;
    try {
      var q = this.db.collection('users').doc(uid).collection('notifications')
        .where('read', '==', false);
      if (typeof q.count === 'function') {
        var agg = await q.count().get();
        return (agg && typeof agg.data === 'function' && agg.data().count) || 0;
      }
      // ⚠️ MEDIDO NO AR (1.9.24, na página servida): o firebase-firestore-compat
      // 10.14.1 que o app carregava **não tinha `count()`** — em produção quem rodava
      // era ESTE ramo, e deixá-lo baixando a consulta inteira seria não ter consertado
      // nada. Desde a 1.9.73 o app carrega o compat 12.17.1; se ele expuser count(),
      // o ramo de cima assume sozinho — este aqui fica de fallback e o TETO continua
      // obrigatório de qualquer jeito.
      // O TETO resolve sem depender do SDK: o badge só sabe dizer "9+" (ver
      // `_updateNotificationBadge`), então a 11ª não lida não muda um pixel na tela.
      // Ler 10 é o suficiente para pintar certo — e o custo da abertura fica preso
      // num teto, em vez de crescer com a caixa da pessoa.
      // ⚠️ CONTRATO: o retorno é o número REAL até 10; acima disso devolve 10. Caller
      // que precise do total exato tem que fazer a própria leitura (e assumir o custo).
      var snap = await q.limit(this.NOTIF_BADGE_MAX).get();
      return snap.size;
    } catch (e) {
      return 0;
    }
  },

  /* ══ L1.1 · `queueEmail` MORREU ═══════════════════════════════════════════════
   * Era a ÚNICA porta do cliente para `/mail`, e recebia destinatário, assunto e HTML
   * INTEIROS de quem chamasse. Com `firestore.rules` aceitando write de qualquer
   * autenticado, isso não é fila de e-mail: é um relay aberto saindo do remetente do
   * produto. Os dois fluxos que a usavam — convite de dupla e de co-organização —
   * viraram capabilities de servidor (`sendPairInviteEmail` / `sendCoHostInviteEmail`),
   * que resolvem torneio, permissão, destinatário, URL, assunto e corpo sozinhas.
   * ⛔ NÃO REINTRODUZIR. `tests/convites-dupla-e-coorg-server-only.test.js` recusa
   * qualquer `collection('mail')` ou `queueEmail` em js/. */

  /* ⭐ L1.1.1 · OS DOIS ENVELOPES DEVOLVEM UM VEREDITO, não a resposta crua.
   * `{ enviado: boolean, motivo: string }`. Antes devolviam o objeto da Function ou
   * `null` no catch — e quem chamava mostrava "Convite enviado" de qualquer jeito,
   * inclusive quando a Function tinha respondido `convite-inexistente`. Afirmar que
   * um e-mail saiu quando ele não saiu é a mesma família de defeito que a R1.1 fechou
   * na tela: dizer à pessoa algo que não é verdade sobre o estado do sistema.
   * ⚠️ Um veredito só, aqui, e não uma tradução em cada tela: duas cópias divergiriam
   * e uma delas voltaria a mentir. */
  _vereditoDoEnvio(res, ondeLog) {
    if (res && res.ok === true) return { enviado: true, motivo: '' };
    var motivo = (res && res.motivo) ? String(res.motivo) : 'sem-resposta';
    window._warn('[' + ondeLog + '] e-mail não saiu: ' + motivo);
    return { enviado: false, motivo: motivo };
  },

  /** Convite de DUPLA: manda SÓ os identificadores. O servidor confere o convite
   *  gravado em `pairRequests` e monta o e-mail. */
  async sendPairInviteEmail(tournamentId, inviteeUid) {
    if (!tournamentId || !inviteeUid) return { enviado: false, motivo: 'sem-identificadores' };
    try {
      var r = await this._callFn('sendPairInviteEmail', {
        tournamentId: String(tournamentId), inviteeUid: String(inviteeUid)
      });
      return this._vereditoDoEnvio(r, 'convite-dupla');
    } catch (e) {
      window._warn('[convite-dupla] e-mail não saiu:', e && e.message);
      return { enviado: false, motivo: 'falha-de-rede' };
    }
  },

  /** Convite de CO-ORGANIZAÇÃO: idem, conferido contra a entrada `pending` em `coHosts`. */
  async sendCoHostInviteEmail(tournamentId, targetUid) {
    if (!tournamentId || !targetUid) return { enviado: false, motivo: 'sem-identificadores' };
    try {
      var r = await this._callFn('sendCoHostInviteEmail', {
        tournamentId: String(tournamentId), targetUid: String(targetUid)
      });
      return this._vereditoDoEnvio(r, 'convite-coorg');
    } catch (e) {
      window._warn('[convite-coorg] e-mail não saiu:', e && e.message);
      return { enviado: false, motivo: 'falha-de-rede' };
    }
  },

  // v2.1.19: e-mails de NOTIFICAÇÃO entram numa fila com janela por importância
  // (5/15/30 min). A Cloud Function flushNotifEmailDigest agrupa por destinatário
  // e manda UM e-mail consolidado por pessoa, evitando excesso de mensagens.
  // E-mails transacionais (verificação) NÃO passam por aqui — vão direto pro mail/.
  async queueNotifEmail(emails, level, message, opts) {
    if (!this.db || !emails || !emails.length) return;
    opts = opts || {};
    // v1.4.12 — BACKSTOP DO SANDBOX na ÚLTIMA porta antes do e-mail. O killswitch principal
    // é o _sendUserNotification/_notifyTournamentParticipants; este é a rede embaixo dele.
    // Um e-mail de SB que vaza chega em gente que nem sabe que o SB existe.
    // Ver [[project_sandbox_tournament]].
    if (/^\(SB\)/.test(String(opts.tournamentName || '')) || /_sb(\b|$)/.test(String(opts.tournamentUrl || ''))) {
      try { window._warn && window._warn('[sandbox] notif e-mail suprimido (queueNotifEmail)'); } catch (_e) {}
      return;
    }
    var WINDOWS = { fundamental: 5, important: 15, all: 30 }; // minutos
    var mins = (WINDOWS[level] != null) ? WINDOWS[level] : 30;
    var now = Date.now();
    try {
      for (var i = 0; i < emails.length; i++) {
        var _d = emails[i];
        if (!_d) continue;
        /* ⛔ O DESTINO PODE SER UID. Antes esta fila só aceitava e-mail, e por isso o navegador
         * de quem avisa precisava conhecer a caixa de quem recebe — a maior leitura de ficha
         * alheia que existia. Agora o item leva `uid` e quem resolve o endereço é o SERVIDOR,
         * na descarga (`flushNotifEmailDigest`), que lê `users` pelo Admin SDK.
         * ⚠️ A forma antiga (string de e-mail) continua aceita: o app das lojas ainda a envia,
         * e cortar agora calaria o e-mail de quem está na loja. */
        var _uid = (typeof _d === 'object' && _d) ? (_d.uid || '') : '';
        var _mail = (typeof _d === 'string') ? _d : ((_d && _d.email) || '');
        if (!_uid && !_mail) continue;
        await this.db.collection('notif_email_queue').add({
          uid: _uid || null,
          email: _mail || null,
          level: level || 'all',
          message: message || '',
          tournamentName: opts.tournamentName || '',
          tournamentId: opts.tournamentId || '',
          tournamentUrl: opts.tournamentUrl || '',
          ctaLabel: opts.ctaLabel || '',
          ctaUrl: opts.ctaUrl || '',
          scoreboard: opts.scoreboard || null,
          createdAt: now,
          flushAtMs: now + mins * 60 * 1000
        });
      }
    } catch (e) {
      window._warn('Erro ao enfileirar notif email:', e);
    }
  },

  // ---- WhatsApp Queue (for future Cloud Function integration) ----

  // v1.2.9: queueWhatsAppTemplate + queueWhatsAppDigest REMOVIDOS. O número foi
  // banido, a apelação negada e o portfólio Meta está morto — não há canal pra
  // onde enfileirar. As coleções whatsapp_queue/whatsapp_digest_queue saíram
  // junto (rules + Cloud Functions). O WhatsApp que sobrou no produto é 100%
  // cliente: link wa.me e grupo criado pelo usuário (js/views/wa-group.js).
  // Ver project_whatsapp_meta_2fa_block.

  // ---- Templates ----

  async saveTemplate(uid, templateData) {
    if (!uid) return null;
    try {
      var clean = this._cleanUndefined(templateData);
      var result = await this._callFn('saveOwnTournamentTemplate', { template: clean });
      return result && result.templateId ? result.templateId : null;
    } catch (e) {
      window._error('Erro ao salvar template:', e);
      return null;
    }
  },

  async getTemplates(uid, { strict = false } = {}) {
    if (!this.db || !uid) {
      if (strict) throw new Error('Templates indisponíveis');
      return [];
    }
    try {
      var collection = this.db.collection('users').doc(uid).collection('templates');
      var snap = strict ? await collection.get({ source: 'server' }) : await collection.get();
      var templates = [];
      snap.forEach(function(doc) {
        var data = doc.data();
        data._id = doc.id;
        templates.push(data);
      });
      // Sort client-side (newest first) — avoids Firestore index requirement
      templates.sort(function(a, b) {
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      return templates;
    } catch (e) {
      if (strict) throw e;
      window._error('Erro ao carregar templates:', e);
      return [];
    }
  },

  async deleteTemplate(uid, templateId, { strict = false } = {}) {
    if (!uid || !templateId) return;
    try {
      await this._callFn('deleteOwnTournamentTemplate', { templateId: String(templateId) });
    } catch (e) {
      if (strict) throw e;
      window._error('Erro ao excluir template:', e);
    }
  },

  async getTvTemplates(uid) {
    if (!this.db || !uid) return [];
    var snap = await this.db.collection('users').doc(uid).collection('tvTemplates').get();
    var result = [];
    snap.forEach(function (doc) { result.push(Object.assign({ _id: doc.id }, doc.data())); });
    return result.sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
  },

  watchTvContentDensity(tournamentId, onValue, onError) {
    if (!this.db || !tournamentId || String(tournamentId).startsWith('sb_')) return function () {};
    return this.db.collection('tournaments').doc(tournamentId).collection('tvPresentation').doc('current')
      .onSnapshot(function (snap) { onValue(snap.exists ? snap.data() : null); }, onError);
  },

  async saveTvContentDensity(tournamentId, density) {
    return this._callFn('saveTvContentDensity', {tournamentId:tournamentId,density:density});
  },

  async saveTvTemplate(uid, name, tvLayout) {
    if (!uid) throw new Error('Login obrigatório');
    return this._callFn('saveOwnTvTemplate', { name: name, tvLayout: tvLayout });
  },

  async deleteTvTemplate(uid, templateId) {
    if (!uid) throw new Error('Login obrigatório');
    return this._callFn('deleteOwnTvTemplate', { templateId: templateId });
  },

  // ---- Casual Matches ----

  _canWriteCasualPlayers(players) {
    if (!Array.isArray(players)) return true;
    var core = window.CasualStatsCore;
    if (!core || typeof core.hasRepeatedPlayerUid !== 'function') {
      if (typeof window._warn === 'function') window._warn('Validação das vagas casuais indisponível.');
      return false;
    }
    if (core.hasRepeatedPlayerUid(players)) {
      if (typeof window._warn === 'function') window._warn('Escalação casual recusada: uma conta ocupa mais de uma vaga.');
      return false;
    }
    return true;
  },

  async saveCasualMatch(matchData) {
    if (!this.db) return null;
    try {
      var clean = this._cleanUndefined(matchData);
      if (!this._canWriteCasualPlayers(clean && clean.players)) return null;
      var ref = await this.db.collection('casualMatches').add(clean);
      return ref.id;
    } catch (e) {
      window._error('Erro ao salvar partida casual:', e);
      return null;
    }
  },

  async loadCasualMatch(roomCode) {
    if (!this.db || !roomCode) return null;
    try {
      var snap = await this.db.collection('casualMatches')
        .where('roomCode', '==', roomCode).limit(1).get();
      if (snap.empty) return null;
      var doc = snap.docs[0];
      var data = doc.data();
      data._docId = doc.id;
      return data;
    } catch (e) {
      window._error('Erro ao carregar partida casual:', e);
      return null;
    }
  },

  // v1.3.32-beta: últimas N partidas casuais FINALIZADAS em que o user
  // participou (createdBy ou está em participants[].uid). Pra alimentar
  // a sessão "Últimas três partidas" no setup da partida casual.
  // Combina 2 queries (createdBy + participants array-contains-any) e
  // dedupa por _docId. Sem orderBy server-side pra evitar exigência de
  // índice composto — sort client-side por createdAt desc.
  async loadRecentCasualMatchesForUser(uid, limit) {
    if (!this.db || !uid) return [];
    var n = limit || 3;
    var out = {};
    try {
      // Query 1: matches que o user CRIOU.
      // Single-field query (sem composite index) — status filtrado client-side.
      // v1.6.65-beta: limit 30→200 — sem orderBy server-side, Firestore retorna
      // docs em ordem ascendente de doc-ID (≈ mais antigos primeiro). Com limit(30)
      // partidas recentes ficavam além do slice e nunca apareciam no histórico.
      // 200 cobre qualquer usuário beta confortavelmente; sort client-side por
      // createdAt desc já existia e continua sendo a fonte da ordenação final.
      var createdSnap = await this.db.collection('casualMatches')
        .where('createdBy', '==', uid)
        .limit(200).get();
      createdSnap.forEach(function(d) {
        var data = d.data();
        // v1.8.5-beta: também incluir docs com result.winner mesmo que
        // status não seja 'finished' (save pode ter falhado na transição).
        if (data.casualSeriesAuthority) return;
        if (data.status !== 'finished' && !(data.result && data.result.winner)) return;
        data._docId = d.id;
        out[d.id] = data;
      });
    } catch (e) {
      window._warn('loadRecentCasualMatchesForUser createdBy err:', e);
    }

    // Query 2: array-contains em playerUids (denormalizado em
    // saveCasualMatch + joinCasualMatch — array de uids puros).
    // Single-field query (sem composite index) — status filtrado client-side.
    try {
      var partSnap = await this.db.collection('casualMatches')
        .where('playerUids', 'array-contains', uid)
        .limit(200).get();
      partSnap.forEach(function(d) {
        if (out[d.id]) return; // dedup
        var data = d.data();
        // v1.8.5-beta: idem — incluir docs com result.winner mesmo sem status:'finished'
        if (data.casualSeriesAuthority) return;
        if (data.status !== 'finished' && !(data.result && data.result.winner)) return;
        data._docId = d.id;
        out[d.id] = data;
      });
    } catch (e) {
      window._warn('loadRecentCasualMatchesForUser participants err:', e);
    }

    // Sort client-side by finishedAt desc (fallback: createdAt), take N most recent.
    // v1.7.6-beta: ISO strings converted to ms before subtraction (NaN-safe).
    // v1.8.5-beta: prefer finishedAt over createdAt — "most recently finished"
    // is more intuitive than "most recently created" for last-played ordering.
    var arr = Object.keys(out).map(function(k) { return out[k]; });
    arr.sort(function(a, b) {
      var ta = a.finishedAt || a.createdAt || a._ts || 0;
      var tb = b.finishedAt || b.createdAt || b._ts || 0;
      if (ta && typeof ta.toMillis === 'function') ta = ta.toMillis();
      else if (ta && typeof ta === 'string') ta = new Date(ta).getTime() || 0;
      if (tb && typeof tb.toMillis === 'function') tb = tb.toMillis();
      else if (tb && typeof tb === 'string') tb = new Date(tb).getTime() || 0;
      return tb - ta;
    });
    return arr.slice(0, n);
  },

  async updateCasualMatch(docId, updates) {
    if (!this.db || !docId) return false;
    try {
      var clean = this._cleanUndefined(updates);
      if (!this._canWriteCasualPlayers(clean && clean.players)) return false;
      await this.db.collection('casualMatches').doc(docId).update(clean);
      return true;
    } catch (e) {
      window._error('Erro ao atualizar partida casual:', e);
      return false;
    }
  },

  async claimCasualSlot(docId, slotIndex, uid, displayName) {
    if (!this.db || !docId) return false;
    try {
      var docRef = this.db.collection('casualMatches').doc(docId);
      var self = this;
      return this.db.runTransaction(async function(transaction) {
        var doc = await transaction.get(docRef);
        if (!doc.exists) return false;
        var data = doc.data();
        var players = Array.isArray(data.players) ? data.players.slice() : [];
        if (slotIndex < 0 || slotIndex >= players.length) return false;
        if (players[slotIndex].uid) return false; // Already claimed
        // Check user hasn't already claimed another slot
        var alreadyClaimed = players.some(function(p) { return p.uid === uid; });
        if (alreadyClaimed) return false;
        players[slotIndex] = Object.assign({}, players[slotIndex], { uid: uid, displayName: displayName });
        if (!self._canWriteCasualPlayers(players)) return false;
        // v1.9.61: mantém playerUids em sincronia. Antes claimCasualSlot só
        // mexia em players → o uid não entrava em playerUids, quebrando o
        // auto-dissolve (sala morria com gente dentro) e o histórico durante a
        // fase ativa (a query de "últimas partidas" filtra por playerUids).
        var playerUids = Array.isArray(data.playerUids) ? data.playerUids.slice() : [];
        if (playerUids.indexOf(uid) === -1) playerUids.push(uid);
        transaction.update(docRef, { players: players, playerUids: playerUids });
        return true;
      });
    } catch (e) {
      window._error('Erro ao reservar vaga casual:', e);
      return false;
    }
  },

  // Join a casual match — add user to participants list (idempotent)
  // Join a casual match — add user to participants list (idempotent)
  async joinCasualMatch(docId, uid, displayName, photoURL) {
    if (!this.db || !docId || !uid) return false;
    try {
      var docRef = this.db.collection('casualMatches').doc(docId);
      return this.db.runTransaction(async function(transaction) {
        var doc = await transaction.get(docRef);
        if (!doc.exists) return false;
        var data = doc.data();
        var participants = Array.isArray(data.participants) ? data.participants.slice() : [];
        var playerUids = Array.isArray(data.playerUids) ? data.playerUids.slice() : [];
        var players = Array.isArray(data.players) ? data.players : [];

        // ⭐ 2.0.5 — A MESMA PESSOA NÃO ENTRA DUAS VEZES. Relato do dono, com print: ele
        // aparecia nos DOIS times da partida casual (slot 1 e slot 3), e os pares vazios
        // viravam "Jogador 2"/"Jogador 4". Os slots da tela saem de `participants`.
        //
        // 🔴 A CAUSA: o guarda de "já entrei?" olhava SÓ `playerUids`. Mas a sala guarda a
        // mesma informação em TRÊS lugares — `participants`, `playerUids` e `players` — e o
        // próprio arquivo já documenta que elas dessincronizam (ver leaveCasualMatch: "docs
        // legados podem ter uid só em players; claim-slot não populava playerUids"). Numa
        // sala assim o guarda passava batido e empurrava a pessoa em `participants` de novo.
        // Identidade é uid, e a pergunta tem que ser feita nas três listas — não em uma.
        var _souEu = function (x) { return x && x.uid === uid; };
        var jaEstou = playerUids.indexOf(uid) !== -1 || participants.some(_souEu) || players.some(_souEu);

        // Toda gravação passa por aqui: DEDUPLICA por uid e CURA a divergência. Sala que já
        // nasceu com a pessoa repetida (é o caso do print) se conserta sozinha na próxima
        // entrada, sem migração — e sem apagar quem não tem conta, cujo slot é o nome.
        var _vistos = {};
        participants = participants.filter(function (x) {
          if (!x || !x.uid) return true;
          if (_vistos[x.uid]) return false;
          _vistos[x.uid] = true;
          return true;
        });

        if (jaEstou) {
          if (playerUids.indexOf(uid) === -1) playerUids.push(uid);
          if (!participants.some(_souEu)) {
            participants.push({ uid: uid, displayName: displayName || '', photoURL: photoURL || '', joinedAt: new Date().toISOString() });
          }
          transaction.update(docRef, { participants: participants, playerUids: playerUids });
          return true;
        }

        participants.push({ uid: uid, displayName: displayName || '', photoURL: photoURL || '', joinedAt: new Date().toISOString() });
        playerUids.push(uid);
        transaction.update(docRef, { participants: participants, playerUids: playerUids });
        return true;
      });
    } catch (e) {
      window._error('Erro ao entrar na partida casual:', e);
      return false;
    }
  },

  // Cancel a casual match — delete the document so lingering participants are kicked out.
  // Called when the organizer closes the setup overlay before the match starts.
  async cancelCasualMatch(docId) {
    if (!this.db || !docId) return false;
    try {
      // v1.9.61: NUNCA apagar um registro finalizado. Bug: após "Jogar
      // Novamente" (keepSession), _sessionDocId aponta pro doc finished; se o
      // usuário sai do setup sem iniciar nova partida, o caminho "solo" do
      // _casualLeaveMatch chamava cancelCasualMatch(_sessionDocId) e DELETAVA a
      // última partida do histórico. Finished = registro permanente.
      var ref = this.db.collection('casualMatches').doc(docId);
      var snap = await ref.get();
      if (snap.exists && snap.data() && snap.data().status === 'finished') {
        window._warn('cancelCasualMatch: ignorando delete de partida finalizada', docId);
        return false;
      }
      await ref.delete();
      return true;
    } catch (e) {
      window._error('Erro ao cancelar partida casual:', e);
      return false;
    }
  },

  // Leave a casual match — remove user from participants, playerUids and release any claimed slot
  async leaveCasualMatch(docId, uid) {
    if (!this.db || !docId || !uid) return false;
    try {
      var docRef = this.db.collection('casualMatches').doc(docId);
      return this.db.runTransaction(async function(transaction) {
        var doc = await transaction.get(docRef);
        if (!doc.exists) return false;
        var data = doc.data();
        var participants = Array.isArray(data.participants) ? data.participants.slice() : [];
        var playerUids = Array.isArray(data.playerUids) ? data.playerUids.slice() : [];
        var players = Array.isArray(data.players) ? data.players.slice() : [];
        participants = participants.filter(function(p) { return p.uid !== uid; });
        playerUids = playerUids.filter(function(u) { return u !== uid; });
        if (data.casualSeriesAuthority) {
          // A saída muda a presença na sala. O elenco confirmado da série fica disponível na retomada e no histórico.
          var presence = { participants: participants, playerUids: playerUids };
          if (data.createdBy === uid) {
            var eligible = data.casualSeriesAuthority.playerUids || [];
            var nextOwner = playerUids.find(function(member) { return eligible.indexOf(member) !== -1; });
            if (nextOwner) {
              presence.createdBy = nextOwner;
              presence.playerUids = [nextOwner].concat(playerUids.filter(function(member) { return member !== nextOwner; }));
            }
          }
          transaction.update(docRef, presence);
          return true;
        }
        // Release any slot this user had claimed so another player can take it
        // v1.6.25-beta: também apaga `name` e `team` — antes só removia
        // uid/displayName/photoURL, então `name` ficava como "Rodrigo" no
        // slot mesmo após o user sair. Outros clientes faziam polling, viam
        // o name persistido e mantinham "Rodrigo" no input do slot.
        // Agora o slot fica TOTALMENTE livre quando o user sai.
        players = players.map(function(p) {
          if (p && p.uid === uid) {
            // Preserva apenas `slot` — todo o resto vira default (slot livre)
            return { slot: p.slot };
          }
          return p;
        });
        /* ⛔ QUEM CRIOU SAIU: A SALA NÃO FICA SEM DONO.
         * Ordem do dono (12/set/2026): _"se quem criou sai da sala, os outros que ficam
         * assumem a propriedade da sala na ordem da entrada"_.
         * Sem isto, `createdBy` continuaria apontando para quem saiu — e como APAGAR a sala
         * é só de quem criou (L3.P5), a sala ficaria órfã: ninguém dentro dela poderia
         * encerrá-la. `playerUids` é a ordem de ENTRADA (cada um se acrescenta ao fim, ver
         * js/views/bracket-ui.js), então o primeiro que sobra é o próximo dono. */
        var _novoDono = null;
        if (data.createdBy === uid && playerUids.length) {
          _novoDono = playerUids[0];
        }

        // Auto-dissolução (v1.9.60): a sala vive enquanto houver ≥1 usuário
        // CADASTRADO (uid) — não importa se é o criador ou não. Quando o último
        // uid sai (sobram só nomes digitados sem conta, ou ninguém), a sala se
        // dissolve. Registros finalizados (status=finished) nunca são apagados
        // aqui (são histórico). Regra do dono: "enquanto houver 1 cadastrado a
        // sala persiste; quando todos sairem, é dissolvida".
        // v1.9.61: conta uids de AMBAS as fontes (playerUids ∪ players[].uid) —
        // docs legados podem ter uid só em players (claim-slot não populava
        // playerUids), e dissolver só por playerUids mataria sala com gente.
        // v2.1.76: a sala vive enquanto houver ≥1 PESSOA DE VERDADE no lobby —
        // um slot OCUPADO (players[].uid). Antes contava também `playerUids`, que
        // dessincroniza (sala-fantasma com players=[] mas playerUids=[uid] ficava
        // viva pra sempre). Agora dissolve assim que o último slot ocupado some.
        var _hasOccupant = players.some(function(p) { return p && p.uid; });
        if (!_hasOccupant && data.status !== 'finished') {
          transaction.delete(docRef);
          return 'dissolved';
        }
        var _upd = { participants: participants, playerUids: playerUids, players: players };
        // a propriedade passa junto, no MESMO commit da saída — nunca num segundo passo, que
        // poderia falhar e deixar a sala sem dono.
        if (_novoDono) _upd.createdBy = _novoDono;
        transaction.update(docRef, _upd);
        return true;
      });
    } catch (e) {
      window._error('Erro ao sair da partida casual:', e);
      return false;
    }
  },

  async loadUserCasualMatches(uid) {
    if (!this.db || !uid) return [];
    try {
      var snap = await this.db.collection('casualMatches')
        .where('playerUids', 'array-contains', uid)
        .where('status', '==', 'finished')
        .get();
      var matches = [];
      snap.forEach(function(doc) {
        var data = doc.data();
        if (data.casualSeriesAuthority) return;
        data._docId = doc.id;
        matches.push(data);
      });
      matches.sort(function(a, b) {
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });
      return matches;
    } catch (e) {
      window._error('Erro ao carregar partidas casuais:', e);
      return [];
    }
  },

  async loadUserMatchHistory(uid, options) {
    if (!this.db || !uid) return [];
    options = options || {};
    try {
      // Apenas partidas casuais permanecem nesta coleção. A consulta por tipo
      // evita baixar cópias antigas de torneio enquanto o lote E05 as retira.
      if (options.matchType && options.matchType !== 'casual') return [];
      var q = this.db.collection('users').doc(uid).collection('matchHistory')
        .where('matchType', '==', 'casual');
      var snap = await q.get();
      var out = [];
      // v1.8.93: PARTIDA EM RAJADA NÃO ENTRA. Filtrar aqui, na origem, é o que faz a
      // regra valer nos QUATRO consumidores do histórico (pill da tela inicial, ficha
      // do jogador, tela de histórico, Análise de Inscritos) sem que nenhum precise
      // saber dela. Ver `window._isPartidaEmRajada` (store.js) para o critério e o
      // porquê — resumidamente: 6-0 em 12 segundos é teste, e contá-lo é a porta pra
      // inflar aproveitamento ("assim evitamos manipulacoes nos dados").
      var _rajada = (typeof window !== 'undefined' && typeof window._isPartidaEmRajada === 'function')
        ? window._isPartidaEmRajada : null;
      var core = typeof window !== 'undefined' && window.CasualStatsCore;
      snap.forEach(function(doc) {
        var d = doc.data();
        d._id = doc.id;
        if (_rajada && _rajada(d)) return;   // descartada: não é jogo disputado
        if (Array.isArray(d.players)) {
          if (!core || typeof core.hasRepeatedPlayerUid !== 'function') {
            throw new Error('Histórico casual indisponível');
          }
          if (core.hasRepeatedPlayerUid(d.players)) return;
        }
        out.push(d);
      });
      // A projeção nova armazena somente uid+time. Centralizar a hidratação aqui
      // mantém todos os consumidores (histórico, ficha e análise) no mesmo
      // contrato de apresentação, via `usersPublic`, sem nunca consultar o perfil
      // privado de outra pessoa.
      if (!options.skipProfilePreload && typeof window !== 'undefined' && typeof window._preloadUserProfiles === 'function') {
        var profileUids = [];
        out.forEach(function(record) {
          (record && Array.isArray(record.players) ? record.players : []).forEach(function(player) {
            if (player && player.uid) profileUids.push(player.uid);
          });
        });
        if (profileUids.length) {
          try { await window._preloadUserProfiles(profileUids); } catch (e) {}
        }
      }
      out.sort(function (a, b) { return String(b.finishedAt || '').localeCompare(String(a.finishedAt || '')); });
      return options.limit ? out.slice(0, options.limit) : out;
    } catch (e) {
      // v1.7.51 — RECUSA NÃO É LISTA VAZIA. `users/{uid}/matchHistory` agora é lido
      // conforme o `statsVisibility` da própria pessoa, então "não posso ver" virou um
      // desfecho legítimo — e devolver `[]` aqui fazia a ficha desenhar a grade ZERADA,
      // idêntica a "nunca jogou". Card que mente é pior que card que não existe.
      // `null` = sem permissão (quem chama mostra "estatísticas privadas");
      // `[]`   = permitido e realmente sem jogos.
      if (e && e.code === 'permission-denied') {
        window._warn('[matchHistory] sem permissão para ' + uid + ' (statsVisibility)');
        return null;
      }
      window._error('Erro ao carregar histórico de partidas:', e);
      throw e;
    }
  }
};
