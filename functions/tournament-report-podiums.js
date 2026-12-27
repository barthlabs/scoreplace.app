'use strict';
const {slotUids} = require('./match-roster');

const nameKey = name => typeof name === 'string'
  ? name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR')
  : '';
const namesOf = value => typeof value === 'string' ? value.split(/\s*\/\s*/) : [];
const label = value => typeof value === 'string' ? value.trim() : '';
const thirdPlace = match => match.isThirdPlace === true || match.bracket === 'thirdplace';
const slotLabel = (match, side) => match[side === 1 ? 'p1' : 'p2'];
const bothSides = [1, 2];

function indexParticipants(participants) {
  const byName = new Map(), byUid = new Map();
  function add(index, key, person) {
    if (!key) return;
    index.set(key, index.has(key) ? null : person);
  }
  for (const person of participants || []) {
    if (!person || typeof person !== 'object') continue;
    const name = person.displayName || person.name;
    if (!nameKey(name) || /^(tbd|bye)$/i.test(name.trim())) continue;
    add(byName, nameKey(name), person);
    add(byUid, person.uid, person);
  }
  return {byName, byUid};
}

function lineup(match, side, roster) {
  const stored = namesOf(slotLabel(match, side));
  const uids = slotUids(match, side === 1 ? 'p1' : 'p2');
  const people = uids.length === stored.length && uids.length
    ? uids.map(uid => roster.byUid.get(uid))
    : stored.map(name => roster.byName.get(nameKey(name)));
  if (!people.length || people.length > 4 || people.some((person, index) =>
    !person || nameKey(person.displayName || person.name) !== nameKey(stored[index]))) return null;
  // O legado pode ter UID parcial. Nenhum UID informado pode contradizer os inscritos.
  if (uids.some(uid => !people.some(person => person.uid === uid))) return null;
  return people;
}

function scoreSide(match) {
  let a = match.setsWonP1, b = match.setsWonP2;
  if (!(Number.isFinite(a) && Number.isFinite(b))) {
    const sets = match.sets;
    if (Array.isArray(sets) && sets.length) {
      if (!sets.every(s => Number.isFinite(s?.gamesP1) && Number.isFinite(s?.gamesP2))) return 0;
      a = sets.filter(s => s.gamesP1 > s.gamesP2).length;
      b = sets.filter(s => s.gamesP2 > s.gamesP1).length;
    } else {
      a = match.scoreP1; b = match.scoreP2;
    }
  }
  return Number.isFinite(a) && Number.isFinite(b) && a !== b ? (a > b ? 1 : 2) : 0;
}

function resolvedMatch(match, roster) {
  if (!match?.winner || match.pendingResult || match.isBye || match.isSitOut || match.draw) return null;
  const teams = bothSides.map(side => lineup(match, side, roster));
  if (teams.some(team => !team)) return null;
  const people = teams.flat();
  const identities = people.map(person => person.uid ? 'uid:'+person.uid
    : person.manualParticipantId ? 'manual:'+person.manualParticipantId : person);
  if (new Set(identities).size !== identities.length) return null;
  const explicitUids = match.winnerUids?.length ? match.winnerUids : match.winnerUid ? [match.winnerUid] : [];
  const namedSide = bothSides.filter(side => nameKey(slotLabel(match, side)) === nameKey(match.winner));
  const byUid = explicitUids.length ? bothSides.filter(side => explicitUids.every(uid =>
    teams[side - 1].some(person => person.uid === uid))) : [];
  const token = match.winner === 'p1' ? 1 : match.winner === 'p2' ? 2 : 0;
  const explicit = token || (byUid.length === 1 ? byUid[0] : 0);
  if (explicitUids.length && (byUid.length !== 1 || byUid[0] !== explicit)) return null;
  const score = scoreSide(match);
  const side = explicit || namedSide[0];
  if (!side || (namedSide.length && (namedSide.length !== 1 || namedSide[0] !== side))) return null;
  if (match.wo ? !explicit : score !== side) return null;
  return {winner:teams[side - 1], loser:teams[2 - side]};
}

function matchesAward(award, result) {
  const names = result.winner.map(person => nameKey(person.displayName || person.name));
  const awardNames = namesOf(award.winnerName).map(nameKey);
  const awardIds = award.winnerUids?.length ? award.winnerUids : award.winnerId ? [award.winnerId] : [];
  return awardNames.length > 0 && awardNames.every(name => names.includes(name)) &&
    awardIds.every(id => result.winner.some(person => person.uid === id || person.id === id));
}

const phase = match => Number(match.phaseIndex || 0);
const category = match => label(match.category);
const tier = match => label(match.tierLabel);
function lineKey(match) {
  return JSON.stringify([phase(match),category(match),label(match.bracket) || 'main',tier(match)]);
}

function signature(match) {
  return JSON.stringify([lineKey(match), thirdPlace(match), match.winner, match.winnerUids, match.winnerUid,
    match.p1, match.p2, slotUids(match,'p1'), slotUids(match,'p2'), scoreSide(match),
    !!match.pendingResult, !!match.isBye, !!match.isSitOut, !!match.draw, !!match.wo,
    match.seriesRootId, match.seriesGameNumber, match.seriesBestOf, match.nextMatchId]);
}

function certifiedSeries(match, result, published, roster) {
  if (!(match.seriesRootId || Number(match.seriesGameNumber) > 1 || Number(match.seriesBestOf) > 1)) return true;
  const root = String(match.seriesRootId || match.id);
  const bestOf = Number(match.seriesBestOf);
  if (!Number.isSafeInteger(bestOf) || bestOf < 3 || bestOf % 2 !== 1) return false;
  const needed = Math.floor(bestOf / 2) + 1;
  const series = [...published.values()].filter(game => game &&
    String(game.seriesRootId || game.id) === root && lineKey(game) === lineKey(match))
    .sort((a,b) => Number(a.seriesGameNumber || 1) - Number(b.seriesGameNumber || 1));
  if (series.length > bestOf || series.at(-1) !== match) return false;
  let won = 0, lost = 0;
  for (const [index,game] of series.entries()) {
    if (Number(game.seriesGameNumber || 1) !== index+1 || won >= needed || lost >= needed) return false;
    const gameResult = resolvedMatch(game,roster);
    if (!gameResult) return false;
    const sameTeam = (one,two) => one.length === two.length && one.every(person => two.includes(person));
    if (sameTeam(gameResult.winner,result.winner) && sameTeam(gameResult.loser,result.loser)) won++;
    else if (sameTeam(gameResult.winner,result.loser) && sameTeam(gameResult.loser,result.winner)) lost++;
    else return false;
  }
  return won === needed;
}

function projectPodiums(tournament, matches) {
  if (tournament.status !== 'finished' || tournament.isSandbox || tournament.testModeEnabled ||
      !(tournament.rulesContractVersion >= 2) || !Array.isArray(tournament.titleAwards)) return [];
  const roster = indexParticipants(tournament.participants);
  const byId = new Map();
  for (const match of matches) {
    if (!match?.id) continue;
    const id = String(match.id), current = byId.get(id);
    if (!byId.has(id)) byId.set(id, match);
    else if (!current || signature(current) !== signature(match)) byId.set(id,null);
  }
  const sections = new Map();
  for (const award of tournament.titleAwards) {
    if (!award || !['category','overall','line'].includes(award.scope)) continue;
    const match = award.sourceMatchId ? byId.get(String(award.sourceMatchId)) : null;
    if (award.sourceMatchId) {
      if (!match || thirdPlace(match) || match.nextMatchId) continue;
      const result = resolvedMatch(match,roster);
      if (!result || !matchesAward(award,result) || !certifiedSeries(match,result,byId,roster)) continue;
      const key = 'final:' + lineKey(match);
      const previous = sections.get(key);
      if (previous === null || (previous && previous.match.id !== match.id)) {
        sections.set(key,null);
      } else {
        sections.set(key,{match, heading:category(match) || label(award.label) || 'Classificação geral',
          tier:tier(match), positions:[[1,result.winner],[2,result.loser]]});
      }
    } else if (Number.isInteger(award.rank) && award.rank >= 1 && award.rank <= 3) {
      const ids = award.winnerUids?.length ? award.winnerUids : award.winnerId ? [award.winnerId] : [];
      const people = ids.map(uid => roster.byUid.get(uid));
      if (!people.length || people.some(person => !person) || !matchesAward(award,{winner:people})) continue;
      const heading = label(award.label) || 'Classificação geral';
      const key = 'ranking:' + JSON.stringify([award.scope,heading]);
      const section = sections.get(key) || {heading,tier:'',positions:[]};
      const existing = section.positions.find(row => row[0] === award.rank);
      if (existing) existing[1] = [...new Set([...existing[1], ...people])];
      else section.positions.push([award.rank,people]);
      sections.set(key,section);
    }
  }
  const valid = [...sections.values()].filter(Boolean);
  const awardMatchIds = new Set(tournament.titleAwards.filter(award=>award?.sourceMatchId)
    .map(award=>String(award.sourceMatchId)));
  const awardMatches = matches.filter(match=>match && awardMatchIds.has(String(match.id)) && !thirdPlace(match));
  for (const section of valid.filter(row => row.match)) {
    const final = section.match;
    const sameCategory = awardMatches.filter(match => category(match) === category(final) && phase(match) === phase(final));
    const bronzes = [...byId.values()].filter(match => {
      if (!match || !thirdPlace(match) || category(match) !== category(final) || phase(match) !== phase(final)) return false;
      const bronzeTier = tier(match);
      const possibleFinals = bronzeTier ? sameCategory.filter(candidate => tier(candidate) === bronzeTier) : sameCategory;
      const lines = new Set(possibleFinals.map(lineKey));
      return lines.size === 1 && lines.has(lineKey(final));
    });
    if (bronzes.length !== 1) continue;
    const bronze = resolvedMatch(bronzes[0],roster);
    if (bronze && certifiedSeries(bronzes[0],bronze,byId,roster) && bronze.winner.every(person => section.positions.every(([,people]) => !people.includes(person)))) {
      section.positions.push([3,bronze.winner]);
    }
  }
  return valid.sort((a,b) => a.heading.localeCompare(b.heading,'pt-BR') || a.tier.localeCompare(b.tier,'pt-BR'))
    .slice(0,100).map(({heading,tier,positions}) => ({
      category:heading.slice(0,100), tier:tier.slice(0,100),
      positions:positions.sort((a,b) => a[0]-b[0]).map(([rank,people]) => ({
        rank, names:people.slice(0,4).map(person => (person.displayName || person.name).trim().slice(0,100))
      }))
    }));
}

module.exports = {projectPodiums};
