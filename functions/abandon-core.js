// Núcleo PURO do torneio ABANDONADO — o que nunca foi concluído nem encerrado.
//
// Pedido do dono (02/ago/2026): _"torneios que claramente era para ser de 1 dia e nunca
// foram até a final e o organizador não clicou em encerrar. isso fica aparecendo para todos
// os usuários novos"_ · _"encerrar não deve fechar a classificação"_ · _"o organizador deve
// ser avisado 48h antes que se quiser manter ativo precisa preencher as datas"_ · _"o
// organizador pode reabrir depois de encerrado para conclusão colocando as datas"_ ·
// _"depois de encerrado, a única ferramenta ativa seria o reabrir torneio"_.
//
// MEDIDO EM PRODUÇÃO (02/ago/2026, 8 torneios vivos): 4 abandonados — e o mais gritante,
// "Torneio Misto FUTVOLEI" (12 de 19 jogos, parado desde 28/jun), **TEM data de término
// preenchida** e ela passou há 35 dias. Por isso a regra NÃO é "só quando a data de término
// está em branco": data de término vencida é o sinal MAIS FORTE que existe, não a exceção.
//
// Três formas de abandono, tratadas diferente de propósito:
//   • JOGOU E PAROU  → encerra (mas sem fechar classificação — ver `encerrar`).
//   • NUNCA JOGOU    → NÃO encerra: sai da vitrine. Encerrar um torneio que nunca aconteceu
//                      criaria um "finished" de pódio vazio e uma linha falsa na ficha de
//                      quem se inscreveu.
//   • JÁ ACABOU      → não é problema daqui: o auto-finish já fecha quando todo jogo tem placar.
//
// O prazo sai do RITMO DO PRÓPRIO TORNEIO, não de um número fixo: um torneio de 1 dia parado
// há 2 semanas está morto; um que legitimamente se estende por 3 semanas, não. Por isso
// `max(14 dias, 3 × janela)`, onde janela = último placar − primeiro.
//
// Puro e testável (functions/test-abandon-core.js). A CF sweepAbandonedTournaments decide com
// isto; a entrega (notificação + escrita) mora na CF.

// ⚠️ ARMADILHA DE NOME: já existe no torneio um campo ANTERIOR e SEM RELAÇÃO com isto —
// `autoCloseOnFull` (encerrar as INSCRIÇÕES quando lotar, criado na v2.4.12). As marcas
// daqui são `autoClosed`, `autoClosedAt`, `autoCloseReason`, `autoCloseWarnedAt` e
// `autoCloseDueAt`, sempre citadas UMA A UMA. Nunca varrer por prefixo `autoClose`: apagaria
// a configuração de inscrição do organizador junto. Medido em produção — 5 dos 8 torneios
// vivos têm `autoCloseOnFull`.
var DIA = 86400000;
var FOLGA_APOS_FIM   = 7 * DIA;    // data de término venceu → ainda espera 1 semana
var OCIOSO_MINIMO    = 14 * DIA;   // sem data de término → piso de ociosidade
var FATOR_JANELA     = 3;          // ...ou 3× o tempo que o torneio levou, o que for maior
var AVISO_ANTES      = 2 * DIA;    // 48h de aviso ao organizador (pedido do dono)
var SEM_JOGO_SUMICO  = 30 * DIA;   // nunca teve placar → sai da vitrine

// Data em ms a partir do que o banco realmente guarda: ISO ('2026-07-25T...'), 'YYYY-MM-DD',
// ou epoch em NÚMERO — e medido no banco, às vezes em SEGUNDOS (resultAt = 1784988049).
// Nunca deixa `Date.parse` ver barra (ver [[project_date_parsing_canonical]]).
function msDe(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number' || /^\d+$/.test(String(v))) {
    var n = Number(v);
    if (!isFinite(n) || n <= 0) return null;
    return n < 1e12 ? n * 1000 : n;   // < 1e12 = segundos
  }
  var s = String(v);
  if (s.indexOf('/') >= 0) return null;             // formato ambíguo: não chuta
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s = s + 'T23:59:59-03:00';   // dia inteiro, BRT
  var t = Date.parse(s);
  return isFinite(t) ? t : null;
}

// v1.6.83: FIM DO TORNEIO = a data mais tardia entre o top-level e todas as fases.
// t.endDate cru é o fim da fase INICIAL (o box "Datas da fase" do formulário mora dentro dela):
// num torneio de 2 fases ele venceria com a eliminatória ainda rolando, e a varredura encerraria
// um torneio VIVO por "data de término passou". Espelha window._tournamentDateRange do cliente
// (feedback_functions_must_mirror_app) — aqui em ms porque é só comparação de prazo.
function fimDoTorneioMs(t) {
  var cands = [msDe(t.endDate)];
  if (Array.isArray(t.phases)) {
    t.phases.forEach(function (ph) {
      if (!ph || !ph.endDate) return;
      cands.push(msDe(ph.endDate + (ph.endTime ? ('T' + ph.endTime + ':00-03:00') : '')));
    });
  }
  cands = cands.filter(function (x) { return x != null; });
  return cands.length ? Math.max.apply(null, cands) : null;
}

function ehLiga(t) {
  /* A temporada contínua pertence à fase classificatória atual. Um torneio
   * que nasceu como Liga mas está no mata-mata não pode escapar para sempre da
   * manutenção por causa do rótulo histórico do documento. */
  if (!t) return false;
  if (Array.isArray(t.phases)) {
    if (!t.phases.length) return false;
    var index = Number(t.currentPhaseIndex || 0);
    if (!(index >= 0 && index < t.phases.length)) return false;
    var phase = t.phases[index] || {};
    return phase.kind === 'classification' &&
      (!phase.classification || phase.classification.structure !== 'groups');
  }
  var f = String(t.format || '').toLowerCase();
  return f === 'liga' || f === 'ranking' || f.indexOf('pontos corridos') >= 0;
}

function temChave(t) {
  return !!((t.matches && t.matches.length) || (t.rounds && t.rounds.length) || (t.groups && t.groups.length));
}

// Prova conservadora para classificatória de rodada única seguida de chave já instalada.
// O plano precisa corresponder aos jogos físicos, todos decididos. Outros formatos
// continuam pelo fluxo normal até terem uma prova própria de conclusão.
function conclusaoComprovada(t, jogos) {
  if (!t || !Array.isArray(t.phases) || t.phases.length !== 2 ||
      t.phases[0].kind !== 'classification' || Number(t.phases[0].rounds) !== 1 ||
      t.phases[1].kind !== 'elimination' || !Array.isArray(jogos) || !jogos.length) return false;
  if ((Array.isArray(t.categories) && t.categories.length > 1) || t.isMonarch ||
      /rei.?[ /-]?rainha|monarch|liga|pontos corridos/i.test(String(t.format || ''))) return false;
  function scoreValido(v) {
    return v != null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v)) && Number(v) >= 0;
  }
  var plan = t.phaseBracketPlanV1;
  if (!plan || plan.phaseIndex !== 1 || plan.fromPhaseIndex !== 0 || !Array.isArray(plan.matches)) return false;
  var real = jogos.filter(function(m) { return m && !m.isBye && !m.isSitOut; });
  if (!real.length || real.some(function(m) {
    return !m.id || !m.winner || !scoreValido(m.scoreP1) || !scoreValido(m.scoreP2) ||
      !Number.isInteger(m.phaseIndex) || m.phaseIndex < 0 || m.phaseIndex > 1;
  })) return false;
  var ids = new Set(real.map(function(m) { return String(m.id); }));
  var finalIds = new Set(real.filter(function(m) { return m.phaseIndex === 1; }).map(function(m) { return String(m.id); }));
  var planned = plan.matches.filter(function(m) { return m && !m.isBye && !m.isSitOut; });
  return ids.size === real.length && real.some(function(m) { return m.phaseIndex === 0; }) &&
    finalIds.size > 0 && planned.length === finalIds.size &&
    new Set(planned.map(function(m) { return String(m.id); })).size === finalIds.size &&
    planned.every(function(m) { return finalIds.has(String(m.id)); });
}

// t         — doc do torneio
// placares  — { comPlacar, primeiro, ultimo } (ms ou null), computado dos jogos físicos
// agoraMs   — instante da varredura
// → { acao, dueAt, motivo }
//   acao: 'nada' | 'avisar' | 'encerrar' | 'foraDaVitrine'
function computeAbandon(t, placares, agoraMs) {
  var nada = { acao: 'nada', dueAt: null, motivo: '' };
  if (!t) return nada;
  if (placares && placares.conclusaoComprovada) return { acao:'nada', dueAt:null, motivo:'conclusão exige apuração de títulos' };
  if (t.status === 'finished') return nada;                       // já encerrado
  // LIGA/PONTOS CORRIDOS NUNCA: é temporada contínua — passa semanas sem jogo por desenho, e
  // já tem expiração própria (ligaSeasonMonths). Encerrar Liga por ociosidade seria bug.
  if (ehLiga(t)) return { acao: 'nada', dueAt: null, motivo: 'liga' };
  if (t.isSandbox === true) return { acao: 'nada', dueAt: null, motivo: 'sandbox' };

  var p = placares || {};
  var comPlacar = p.comPlacar || 0;

  // ── NUNCA JOGOU: nada pra encerrar. Só para de ocupar a vitrine. ──
  if (comPlacar === 0) {
    var nasceu = msDe(t.createdAt) || msDe(t.updatedAt);
    if (nasceu && (agoraMs - nasceu) >= SEM_JOGO_SUMICO) {
      return { acao: 'foraDaVitrine', dueAt: nasceu + SEM_JOGO_SUMICO,
               motivo: temChave(t) ? 'sorteado e nenhum placar lançado' : 'nunca saiu do papel' };
    }
    return nada;
  }

  // ── JOGOU E PAROU ──
  var ultimo = p.ultimo || null;
  if (!ultimo) return nada;                                        // sem quando, sem prazo
  var fim = fimDoTorneioMs(t);
  var dueAt, motivo;
  if (fim && fim < agoraMs) {
    // A data de término é a palavra do PRÓPRIO organizador sobre quando acabaria. Placar
    // lançado depois dela conta: o torneio esticou, o relógio recomeça do último jogo.
    dueAt = Math.max(fim, ultimo) + FOLGA_APOS_FIM;
    motivo = 'data de término passou';
  } else if (fim) {
    return nada;                                                   // ainda dentro do prazo dele
  } else {
    var janela = Math.max(0, ultimo - (p.primeiro || ultimo));
    dueAt = ultimo + Math.max(OCIOSO_MINIMO, FATOR_JANELA * janela);
    motivo = 'sem data de término e parado desde o último placar';
  }

  if (agoraMs >= dueAt) return { acao: 'encerrar', dueAt: dueAt, motivo: motivo };
  if (agoraMs >= dueAt - AVISO_ANTES) return { acao: 'avisar', dueAt: dueAt, motivo: motivo };
  return { acao: 'nada', dueAt: dueAt, motivo: motivo };
}

// Texto do aviso de 48h. Diz A COISA QUE RESOLVE (preencher as datas), não só o problema.
function mensagemAviso(nome, dueAtMs) {
  var d = new Date(dueAtMs - 3 * 3600 * 1000);   // BRT
  var dia = String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0');
  return 'O torneio "' + (nome || 'seu torneio') + '" está sem placar novo há um tempo e será ' +
         'encerrado automaticamente em ' + dia + '. Se ele ainda está rolando, é só preencher ' +
         'as datas de início e término que ele continua ativo.';
}

function mensagemEncerrado(nome) {
  return 'O torneio "' + (nome || 'seu torneio') + '" foi encerrado automaticamente por ' +
         'inatividade. A classificação NÃO foi fechada — se ainda houver jogos a fazer, ' +
         'reabra o torneio informando as datas e conclua normalmente.';
}

module.exports = {
  DIA: DIA, FOLGA_APOS_FIM: FOLGA_APOS_FIM, OCIOSO_MINIMO: OCIOSO_MINIMO,
  FATOR_JANELA: FATOR_JANELA, AVISO_ANTES: AVISO_ANTES, SEM_JOGO_SUMICO: SEM_JOGO_SUMICO,
  msDe: msDe, ehLiga: ehLiga, temChave: temChave, fimDoTorneioMs: fimDoTorneioMs,
  computeAbandon: computeAbandon, conclusaoComprovada: conclusaoComprovada,
  mensagemAviso: mensagemAviso, mensagemEncerrado: mensagemEncerrado
};
