'use strict';

const { canonical } = require('./operation-receipt-core');
const { digest } = require('./tournament-contingency-session');

const LIMIT = 4 * 1024 * 1024;
const ROOT_FIELDS = `id name creatorUid organizerUid status sport format startDate endDate venue
  courtCount courtNames courtOrder currentPhaseIndex currentStage drawVisibility drawSelectionDone
  tournamentStarted gameTypes teamSize resultEntry woScope woDefaultGames
  drawMode superEight superEightDrawMode isPublic membersOnly organizerOnly drawManual rotationRounds
  partnerRotation monarchAdvanceToElim gruposCount gruposClassified phase1Name rankingPrimary
  tiebreakers rulesContractVersion rosterRev combinedCategories skillCategories memberUids activeFormat
  thirdPlaceEnabled rotationSeries externalOfficialDraw`.split(/\s+/);
const PARTICIPANT_FIELDS = `uid manualParticipantId displayName name categoryId categories category
  enrollSeq isPlaceholder p1Name p2Name p1Uid p2Uid p1ManualId p2ManualId p1Seq p2Seq pairingKey
  competitionPairId participantKey registrationId seed`.split(/\s+/);
const MATCH_FIELDS = `id phaseIndex round roundIndex groupName category bracket p1 p2 p1Uid p2Uid
  p1ManualId p2ManualId team1 team2 team1Uids team2Uids team1SlotIds team2SlotIds
  scoreP1 scoreP2 winner winnerUid winnerUids draw fixedSet isBye isSitOut isMonarch
  resultAt startedAt court courtCalledAt scheduledAt sequence wo woAbsent woAbsentSide
  courtClockBaseAt setsWonP1 setsWonP2 nextMatchId nextMatchSlot stage status matchNumber monarchGroup
  tieId setIndex ordinal isThirdPlace isFinal isTieBreak scheduledGameNumber officialGameNumber
  _gameNum scheduledCourt groupIdx rotationSeries monarchTimingMode tbP1 tbP2 approvedAt playerUids`.split(/\s+/);
const GROUP_FIELDS = 'id name round roundIndex category phaseIndex groupIdx format status players playersUids playersSlotIds'.split(' ');
const PHASE_FIELDS = 'name format kind rounds startDate endDate'.split(' ');
const SCORING_FIELDS = `type sets games setsToWin gamesPerSet tiebreak superTiebreak noAd
  pointsToWin winBy preset countingType deuceRule fixedSetGames tiebreakEnabled tiebreakAt
  tiebreakPoints superTieBreakPoints tieRule customRulesVersion twoPointAdvantage
  setTwoPointAdvantage allowDecidingTieBreak decidingSetType decidingSetPoints`.split(/\s+/);
const SIDE_FIELDS = ['uid','manualParticipantId','p1Uid','p2Uid','p1ManualId','p2ManualId',
  'displayName','name','p1Name','p2Name','id','fixedPairId'];
const SET_FIELDS = ['gamesP1','gamesP2','superTiebreak','fixedSet'];
const MAPS = ['checkedIn','checkedInConfirmed','absent'];

function scalar(value) {
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value));
}

function pick(value, fields) {
  const out = {};
  for (const field of fields) {
    const item = value?.[field];
    if (scalar(item) || (Array.isArray(item) && item.every(scalar))) out[field] = item;
  }
  return out;
}

function array(value, project) {
  return Array.isArray(value) ? value.filter(item => item && typeof item === 'object').map(project) : [];
}

function set(value) {
  return { ...pick(value,SET_FIELDS),
    ...(value.tiebreak ? {tiebreak:pick(value.tiebreak,['pointsP1','pointsP2','p1','p2'])} : {}) };
}

function player(value) {
  return pick(value,PARTICIPANT_FIELDS);
}

function match(value) {
  const out = pick(value,MATCH_FIELDS);
  if (Array.isArray(value.sets)) out.sets = array(value.sets,set);
  for (const side of ['team1Obj','team2Obj']) {
    if (value[side]) out[side] = { ...pick(value[side],SIDE_FIELDS), participants:array(value[side].participants,player) };
  }
  if (value.pendingResult) {
    out.pendingResult = { ...pick(value.pendingResult,['proposedBy','scoreP1','scoreP2','winner','draw',
      'tbP1','tbP2','isTiebreakEntry','setsWonP1','setsWonP2','kind','useSets']),
      ...(Array.isArray(value.pendingResult.sets) ? { sets:array(value.pendingResult.sets,set) } : {}) };
  }
  return out;
}

function group(value) {
  const out = pick(value,GROUP_FIELDS);
  if (Array.isArray(value.matches)) out.matches = array(value.matches,match);
  if (Array.isArray(value.games)) out.games = array(value.games,match);
  if (Array.isArray(value.groups)) out.groups = array(value.groups,group);
  if (Array.isArray(value.rounds)) out.rounds = array(value.rounds,round =>
    Array.isArray(round) ? {matches:array(round,match)} : group(round));
  if (Array.isArray(value.monarchGroups)) out.monarchGroups = array(value.monarchGroups,group);
  if (Array.isArray(value.jogos)) out.jogos = array(value.jogos,match);
  return out;
}

function byPhase(value) {
  if (Array.isArray(value)) return array(value,group);
  return Object.fromEntries(Object.entries(value || {}).filter(([key]) => /^\d{1,4}$/.test(key))
    .map(([key, item]) => [key, Array.isArray(item) ? array(item,group) : group(item)]));
}

function courtMap(state,key) {
  return Object.fromEntries(Object.entries(state?.[key] || {}).filter(([id,value]) =>
    /^(?!(?:__proto__|constructor|prototype)$)[A-Za-z0-9:_-]{1,180}$/.test(id) && typeof value === 'string'));
}

function project(t,courtState) {
  const dto = {
    ...pick(t,ROOT_FIELDS),
    scoring:pick(t.scoring,SCORING_FIELDS),
    _offlineCourt: {released:courtMap(courtState,'released'),blockCourt:courtMap(courtState,'blockCourt')},
    participants:array(t.participants,player),
    placeholderReservations:array(t.placeholderReservations,player),
    standbyParticipants:array(t.standbyParticipants,player),
    waitlist:array(t.waitlist,player),
    matches:array(t.matches,match),
    groups:array(t.groups,group),
    rounds:array(t.rounds,group),
    phases:array(t.phases,phase => ({ ...pick(phase,PHASE_FIELDS), scoring:pick(phase.scoring,SCORING_FIELDS) }))
  };
  if (Array.isArray(t.rodadas)) dto.rodadas = array(t.rodadas,round =>
    Array.isArray(round) ? {matches:array(round,match)} : group(round));
  if (t.phaseRounds) dto.phaseRounds = byPhase(t.phaseRounds);
  if (t.phaseGroups) dto.phaseGroups = byPhase(t.phaseGroups);
  if (t.thirdPlaceMatch) dto.thirdPlaceMatch = match(t.thirdPlaceMatch);
  for (const key of MAPS) {
    dto[key] = Object.fromEntries(Object.entries(t[key] || {}).filter(([id,value]) =>
      /^(?!(?:__proto__|constructor|prototype)$)[A-Za-z0-9:_-]{1,180}$/.test(id) && scalar(value)));
  }
  return dto;
}

function build(t,courtState) {
  const tournament = canonical(project(t,courtState));
  const serialized = JSON.stringify(tournament);
  if (Buffer.byteLength(serialized) > LIMIT) {
    const error = new Error('A chave é grande demais para preparar o Modo Quadra neste aparelho.');
    error.code = 'package-too-large';
    throw error;
  }
  return { tournament, baseVersion:digest(serialized) };
}

module.exports = { build };
