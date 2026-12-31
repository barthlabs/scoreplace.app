// Varredura de torneios ABANDONADOS — entrega do que `abandon-core` decide.
// Extraída da CF pra ser testável (o código que roda em prod é ESTE), igual reminder-run.
//
// O que faz, por torneio não encerrado:
//   • lê os placares dos jogos físicos e monta { comPlacar, primeiro, ultimo };
//   • pergunta ao núcleo o que fazer;
//   • 'avisar'   → notifica o ORGANIZADOR (e co-hosts) 48h antes, uma única vez;
//   • 'encerrar' → grava status finished + `autoClosed`, e avisa que dá pra reabrir;
//   • 'foraDaVitrine' → NÃO escreve nada. Sumir da descoberta é decisão de LEITURA, feita no
//     cliente: é reversível, não toca no torneio de ninguém e não inventa um "encerrado".
//
// `autoClosed: true` é o que diz ao app inteiro que este encerramento é automático e que a
// CLASSIFICAÇÃO NÃO FOI FECHADA (sem pódio, sem troféu, sem título) — regra do dono:
// _"encerrar não deve fechar a classificação"_.
const _core = require("./abandon-core");
const { collectMatches } = require("./match-roster");

function _uidsDoDono(t) {
  var out = [];
  function add(u) { if (u && out.indexOf(String(u)) === -1) out.push(String(u)); }
  add(t.creatorUid);
  add(t.organizerUid);
  (Array.isArray(t.coHosts) ? t.coHosts : []).forEach(function (c) {
    if (c && c.status === 'accepted') add(c.uid);
  });
  (Array.isArray(t.adminUids) ? t.adminUids : []).forEach(add);
  return out;
}

function _lerPlacares(t, snap) {
  var out = { comPlacar: 0, primeiro: null, ultimo: null };
  var n = snap.size;
  var nJogos = t._nJogos;
  var nPartes = t._nPartes && t._nPartes.matches;
  if (nJogos == null && nPartes == null ? n !== 0 :
      (nJogos != null && (!Number.isSafeInteger(nJogos) || nJogos !== n)) ||
      (nPartes != null && (!Number.isSafeInteger(nPartes) || nPartes !== n))) return null;
  var indeterminado = false, jogos = [];
  snap.forEach(function (d) {
    var reg = d.data();
    if (!reg || reg._chave !== d.id || !reg._loc || typeof reg._loc !== 'object' ||
        !reg._loc.tipo || !reg.jogo || typeof reg.jogo !== 'object' ||
        reg.jogo.id == null || String(reg.jogo.id) === '') {
      indeterminado = true;
      return;
    }
    var r = reg.jogo;
    jogos.push(r);
    if (r.scoreP1 == null || r.scoreP2 == null) return;   // sem placar não é jogo jogado
    var ms = _core.msDe(r.resultAt);
    if (!ms) { indeterminado = true; return; }
    out.comPlacar++;
    if (!out.primeiro || ms < out.primeiro) out.primeiro = ms;
    if (!out.ultimo || ms > out.ultimo) out.ultimo = ms;
  });
  if (_core.conclusaoComprovada(t, jogos)) out.conclusaoComprovada = true;
  return indeterminado ? null : out;
}

async function _placaresDe(db, tId, t) {
  if (collectMatches(t).length) return null;
  var snap;
  try { snap = await db.collection("tournaments").doc(tId).collection("matches").get(); }
  catch (e) { console.warn("[abandono] matches de", tId, e && e.message); return null; }
  return _lerPlacares(t, snap);
}

function _noticeId(tipo, tId, uid) {
  return [tipo, tId, uid].join("|").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 200);
}

// Só corrige avisos antigos do sistema. A apuração continua com a organização.
async function _atualizarAvisoConclusao(db, tId, uid) {
  var tipo = "tournament_auto_close_warning";
  var ref = db.collection("tournaments").doc(tId);
  var aviso = db.collection("users").doc(uid).collection("notifications").doc(_noticeId(tipo, tId, uid));
  try {
    return await db.runTransaction(async function (tx) {
      var n = await tx.get(aviso);
      if (!n.exists) return false;
      var data = n.data() || {};
      if (data.type !== tipo || data.fromUid !== "system" ||
          String(data.tournamentId) !== String(tId) || data.completionNoticeVersion === 1) return false;
      var root = await tx.get(ref);
      if (!root.exists) return false;
      var t = root.data() || {};
      if (t.status === "finished" || t.isSandbox || collectMatches(t).length ||
          (Array.isArray(t.categories) && t.categories.length > 1)) return false;
      var snap = await tx.get(ref.collection("matches"));
      var proof = _lerPlacares(t, snap);
      if (!proof || !proof.conclusaoComprovada) return false;
      tx.update(aviso, {
        message: 'Todos os jogos da chave instalada do torneio "' + (t.name || 'seu torneio') +
          '" têm resultado. Confira a classificação e use Encerrar Torneio para apurar os títulos.',
        completionNoticeVersion: 1
      });
      return true;
    });
  } catch (e) { console.warn("[abandono] corrigir aviso", tId, e && e.message); return false; }
}

async function _notificar(db, uids, tId, t, tipo, msg, nowMs) {
  var enviadas = 0;
  for (var i = 0; i < uids.length; i++) {
    var uid = uids[i];
    try {
      var ps = await db.collection("users").doc(uid).get();
      if (!ps.exists) continue;
      var profile = ps.data() || {};
      // Aviso de encerramento do PRÓPRIO torneio é fundamental — só quem desligou tudo
      // (notifyPlatform === false) não recebe.
      if (profile.notifyPlatform === false) continue;
      await db.collection("users").doc(uid).collection("notifications").doc(_noticeId(tipo, tId, uid)).set({
        type: tipo, fromUid: "system", fromName: "scoreplace.app", fromPhoto: "",
        tournamentId: tId, tournamentName: t.name || "", message: msg, level: "fundamental",
        createdAt: new Date(nowMs).toISOString(), read: false,
      });
      enviadas++;
    } catch (e) { console.warn("[abandono] notif uid", uid, e && e.message); }
  }
  return enviadas;
}

async function runAbandonSweep(db, nowMs) {
  var snap;
  try { snap = await db.collection("tournaments").get(); }
  catch (e) { console.error("[abandono] query falhou:", e && e.message); return { erro: e && e.message }; }

  var avisados = 0, encerrados = 0, foraDaVitrine = 0, notifs = 0, indeterminados = 0;
  for (var i = 0; i < snap.docs.length; i++) {
    var doc = snap.docs[i];
    var t = doc.data() || {};
    if (t.status === "finished") continue;
    if (t.isSandbox === true) continue;
    // Uma classificatória ainda selecionada pode já ter a chave final instalada.
    // A prova abaixo decide se ela terminou, sem tratar ligas contínuas como abandono.
    if (_core.ehLiga(t) && !(t.phaseBracketPlanV1 && t.phaseBracketPlanV1.phaseIndex === 1 &&
        Array.isArray(t.phases) && t.phases.length === 2 && t.phases[1].kind === 'elimination')) continue;

    var placares = await _placaresDe(db, doc.id, t);
    if (!placares) { indeterminados++; console.warn('[abandono] fonte física indeterminada:', doc.id); continue; }
    if (placares.conclusaoComprovada) {
      var owners = _uidsDoDono(t);
      for (var j = 0; j < owners.length; j++) await _atualizarAvisoConclusao(db, doc.id, owners[j]);
      continue;
    }
    var r = _core.computeAbandon(t, placares, nowMs);

    if (r.acao === "foraDaVitrine") { foraDaVitrine++; continue; }   // leitura, não escrita
    if (r.acao === "nada") continue;

    var donos = _uidsDoDono(t);

    if (r.acao === "avisar") {
      if (t.autoCloseWarnedAt) continue;                              // avisa UMA vez
      var msgA = _core.mensagemAviso(t.name, r.dueAt);
      notifs += await _notificar(db, donos, doc.id, t, "tournament_auto_close_warning", msgA, nowMs);
      try {
        await doc.ref.update({
          autoCloseWarnedAt: new Date(nowMs).toISOString(),
          autoCloseDueAt: new Date(r.dueAt).toISOString(),
        });
        avisados++;
      } catch (e) { console.error("[abandono] marcar aviso", doc.id, e && e.message); }
      continue;
    }

    if (r.acao === "encerrar") {
      try {
        var closed = await db.runTransaction(async (tx) => {
          const fresh = await tx.get(doc.ref);
          if (!fresh.exists || fresh.get('status') === 'finished') return false;
          if (!(await tx.get(db.collection('offlineTournamentLocks').doc(doc.id))).exists &&
              fresh.updateTime.isEqual(doc.updateTime)) {
            tx.update(doc.ref, {
              status: "finished",
              autoClosed: true,
              autoClosedAt: new Date(nowMs).toISOString(),
              autoCloseReason: r.motivo || "",
            });
            return true;
          }
          return false;
        });
        if (!closed) continue;
        encerrados++;
      } catch (e) { console.error("[abandono] encerrar", doc.id, e && e.message); continue; }
      notifs += await _notificar(db, donos, doc.id, t, "tournament_auto_closed",
        _core.mensagemEncerrado(t.name), nowMs);
    }
  }
  console.log("[abandono] varridos=" + snap.size + " avisados=" + avisados +
              " encerrados=" + encerrados + " foraDaVitrine=" + foraDaVitrine +
              " indeterminados=" + indeterminados + " notifs=" + notifs);
  return { varridos: snap.size, avisados: avisados, encerrados: encerrados,
           foraDaVitrine: foraDaVitrine, indeterminados: indeterminados, notifs: notifs };
}

module.exports = { _atualizarAvisoConclusao, runAbandonSweep, _uidsDoDono: _uidsDoDono, _placaresDe: _placaresDe };
