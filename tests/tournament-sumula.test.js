'use strict';
// A súmula usa o fuso local do navegador; fixe o fuso do torneio de teste para
// que a paginação não mude entre o macOS do desenvolvedor e o runner em UTC.
process.env.TZ = 'America/Sao_Paulo';
const assert = require('assert');
const fs = require('fs');
const crypto = require('crypto');
require('../js/domain/group-alternation.js');
require('../js/views/tournament-sumula.js');
const sumulaSource = fs.readFileSync('js/views/tournament-sumula.js', 'utf8');
const officialSvg = fs.readFileSync('icons/logo-podium-print.svg');
assert(sumulaSource.includes(crypto.createHash('sha256').update(officialSvg).digest('hex')),
  'o vetor embutido declara o hash do SVG canônico do cabeçalho');
const detailSource = fs.readFileSync('js/views/tournaments.js', 'utf8');
assert(detailSource.includes("typeof window._downloadTournamentSumula === 'function' ?"),
  'organizador vê o botão Súmula no bloco de ações do torneio');
assert.strictEqual((detailSource.match(/📋 Súmulas<\/button>/g) || []).length, 3,
  'organizador encontra Súmulas nas ferramentas e árbitro nos estados com sorteio e encerrado');
assert(fs.readFileSync('js/views/bracket.js', 'utf8').includes("_downloadTournamentSumula('${_tIdSafe}', 'both')"),
  'a chave também oferece súmulas depois do sorteio');
assert(!detailSource.includes('📋 Súmula vertical</button>'), 'não mantém botão separado por orientação');
let warning = null;
globalThis._findTournamentById = () => ({ id:'sem-grade', name:'Sem grade', matches:[], arbitros:[{uid:'ref-1',status:'confirmed'}] });
globalThis._souOrganizador = () => false;
globalThis.AppStore = { currentUser:{uid:'ref-1'} };
globalThis.showNotification = (...args) => { warning = args; };
globalThis._downloadTournamentSumula('sem-grade');
assert.deepStrictEqual(warning, ['Súmula indisponível', 'Não há jogos ou chave disponíveis.', 'warning'],
  'árbitro confirmado acessa a súmula; sem grade recebe aviso e nenhum PDF');
warning = null;
globalThis.AppStore.currentUser = {uid:'outsider'};
globalThis._downloadTournamentSumula('sem-grade');
assert.strictEqual(warning, null, 'conta fora da escala não acessa a súmula');
delete globalThis._findTournamentById;
delete globalThis._souOrganizador;
delete globalThis.showNotification;
delete globalThis.AppStore;
const core = globalThis.ScoreplaceSumula;
const ledgerNames = page => {
  const commands=page.commands, start=commands.findIndex(c=>c.includes('ASSINATURAS DOS ATLETAS'));
  return commands.slice(start+1).filter(c=>c.includes('/F1 6.1 Tf')&&c.includes(' Tm ('))
    .map(c=>c.match(/Tm \((.*)\) Tj ET$/)?.[1]).filter(Boolean);
};
const quartetSumula={phases:[{classification:{structure:'groups',partnerRotation:'groups'}}]};
const quartetGames=[{id:'quartet-1',isMonarch:true,phaseIndex:0,category:'Categoria A',monarchGroup:2,
  scheduledGroupLabel:'C2',groupName:'Grupo C',scheduledAt:'2026-12-19T09:00:00-03:00',
  court:'Quadra 4',p1:'A / B',p2:'C / D'}];
assert.strictEqual(core.collect(quartetSumula,quartetGames).matches[0].groupLabel,'Grupo 3',
  'súmula usa a numeração da categoria antes do código técnico');
assert.strictEqual(core.collect({...quartetSumula,superEight:true},quartetGames).matches[0].groupLabel,'C2',
  'súmula do Super 8 preserva o rótulo próprio');
assert.strictEqual(globalThis._documentGenerationStamp(new Date('2026-11-27T15:04:05Z')),
  'Gerado em 27/11/2026 às 12:04:05 (Brasília)');
const officialModel = core.collect({ id:'camis-test', name:'CAMIS', camisOfficialGroups:{
  'Fem Diamante':[['Ana', 'Bia', 'Clara', 'Dora']],
  'Fem Ouro':[['Eva', 'Flávia', 'Gabi', 'Helena']]
} }, []);
assert.strictEqual(officialModel.groupStandings.length, 2);
for (const orientation of ['landscape','portrait']) {
  const stamped = core.stampPages(core.makePages(officialModel, { orientation }), new Date('2026-11-27T15:04:05Z'));
  assert(stamped.length > 0 && stamped.every(page => page.commands.join('\n').includes('(Gerado em 27/11/2026')),
    'todas as folhas da súmula recebem data e hora em ' + orientation);
}
assert(core.stampPages(core.makeAttendancePages(officialModel), new Date('2026-11-27T15:04:05Z'))
  .every(page => page.commands.join('\n').includes('(Gerado em 27/11/2026')),
  'a lista de presença também recebe a chancela');
for (const orientation of ['landscape','portrait']) {
  const page = core.makePages(officialModel, { orientation }).find(item =>
    item.commands.some(command => command.includes('CLASSIFICA')));
  assert(page, 'súmula tem classificação dos grupos em ' + orientation);
  const content = page.commands.join('\n');
  for (const label of ['(POSI', '(ATLETA)', '(VIT', '(DERROTAS)', '(SALDO)', '(Ana)', '(Fl', '(Helena)'])
    assert(content.includes(label), 'coluna ou atleta ausente: ' + label);
}
const at = (day, hour) => new Date(day + 'T' + hour + ':00-03:00').toISOString();
const rightSidePage = core.makePages(core.collect({name:'Súmula',sport:'Beach Tennis',
  scoring:{type:'sets',setsToWin:1,gamesPerSet:7}}, [{id:'right-side',scheduledGameNumber:1,
  scheduledAt:at('2026-11-27','09:00'),court:'Quadra 1',
  p1:'Ana / Bia',p2:'Neyller Montoni / Angélica Alves da Silva'}]))[0];
const rightNameX = label => {
  const line = rightSidePage.commands.find(command => command.includes(label));
  assert(line, 'nome da direita ausente da súmula: ' + label);
  return Number(line.match(/1 0 0 1 ([\d.]+) [\d.]+ Tm/)[1]);
};
const upperEdge = rightNameX('(Neyller Montoni)') + 69.7593;
const lowerEdge = rightNameX('(Ang\\351lica Alves da Silva)') + 103.8996;
assert(Math.abs(upperEdge - lowerEdge) < 0.1 && upperEdge <= 818,
  'os dois nomes da equipe da direita terminam alinhados dentro da borda');
const rightSidePortrait=core.makePages(core.collect({name:'Súmula',sport:'Beach Tennis',
  scoring:{type:'sets',setsToWin:1,gamesPerSet:7}}, [{id:'right-side',scheduledGameNumber:1,
  scheduledAt:at('2026-11-27','09:00'),court:'Quadra 1',
  p1:'Ana / Bia',p2:'Neyller Montoni / Angélica Alves da Silva'}]),{orientation:'portrait'})[0];
const endpoints=page=>page.commands.filter(command=>/ l S$/.test(command))
  .map(command=>Number(command.match(/ m ([\d.]+) [\d.]+ l S$/)?.[1])).filter(Number.isFinite);
assert(endpoints(rightSidePage).includes(819)&&endpoints(rightSidePortrait).includes(574),
  'jogos e controle manual usam a mesma borda direita em paisagem e retrato');
const superEight = { name:'Super 8', superEight:true, sport:'Beach Tennis', scoring:{type:'sets',setsToWin:1,gamesPerSet:6} };
const superEightGames = Array.from({length:14}, (_, i) => ({
  id:'super8-' + (i + 1), scheduledGameNumber:i + 1,
  scheduledAt:at('2026-11-21', String(9 + Math.floor(i / 2)).padStart(2, '0') + ':00'),
  court:'Quadra ' + (i % 2 + 1), round:Math.floor(i / 2) + 1,
  p1:'Jogador 01 / Jogador 02', p2:'Jogador 03 / Jogador 04'
}));
const superEightModel = core.collect(superEight, superEightGames);
assert.strictEqual(superEightModel.matches.length, 14, 'Super 8 leva todos os 14 confrontos à súmula');
assert.deepStrictEqual(superEightModel.days, ['2026-11-21']);
const assignedModel=core.collect(superEight,superEightGames.map(m=>({...m,scheduledGroupLabel:'B1'})));
assert(core.makePages(assignedModel)[0].commands.join(' ').includes('(B1)'));
const superEightPages = core.makePages(superEightModel);
assert(superEightPages.length >= 2, 'Super 8 gera páginas para as duas quadras');
assert(!superEightPages.slice(0, 2).some(page => page.commands.join('\n').includes('Sem categoria')),
  'súmula sem categoria não inventa esse rótulo');
assert(!superEightPages.some(page => page.commands.join('\n').includes('LISTA DE CHAMADA  |  Sem categoria')),
  'lista de chamada do Super 8 também omite a categoria inexistente');
const denseFast8=core.collect({...superEight,fmt2:{rotationCategoryRules:[
  {category:'Categoria de nome extenso 0',groupAlternation:true}
]}},Array.from({length:14},(_,i)=>({
  id:'dense-fast8-'+i,scheduledGameNumber:i+1,scheduledAt:at('2026-11-21','08:00'),court:'Quadra 1',
  scheduledGroupLabel:'Grupo '+(i+1),category:'Categoria de nome extenso '+i,
  p1:'Atleta '+i+'A / Parceira '+i+'A',p2:'Atleta '+i+'B / Parceira '+i+'B'
})));
const denseScorePages=core.makePages(denseFast8).filter(page=>page.commands.some(command=>
  command.includes('ASSINATURAS DOS ATLETAS')));
assert(denseScorePages.length>=2&&denseScorePages.every(page=>page.width===595),
  'Fast 8 denso em retrato divide os jogos quando necessário');
assert.strictEqual(denseScorePages.flatMap(ledgerNames).length,56,
  'a paginação densa preserva uma linha para cada atleta');
denseScorePages.forEach(page=>{
  const ledgerStart=page.commands.findIndex(command=>command.includes('ASSINATURAS DOS ATLETAS'));
  const ledgerY=page.commands.slice(ledgerStart+1).filter(command=>command.includes('/F1 6.1 Tf')&&command.includes(' Tm ('))
    .map(command=>Number(command.match(/ Tm ([\d.]+) Tm /)?.[1] || command.match(/ 1 0 0 1 [\d.]+ ([\d.]+) Tm /)?.[1]))
    .filter(Number.isFinite);
  const footer=page.commands.find(command=>command.includes('Fast 8 | Fila prevista'));
  const footerY=Number(footer.match(/ 1 0 0 1 [\d.]+ ([\d.]+) Tm /)[1]);
  assert(ledgerY.length>0&&Math.min(...ledgerY)>=footerY+25,
    'última linha do controle fica separada do rodapé nas folhas Fast 8');
});
const singleCategory = { name:'Categoria única', combinedCategories:['Fem Light'],
  sport:'Beach Tennis', scoring:{ type:'sets', setsToWin:1, gamesPerSet:6 } };
const singleCategoryPages = core.makePages(core.collect(singleCategory, [{ id:'single', scheduledGameNumber:1,
  scheduledAt:at('2026-11-21','09:00'), court:'Quadra 1', category:'Fem Light',
  p1:'Ana / Bia', p2:'Clara / Débora' }]));
assert(singleCategoryPages.length > 0, 'torneio de categoria única gera súmula');
assert(!singleCategoryPages.some(page => page.commands.join('\n').includes('Fem Light')),
  'torneio com uma categoria não mostra seu rótulo na súmula');
const t = { name:'NEON NIGHTMARE', sport:'Beach Tennis', scoring:{ type:'sets', setsToWin:1, gamesPerSet:6 },
  competitionTeams:[{ id:'team-1', name:'Venom' }, { id:'team-2', name:'Volt' }] };
const matches = [
  { id:'later', scheduledGameNumber:3, scheduledAt:at('2026-10-23','19:00'), court:'Quadra 5', category:'Fem Light', round:2,
    p1:'Ana Silva / Bia Costa', p2:'Clara Lima / Débora Reis', p1CompetitionTeamId:'team-1', p2CompetitionTeamId:'team-2',
    team1Uids:['a','b'], team2Uids:['c','d'] },
  { id:'first', scheduledGameNumber:1, scheduledAt:at('2026-10-22','18:00'), court:'Quadra 4', category:'Fem Light', round:1,
    p1:'Ana Silva / Bia Costa', p2:'Érica Souza / Fábio Ruiz', p1CompetitionTeamId:'team-1', p2CompetitionTeamId:'team-2',
    team1Uids:['a','b'], team2Uids:['e','f'] },
  { id:'other', scheduledGameNumber:2, scheduledAt:at('2026-10-22','18:00'), court:'Quadra 5', category:'Fem Light', round:1,
    p1:'Clara Lima / Débora Reis', p2:'Gabi / Helena', p1CompetitionTeamId:'team-2', p2CompetitionTeamId:'team-1' },
  { id:'bye', scheduledAt:at('2026-10-22','18:30'), court:'Quadra 5', p1:'A / B', p2:'BYE', isBye:true },
  { id:'unscheduled', p1:'A / B', p2:'C / D' }
];
const model = core.collect(t, [matches[0], matches[1], matches[2], matches[1], matches[3], matches[4]]);
assert.strictEqual(model.matches.length, 3, 'não repete espelho de partida nem inclui BYE nos jogos datados');
assert.strictEqual(model.undated.length, 1, 'jogo real sem data permanece disponível para impressão');
assert.strictEqual(core.collect(t, [{ id:'sem-quadra', scheduledAt:at('2026-10-22','20:00'),
  p1:'A / B', p2:'C / D' }]).matches.length, 1, 'jogo sem quadra prevista entra na súmula');
assert.deepStrictEqual(model.days, ['2026-10-22','2026-10-23']);
assert.deepStrictEqual(model.matches.map(m => m.number), [1,2,3], 'ordem por horário e quadra');
assert.strictEqual(model.matches[0].team1, 'Venom', 'time vem de ID explícito');
assert.deepStrictEqual(model.scoring, { slots:1, gamesPerSet:6, type:'sets' });
const firstDay = core.attendance(model, '2026-10-22');
assert.strictEqual(firstDay.length, 8, 'lista só quem joga no dia, uma vez por atleta');
assert.strictEqual(firstDay[0].name, 'Ana Silva');
assert.strictEqual(firstDay[0].partner, 'Bia Costa');
assert.strictEqual(firstDay[0].team, 'Venom');
assert.strictEqual(firstDay[0].opponents, 'Érica Souza / Fábio Ruiz');
const secondDay = core.attendance(model, '2026-10-23');
assert.strictEqual(secondDay.length, 4);
assert.strictEqual(secondDay[0].opponents, 'Érica Souza / Fábio Ruiz', 'oponentes são do primeiro jogo do torneio, não do dia');
const pages = core.makePages(model);
assert.strictEqual(pages.length, 6, 'súmulas por quadra seguidas de listas de chamada por categoria');
assert(pages.every(p => p.width === 842), 'súmula horizontal por padrão');
const portrait = core.makePages(model, { orientation:'portrait' });
assert.strictEqual(portrait.length, 6);
assert(portrait.slice(0,4).every(p => p.width === 595), 'súmula vertical disponível');
const bundle = core.zipFiles([
  { name:core.filename(model, 'landscape'), bytes:core.encodePdf(pages) },
  { name:core.filename(model, 'portrait'), bytes:core.encodePdf(portrait) },
]);
assert.strictEqual(Buffer.from(bundle).readUInt32LE(0), 0x04034b50, 'pacote tem cabeçalho ZIP');
assert.strictEqual(Buffer.from(bundle).readUInt16LE(bundle.length - 14), 2, 'pacote contém dois arquivos');
if (process.env.SP_SUMULA_ZIP_SAMPLE) fs.writeFileSync(process.env.SP_SUMULA_ZIP_SAMPLE, bundle);
assert.strictEqual(core.makePages(model, { attendance:true }).length, 8, 'lista de presença pode ser gerada à parte');
assert.strictEqual(core.makeAttendancePages(model).length, 2, 'presença tem arquivo próprio, sem duplicar súmulas');
const pdf = Buffer.from(core.encodePdf(pages));
assert(pdf.subarray(0, 8).toString('latin1').startsWith('%PDF-1.4'));
assert.strictEqual((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, pages.length);
assert(pdf.toString('latin1').includes('Venom'));
assert(pdf.toString('latin1').includes('P\\341gina'), 'acentos são codificados em WinAnsi');
assert(!pdf.toString('latin1').includes('DUPLA A'), 'não repete rótulos das duplas no cabeçalho');
assert(!pdf.toString('latin1').includes('Quadra real'), 'o campo se chama apenas Quadra');
assert(pdf.toString('latin1').includes('ASSINATURAS DOS ATLETAS'));
assert(pdf.toString('latin1').includes('1 set de 6 games'));
const firstCourtPage = pages.find(p => p.commands.join('\n').includes('(Quadra 4)'));
assert(firstCourtPage, 'a quadra prevista aparece abaixo da data e identifica a folha');
assert.strictEqual(firstCourtPage.commands.filter(s => s.includes('(Ana Silva)')).length, 2,
  'o nome aparece uma vez no jogo e uma vez para assinatura nesta página');
const mixed = core.collect(t, [
  { id:'late-court', scheduledGameNumber:20, scheduledAt:at('2026-10-22','19:00'), court:'Quadra 2', category:'Fem Power', p1:'Atleta Tardia / Parceira Tardia', p2:'Rival Tardia / Parceira Rival' },
  { id:'other-court', scheduledGameNumber:30, scheduledAt:at('2026-10-22','17:00'), court:'Quadra 10', category:'Masc Light', p1:'Atleta Outra / Parceira Outra', p2:'Rival Outra / Parceira Rival' },
  { id:'early-court', scheduledGameNumber:10, scheduledAt:at('2026-10-22','18:00'), court:'Quadra 2', category:'Fem Light', p1:'Atleta Inicial / Parceira Inicial', p2:'Rival Inicial / Parceira Rival' },
  { id:'no-court', scheduledGameNumber:40, scheduledAt:at('2026-10-22','16:00'), category:'', p1:'Atleta Sem Quadra / Parceira Sem Quadra', p2:'Rival Sem Quadra / Parceira Rival' },
  { id:'no-date', scheduledGameNumber:50, court:'Quadra 2', category:'Fem Light', p1:'Atleta Sem Data / Parceira Sem Data', p2:'Rival Sem Data / Parceira Rival' },
]);
assert.strictEqual(mixed.matches.length, 4, 'jogo sem data não entra na ordem datada');
assert.strictEqual(mixed.undated.length, 1);
for (const orientation of ['landscape','portrait']) {
  const sheets = core.makePages(mixed, { orientation });
  assert.strictEqual(sheets.length, 8, 'categorias mistas na mesma quadra compartilham folha; listas por categoria vêm ao final');
  const headings = sheets.slice(0,3).map(p => p.commands.join('\n').match(/\((Quadra [^)]*?)\)/)[1]);
  assert.deepStrictEqual(headings, ['Quadra 2','Quadra 10','Quadra a definir'],
    'quadras seguem ordem numérica e a quadra indefinida fica ao final');
  const court2 = sheets[0].commands.join('\n');
  assert(court2.indexOf('(Atleta Inicial)') < court2.indexOf('(Atleta Tardia)'),
    'jogos da quadra seguem o horário previsto, mesmo quando a entrada está fora de ordem');
  assert(court2.includes('Fem Light') && court2.includes('Fem Power'),
    'categorias diferentes são identificadas na mesma folha');
  assert(court2.includes('(Categorias: Fem Light, Fem Power)'),
    'categorias da folha ficam visíveis abaixo da data');
  const unknownCategory = sheets[2].commands.filter(s => s.includes('/F1 5.5 Tf') && /\((Sem|categoria)\)/.test(s));
  assert.strictEqual(unknownCategory.length, 2, 'categoria sem nome aparece em duas linhas legíveis');
  assert(unknownCategory[0].includes('(Sem)') && unknownCategory[1].includes('(categoria)'),
    'rótulo da categoria não é truncado na coluna estreita');
  assert(!sheets.slice(0,3).some(p => p.commands.join('\n').includes('Atleta Sem Data')),
    'jogo sem horário válido não é colocado em uma sequência datada inventada');
  assert(sheets[3].commands.join('\n').includes('Atleta Sem Data'),
    'jogo real sem data aparece na folha específica');
}
if (process.env.SP_SUMULA_SAMPLE) require('fs').writeFileSync(process.env.SP_SUMULA_SAMPLE, pdf);

const crowded = core.collect(t, Array.from({ length:24 }, (_, i) => ({
  id:'g'+i, scheduledGameNumber:i+1, scheduledAt:at('2026-10-22', String(18+Math.floor(i/4)).padStart(2,'0')+':00'),
  court:'Quadra 1', p1:'Atleta '+i+' / Parceiro '+i, p2:'Rival '+i+' / Parceira '+i
})));
for (const count of [13, 14]) {
  const court = core.collect(t, Array.from({ length:count }, (_, i) => ({
    id:'quadra-'+i, scheduledGameNumber:i+1, scheduledAt:at('2026-11-13', '08:00'),
    court:'Quadra 1', category:'Diamante',
    p1:'Atleta '+i+' / Parceira '+i, p2:'Rival '+i+' / Outra '+i
  })));
  const sheets = core.makePages(court);
  const scoreSheets=sheets.filter(p=>p.commands.join('\n').includes('(ASSINATURAS DOS ATLETAS'));
  assert(scoreSheets.length>1, count+' jogos com lista manual cabem sem ultrapassar o rodapé');
  const text = scoreSheets.map(p=>p.commands.join('\n')).join('\n');
  assert(text.includes('(Atleta '+(count-1)+')'), 'o último jogo permanece na folha');
  assert.strictEqual((text.match(/\(Rival \d+\)/g) || []).length, count*2,
    'todos os '+count+' jogos têm adversários na súmula');
  assert(text.includes('(VIT\\323RIAS)')&&text.includes('(SALDO GAMES)')&&text.includes('(ASSINATURA)'),
    'a lista manual oferece vitórias, saldo e assinatura');
}
for (const [count, expected] of [[15,[8,7]], [29,[10,10,9]]]) {
  const court = core.collect(t, Array.from({ length:count }, (_, i) => ({
    id:'balanced-'+i, scheduledGameNumber:i+1, scheduledAt:at('2026-11-13', '08:00'),
    court:'Quadra 1', category:'Diamante', p1:'Atleta '+i+' / Parceira '+i,
    p2:'Rival '+i+' / Outra '+i
  })));
  const sheets = core.makePages(court).filter(p => p.commands.join('\n').includes('ASSINATURAS DOS ATLETAS'));
  assert(sheets.length>=expected.length, count+' jogos da mesma quadra respeitam a área do placar manual');
  assert(sheets.every(page=>page.commands.join('\n').includes('(VIT\\323RIAS)')&&page.commands.join('\n').includes('(SALDO GAMES)')),
    'cada página de jogos traz o controle de vitórias e saldo');
}
const rotating = core.collect(t, [
  { id:'r1', scheduledGameNumber:1, scheduledAt:at('2026-11-13','08:00'), court:'Quadra 1', category:'Diamante',
    p1:'Ana Lima / Bia Costa', p2:'Cris Melo / Dora Luz', team1Uids:['ana','bia'], team2Uids:['cris','dora'] },
  { id:'r2', scheduledGameNumber:9, scheduledAt:at('2026-11-13','08:20'), court:'Quadra 1', category:'Diamante',
    p1:'Ana Lima / Cris Melo', p2:'Bia Costa / Dora Luz', team1Uids:['ana','cris'], team2Uids:['bia','dora'] },
  { id:'r3', scheduledGameNumber:17, scheduledAt:at('2026-11-13','08:40'), court:'Quadra 1', category:'Diamante',
    p1:'Ana Lima / Dora Luz', p2:'Bia Costa / Cris Melo', team1Uids:['ana','dora'], team2Uids:['bia','cris'] },
]);
const rotatingScore=core.makePages(rotating)[0].commands.join('\n');
assert.strictEqual((rotatingScore.match(/\(Ana Lima\)/g)||[]).length,4,
  'atleta que aparece em três jogos tem uma única linha adicional no controle manual');
const controlStart=rotatingScore.indexOf('(ASSINATURAS DOS ATLETAS');
const controlNames=['Ana Lima','Bia Costa','Cris Melo','Dora Luz'].map(name=>rotatingScore.indexOf('('+name+')',controlStart));
assert(controlNames.every((position,index)=>position>=0&&(!index||position>controlNames[index-1])),
  'controle manual exibe cada atleta uma vez e em ordem alfabética');
const call = core.callList(rotating);
assert.strictEqual(call.length, 1);
assert.deepStrictEqual(call[0].athletes.map(a => a.name), ['Ana Lima','Bia Costa','Cris Melo','Dora Luz']);
assert.deepStrictEqual(call[0].athletes[0].games.map(g => [g.number,g.partner,g.opponents,g.court,g.time]), [
  [1,'Bia Costa','Cris Melo / Dora Luz','Quadra 1','08:00'],
  [9,'Cris Melo','Bia Costa / Dora Luz','Quadra 1','08:20'],
  [17,'Dora Luz','Bia Costa / Cris Melo','Quadra 1','08:40']
]);
const firstCallPages=core.makeCallListPages(rotating);
const firstCallCommands=firstCallPages.flatMap(p=>p.commands);
for(const name of ['Ana Lima','Bia Costa','Cris Melo','Dora Luz'])
 assert.equal(firstCallCommands.filter(c=>c.includes(' Tf 1 0 0 1 23 ')&&c.includes('('+name+')')).length,1,'one athlete row: '+name);
assert(!firstCallCommands.some(c=>c.includes(' Tm (9) Tj')||c.includes(' Tm (17) Tj')),'later games do not repeat the athlete row');
assert(core.makePages(rotating).at(-1).commands.join('\n').includes('(LISTA DE CHAMADA  |  Folha 1/1)'),
  'uma categoria única é omitida na lista de chamada');
// Manual names with null account UIDs still produce one first-call row after seven rounds.
const manualRounds=Array.from({length:7},(_,i)=>({id:'manual-'+i,round:i+1,phaseIndex:0,scheduledGameNumber:1+i*2,
 court:'Quadra '+(i%2+1),category:'Categoria B',scheduledGroupLabel:'A',p1:'Ana Lima / Bia Costa',p2:'Cris Melo / Dora Luz',
 team1SlotIds:['manual:a','manual:b'],team2SlotIds:['manual:c','manual:d'],team1Uids:[null,null],team2Uids:[null,null]})).reverse();
const manualModel=core.collect(superEight,manualRounds),manualCalls=core.callList(manualModel);
assert.equal(manualCalls[0].athletes.length,4);
assert(manualCalls[0].athletes.every(a=>a.games.length===7 && a.games[0].number===1 && a.games[0].court==='Quadra 1'));
const manualCommands=core.makeCallListPages(manualModel).flatMap(p=>p.commands);
assert.equal(manualCommands.filter(c=>c.includes(' Tf 1 0 0 1 23 ')&&c.includes('(Ana Lima)')).length,1);
for(const label of ['A','B','C','D','E','F']) {
 const labeled=core.collect(superEight,superEightGames.map(m=>({...m,scheduledGroupLabel:label})));
 assert(labeled.matches.every(m=>m.groupLabel===label),'PDF retains saved label '+label);
 assert(core.makePages(labeled)[0].commands.join(' ').includes('('+label+')'));
}
if(process.env.SP_SUMULA_FIRST_CALL_SAMPLE)fs.writeFileSync(process.env.SP_SUMULA_FIRST_CALL_SAMPLE,core.encodePdf(core.makeCallListPages(manualModel)));
const incomplete = core.collect(t, [{ id:'incompleto', scheduledGameNumber:33,
  scheduledAt:at('2026-11-13','09:00'), category:'Ouro', p1:'Ana Lima / A definir', p2:'Bia Costa / Cris Melo' }]);
assert.deepStrictEqual(core.callList(incomplete)[0].skipped, [33],
  'jogo sem atleta definido é apontado na lista, sem atribuir adversário errado');
const homonyms = core.collect(t, [{ id:'homonimos', scheduledGameNumber:1,
  scheduledAt:at('2026-11-13','09:00'), category:'Ouro',
  p1:'Ana Lima / Ana Lima', p2:'Bia Costa / Cris Melo', team1Uids:['uid-1','uid-2'] }]);
assert.strictEqual(core.callList(homonyms)[0].athletes.filter(a => a.name === 'Ana Lima').length, 2,
  'pessoas distintas com o mesmo nome e UIDs diferentes não são fundidas');
assert.deepStrictEqual(ledgerNames(core.makePages(homonyms)[0]),
  ['Ana Lima','Ana Lima','Bia Costa','Cris Melo'], 'nomes iguais com UIDs diferentes mantêm duas linhas distintas');
const anonymousHomonyms=core.collect(t,[{id:'anon-homonyms',scheduledAt:at('2026-11-13','09:00'),
  p1:'Ana Lima / Ana Lima',p2:'Bia Costa / Cris Melo'}]);
assert.deepStrictEqual(ledgerNames(core.makePages(anonymousHomonyms)[0]),
  ['Ana Lima','Bia Costa','Cris Melo'], 'nomes sem UID coincidentes usam uma única linha');
const partialIdentity=core.collect(t,[
  {id:'uid-known',scheduledGameNumber:1,scheduledAt:at('2026-11-13','09:00'),court:'Quadra 1',
    p1:'Ana Lima / Bia Costa',p2:'Cris Melo / Dora Luz',team1Uids:['ana-uid','bia-uid']},
  {id:'uid-missing',scheduledGameNumber:2,scheduledAt:at('2026-11-13','09:20'),court:'Quadra 1',
    p1:'Ana Lima / Bia Costa',p2:'Cris Melo / Dora Luz'}
]);
assert.deepStrictEqual(ledgerNames(core.makePages(partialIdentity)[0]),
  ['Ana Lima','Bia Costa','Cris Melo','Dora Luz'], 'nome sem UID herda identidade quando há um único UID conhecido');
const shiftedUids=core.collect(t,[
  {id:'placeholder-uid',scheduledGameNumber:1,scheduledAt:at('2026-11-13','09:00'),court:'Quadra 1',
    p1:'A definir / Ana Lima',p2:'Bia Costa / Cris Melo',team1Uids:['placeholder-uid','ana-uid']},
  {id:'ana-uid-known',scheduledGameNumber:2,scheduledAt:at('2026-11-13','09:20'),court:'Quadra 1',
    p1:'Ana Lima / Bia Costa',p2:'Cris Melo / Dora Luz',team1Uids:['ana-uid','bia-uid']}
]);
assert.deepStrictEqual(ledgerNames(core.makePages(shiftedUids)[0]),
  ['Ana Lima','Bia Costa','Cris Melo','Dora Luz'], 'placeholders não deslocam a associação entre atleta e UID');
const mixedHomonyms=core.collect(t,[
  {id:'two-uid-known',scheduledGameNumber:1,scheduledAt:at('2026-11-13','09:00'),court:'Quadra 1',
    p1:'Ana Lima / Ana Lima',p2:'Bia Costa / Cris Melo',team1Uids:['ana-1','ana-2']},
  {id:'ambiguous-uid-missing',scheduledGameNumber:2,scheduledAt:at('2026-11-13','09:20'),court:'Quadra 1',
    p1:'Ana Lima / Bia Costa',p2:'Cris Melo / Dora Luz'}
]);
assert.strictEqual(ledgerNames(core.makePages(mixedHomonyms)[0]).filter(name=>name==='Ana Lima').length,3,
  'nome sem UID não é associado a uma de duas identidades homônimas por adivinhação');
assert.strictEqual(core.makePages(crowded).length, 8, '24 jogos são divididos para reservar espaço ao controle manual e às listas de chamada');
assert(core.makePages(crowded, { orientation:'portrait' }).length >= 7, 'vertical mantém espaço ao controle manual');
if (process.env.SP_SUMULA_CROWDED_SAMPLE) fs.writeFileSync(process.env.SP_SUMULA_CROWDED_SAMPLE,
  Buffer.from(core.encodePdf(core.makePages(crowded, { orientation:'portrait' }))));
const thirtySix = core.collect(t, Array.from({ length:36 }, (_, i) => ({
  id:'n'+i, scheduledGameNumber:i+1, scheduledAt:at(i<24?'2026-10-22':'2026-10-23',
    String(18+Math.floor((i%24)/4)).padStart(2,'0')+':00'),
  court:'Quadra '+(i%6+4), category:'Fem Light',
  p1:'Ana Silva / Bia Costa', p2:'Clara Lima / Débora Reis'
})));
assert.strictEqual(core.makePages(thirtySix).length, 13,
  '36 jogos preservam doze folhas de quadra; os mesmos quatro atletas precisam só de uma lista de primeira chamada');
const bestOfThree = core.collect({ ...t, scoring:{ type:'sets', setsToWin:2, gamesPerSet:6 } }, [matches[1]]);
assert.strictEqual(bestOfThree.scoring.slots, 3);
assert(core.makePages(bestOfThree)[0].commands.join('\n').includes('melhor de 3 sets'),
  'outros torneios acompanham a configuração de sets');
const scoreCommands = core.makePages(bestOfThree)[0].commands;
const scoreBoxes = scoreCommands.filter(s => /0\.3 G 0\.7 w .* re S$/.test(s)).slice(0, 2)
  .map(s => { const m = s.match(/ w ([\d.]+) [\d.]+ ([\d.]+) [\d.]+ re S$/); return { x:Number(m[1]), width:Number(m[2]) }; });
const scoreX = Number(scoreCommands.find(s => /\(x\) Tj ET$/.test(s)).match(/ Tm /) ?
  scoreCommands.find(s => /\(x\) Tj ET$/.test(s)).match(/ 1 0 0 1 ([\d.]+) [\d.]+ Tm /)[1] : NaN);
assert(scoreX > scoreBoxes[0].x + scoreBoxes[0].width && scoreX + 4 < scoreBoxes[1].x,
  'o x do placar não invade as caixas em melhor de três');
const portraitCommands = portrait[0].commands;
const rightNames = portraitCommands.filter(s => s.includes('/F2 8.5 Tf') &&
  (s.includes('rica Souza)') || s.includes('bio Ruiz)')));
assert.strictEqual(rightNames.length, 2, 'nomes da dupla à direita permanecem visíveis');
const rightPositions = rightNames.map(s => Number(s.match(/ 1 0 0 1 ([\d.]+) [\d.]+ Tm /)[1]));
assert(rightPositions[0] !== rightPositions[1], 'nomes com comprimentos diferentes alinham pelo limite direito');
const longNames = core.collect(t, Array.from({ length:12 }, (_, i) => ({
  id:'long-'+i, scheduledAt:at('2026-10-22', '18:00'), category:'Fem Light',
  p1:'Nome Muito Comprido Atleta '+i+' / Parceiro Muito Comprido '+i,
  p2:'Rival Muito Comprido Atleta '+i+' / Parceira Muito Comprida '+i
})));
const wrapped = core.makePages(longNames, { orientation:'portrait' })[0].commands.join('\n');
assert(wrapped.includes('(Nome Muito Comprido Atleta 0)'), 'nome longo cabe na linha com a largura ampliada dos jogos');
assert(!wrapped.includes('(Nome Muito Compr...)'), 'nome longo não termina prematuramente em reticências');
const landscapeWrap = core.makePages(core.collect(t, [{ id:'wrap', category:'Fem Light',
  scheduledAt:at('2026-10-22','18:00'),
  p1:'Maria Eduarda Corazza Pozzi dos Santos de Almeida / Gabriela De Aguiar Scigliano Pereira',
  p2:'Ana Silva / Bia Costa' }]))[0].commands.join('\n');
assert(landscapeWrap.includes('(Maria Eduarda Corazza Pozzi dos Santos de Almeida)'),
  'paisagem aproveita a largura ampliada para exibir o nome completo em uma linha');
assert(core.makePages(model)[0].commands.some(s => s.includes('/OfficialLogo Do')),
  'a súmula usa o logo oficial, sem redesenho manual');
assert(pdf.toString('latin1').includes('/Subtype /Form /FormType 1 /BBox [0 0 36 36]'),
  'PDF incorpora o SVG do cabeçalho como forma vetorial');
assert(!pdf.toString('latin1').includes('/Subtype /Image'),
  'o logo da súmula não é uma imagem rasterizada');
assert(!sumulaSource.includes('function podiumLogo') && !sumulaSource.includes('fillPolygon'),
  'não mantém estrela ou barras reconstruídas por coordenadas');
const tallyMarks = core.makePages(longNames).filter(p=>p.commands.some(s=>s.includes('ASSINATURAS DOS ATLETAS')))
  .flatMap(p=>p.commands).filter(s => / 6 8 re S$/.test(s));
assert.strictEqual(tallyMarks.length, 48*3,
  '48 atletas recebem três espaços de marcação de vitória na lista manual');
// O roteiro usa o mesmo motor da eliminatória, sem expor atletas cuja classificação
// ainda depende dos placares. Cada categoria tem sua própria chave até a final.
globalThis.window = globalThis;
require('../js/views/format2.js');
require('../js/views/phases-engine.js');
require('../js/views/tournaments-utils.js');
const phases = globalThis.FORMAT2.compileToPhases({ disputa:'dupla', grupos:1,
  classifAtiva:false, eliminatoria:{ ativa:true, openReiRainha:true,
    reiRainhaCut:2, formacao:'performance', linhas:1, dupla:false, terceiro:true } },
  { sport:'Beach Tennis' }).phases;
const makeGroups = (category, n) => Array.from({ length:n }, (_, i) => ({
  name:'Grupo '+String.fromCharCode(65+i)+({Diamante:1,Ouro:2,Prata:3}[category]), category,
  players:Array.from({ length:4 }, (_, j) => category+' Atleta '+i+'-'+j), matches:[]
}));
const camis = { name:'CAMIS', sport:'Beach Tennis', phases, currentPhaseIndex:0,
  combinedCategories:['Diamante','Ouro','Prata'],
  fmt2:{ tieResolution:'singles_then_draw', tieSinglesPoints:5, tieSinglesMargin:1 },
  groups:[...makeGroups('Diamante',8), ...makeGroups('Ouro',16), ...makeGroups('Prata',12)] };
const before = JSON.stringify(camis);
const plannedBefore = globalThis._tournamentGamesPlan(camis).totalPlanned;
const futureModel = core.collect(camis, []);
const shortGroupNames = JSON.parse(JSON.stringify(camis));
shortGroupNames.groups.filter(g => g.category === 'Diamante')
  .forEach((g, i) => { g.name = String.fromCharCode(65+i) + '1'; });
const shortGroupBracket = core.makePages(core.collect(shortGroupNames, []))
  .find(page => page.commands.some(command => command.includes('CHAVE ELIMINAT')));
assert(shortGroupBracket.commands.join('\n').includes('(A1)') &&
  !shortGroupBracket.commands.join('\n').includes('Classificados do Grupo A1'),
  'abaixo dos nomes aparece só a designação A1');
const originalGroupNames = JSON.parse(JSON.stringify(camis));
originalGroupNames.groups.forEach(g => {
  g.name = 'R1 Grupo ' + g.name.replace(/^Grupo\s+([A-Z])\d+$/, '$1');
});
const originalPages = core.makePages(core.collect(originalGroupNames, []));
const originalBracket = originalPages.find(page => page.commands.some(command => command.includes('CHAVE ELIMINAT')));
const originalText = originalBracket.commands.join('\n');
assert(originalText.includes('(A1)') && originalText.includes('(H1)') &&
  originalText.includes(String.raw`A1 \327 H1`) && !originalText.includes('R1 Grupo A'),
  'rótulo persistido R1 Grupo A vira A1 e os lados refletem o pareamento real');
for (const [category, suffix] of [['Ouro','2'], ['Prata','3']]) {
  const page = originalPages.find(candidate =>
    candidate.commands.some(command => command.includes('CHAVE ELIMINAT') && command.includes(category)));
  assert(page && page.commands.join('\n').includes('(A' + suffix + ')') &&
    !page.commands.join('\n').includes('R1 Grupo A'),
  'o número do grupo acompanha a categoria ' + category);
}
const reversedRoster = JSON.parse(JSON.stringify(camis));
reversedRoster.groups.forEach(group => { group.players.reverse(); });
const reversedFutureModel = core.collect(reversedRoster, []);
assert.strictEqual(JSON.stringify(camis), before, 'o roteiro não modifica torneio, fases nem grupos');
assert.deepStrictEqual(futureModel.future.categories.map(b => [b.category,b.matches.length]),
  [['Diamante',8],['Ouro',16],['Prata',14]], 'as três categorias têm chaves separadas');
const advanced = JSON.parse(JSON.stringify(camis));
advanced._phaseMaterialized = 0;
const advancedResult = globalThis._phasesEngine.materializeNextPhase(advanced, g =>
  g.players.map(name => ({name, displayName:name})), 'camis-advance');
assert.strictEqual(advancedResult.ok, true, 'o avanço real materializa as três categorias');
assert.strictEqual(advanced.matches.length, futureModel.future.categories.reduce((n, c) => n + c.matches.length, 0),
  'súmula e avanço real têm a mesma quantidade de jogos');
assert.strictEqual(new Set(advanced.matches.map(m => m.id)).size, advanced.matches.length,
  'os IDs dos jogos de categorias diferentes não colidem');
assert(advanced.matches.every(m => ['Diamante','Ouro','Prata'].includes(m.category)),
  'nenhuma partida perde a categoria');
const interleaved = JSON.parse(JSON.stringify(camis));
interleaved.politicaDaChave = 'bye';
interleaved.phases[1].politicaDaChave = 'bye';
interleaved.scheduleWindow = { interleavedPlan:{ schema:1 } };
const standingsFor = g => g.players.map((name, rank) => ({ name, displayName:name,
  uid:g.category + '-' + g.name + '-' + rank, gameDiff:4-rank }));
for (const [category, expectedMatches, expectedPairs] of [
  ['Diamante',8,8], ['Ouro',16,16], ['Prata',12,12]
]) {
  const res = globalThis._phasesEngine.materializeNextPhase(interleaved, standingsFor,
    'camis-' + category, { agoraIso:'2026-11-13T12:00:00Z' }, { category });
  assert.strictEqual(res.ok, true, category + ' avança sem esperar as demais categorias');
  const generated = interleaved.matches.filter(m => m.category === category && !m.isBye);
  assert.strictEqual(generated.length, expectedMatches,
    category + ' produz a quantidade de jogos da planilha com uma dupla por grupo');
  const teams = new Set(generated.flatMap(m => [m.team1Obj, m.team2Obj])
    .filter(team => team && team.fixedPair).map(team => team.displayName));
  assert.strictEqual(teams.size, expectedPairs, category + ' forma uma única dupla por grupo');
}
assert.strictEqual(interleaved.currentPhaseIndex, 1,
  'fase global só muda quando Diamante, Ouro e Prata estão materializadas');
assert.strictEqual(new Set(interleaved.matches.map(m => m.id)).size, 36,
  'as 36 partidas eliminatórias têm IDs distintos');
const uncategorizedGroup = JSON.parse(JSON.stringify(camis));
uncategorizedGroup._phaseMaterialized = 0;
delete uncategorizedGroup.groups[1].category;
const blockedAdvance = globalThis._phasesEngine.materializeNextPhase(uncategorizedGroup, g =>
  g.players.map(name => ({name, displayName:name})), 'camis-blocked');
assert.strictEqual(blockedAdvance.ok, false, 'grupo sem categoria bloqueia avanço');
assert.deepStrictEqual(uncategorizedGroup.matches, undefined, 'avanço bloqueado não cria jogos');
assert.strictEqual(uncategorizedGroup.currentPhaseIndex, 0, 'avanço bloqueado não muda fase');
assert.strictEqual(futureModel.tiebreakGroups.length, 36,
  'cada grupo Rei/Rainha tem reserva de desempate, sem criar partidas');
const withCourt = core.collect({...camis, groups:[{...camis.groups[0],
  matches:[{id:'abertura-diamante', category:'Diamante', court:'Quadra 1'}]}, ...camis.groups.slice(1)]}, []);
assert.strictEqual(withCourt.tiebreakGroups[0].court, 'Quadra 1',
  'o espaço livre informa a quadra do quarteto quando ela já foi definida');
const withPrelim = core.collect(camis, [{ id:'primeira-rodada', phaseIndex:0,
  scheduledGameNumber:1, scheduledAt:at('2026-11-13','08:00'), court:'Quadra 1',
  category:'Diamante', p1:'Ana / Bia', p2:'Cris / Dora' }]);
const orderedPages = core.makePages(withPrelim);
const scoreIndex = orderedPages.findIndex(page => page.commands.some(command => command.includes('ASSINATURAS DOS ATLETAS')));
const reserveIndex = orderedPages.findIndex(page => page.commands.some(command => command.includes('RESERVA PARA DESEMPATES')));
const bracketIndex = orderedPages.findIndex(page => page.commands.some(command => command.includes('CHAVE ELIMINAT')));
assert(scoreIndex >= 0 && scoreIndex < reserveIndex && reserveIndex < bracketIndex,
  'folha de desempate fica entre a fase de grupos e a eliminatória');
assert(orderedPages[scoreIndex].width > orderedPages[scoreIndex].height &&
  orderedPages[bracketIndex].width < orderedPages[bracketIndex].height,
  'jogos classificatórios mantêm paisagem enquanto a chave fica em retrato');
assert.strictEqual(globalThis._tournamentGamesPlan(camis).totalPlanned, plannedBefore,
  'o roteiro não altera o total operacional calculado antes para as fases');
for (const orientation of ['landscape','portrait']) {
  const pages = core.makePages(futureModel, { orientation });
  const futurePages = pages.filter(page => page.commands.some(command => command.includes('ROTEIRO DA')));
  const reversedFuturePages = core.makePages(reversedFutureModel, { orientation })
    .filter(page => page.commands.some(command => command.includes('ROTEIRO DA')));
  assert.deepStrictEqual(futurePages.map(page => page.commands),
    reversedFuturePages.map(page => page.commands),
    'o roteiro não atribui vagas pela ordem dos inscritos');
  const futureCommands = futurePages.flatMap(page => page.commands).join('\n');
  assert(futureCommands.includes('(A1)') && futureCommands.includes('(H1)') &&
    !futureCommands.includes('Classificados do Grupo'),
    'a primeira rodada mostra só o código dos dois grupos de origem');
  assert(futureCommands.includes('Vencedor de A1') && futureCommands.includes('___ x ___'),
    'semifinais indicam o vencedor do confronto de origem sob a linha');
  const printable = Buffer.from(core.encodePdf(pages)).toString('latin1');
  if (process.env.SP_SUMULA_FUTURE_SAMPLE && orientation === 'landscape')
    fs.writeFileSync(process.env.SP_SUMULA_FUTURE_SAMPLE, core.encodePdf(pages));
  assert(printable.includes('FINAL') && printable.includes(String.raw`3\272 LUGAR`),
    'súmula segue até a final e o terceiro lugar');
  assert(printable.includes('Desempate, se necess'), 'há linhas livres de desempate');
  assert(printable.includes(String.raw`Simples at\351 5 pontos`), 'a reserva acompanha a regra do CAMIS');
  assert(!printable.includes('Atleta 0-0'), 'nomes ainda não classificados não são inventados no PDF');
  const callPageCount = core.makeCallListPages(futureModel).length;
  const bracketPages = pages.filter(page => page.commands.some(command => command.includes('CHAVE ELIMINAT')));
  assert(pages.every(page => [page.width,page.height].sort((a,b) => a-b).join('x') === '595x842'),
    'todas as páginas da súmula usam papel A4');
  assert.strictEqual(bracketPages.length, 3, 'cada categoria tem uma única folha de chave');
  assert(bracketPages.every(page => page.width < page.height),
    'todas as folhas de chave ficam em pé, em qualquer pacote');
  assert(bracketPages.every(page => page.commands.join('\n').includes('Em cada rodada, anote apenas quem avan')),
    'o rodapé orienta o preenchimento do avanço');
  assert(bracketPages.every(page => page.commands.some(command => command.includes(' l S'))),
    'as colunas são ligadas por caminhos vetoriais');
  const reserves = pages.map((page, index) => ({ page, index })).filter(item =>
    item.page.commands.some(command => command.includes('RESERVA PARA DESEMPATES')));
  assert.strictEqual(reserves.length, 3, 'há uma folha de desempate por categoria');
  for (const category of ['Diamante','Ouro','Prata']) {
    const reserveIndex = reserves.find(item => item.page.commands.some(command => command.includes(category))).index;
    const bracketIndex = pages.findIndex(page => page.commands.some(command =>
      command.includes('CHAVE ELIMINAT') && command.includes(category)));
    assert(reserveIndex < bracketIndex, 'reserva de '+category+' antecede sua chave eliminatória');
  }
}
const oneReal = { id:'real-com-outro-prefixo', phaseIndex:1, categoryName:'Ouro', round:1,
  p1:'Dupla Alfa', p2:'Dupla Beta' };
const actualGroupMatch = core.collect({...camis, currentPhaseIndex:1}, [{
  id:'real-a1-h1', phaseIndex:1, category:'Diamante', round:1,
  p1:'Diamante Atleta 0-0 / Diamante Atleta 0-1',
  p2:'Diamante Atleta 7-0 / Diamante Atleta 7-1'
}]).undated[0];
assert.strictEqual(actualGroupMatch.source1, 'Grupo A1',
  'o jogo materializado conserva a origem da primeira dupla');
assert.strictEqual(actualGroupMatch.source2, 'Grupo H1',
  'o jogo materializado conserva a origem da segunda dupla');
const realized = core.collect({...camis, currentPhaseIndex:1}, [
  {id:'q1', phaseIndex:1, category:'Diamante', round:1, scheduledGameNumber:37,
    p1:'Tatiana Rossi DAmico / Fernanda Gomes', p2:'Joana Granato / Bianca Vicintin Abud',
    nextMatchId:'final', nextSlot:'p1'},
  {id:'q2', phaseIndex:1, category:'Diamante', round:1, scheduledGameNumber:38,
    p1:'Cris Spina / Luciana Campos', p2:'Flávia Fabbrocini Sanches / Fabrizia Frank',
    nextMatchId:'final', nextSlot:'p2'},
  {id:'final', phaseIndex:1, category:'Diamante', round:2, scheduledGameNumber:39,
    p1:'A definir', p2:'A definir'}
]);
const realizedBracket = core.makePages(realized, {orientation:'portrait'})
  .find(page => page.commands.some(command => command.includes('CHAVE ELIMINAT')));
assert(realizedBracket && realizedBracket.width === 595,
  'jogos eliminatórios materializados têm chave vertical');
assert(!core.makePages(realized).some(page => page.commands.some(command =>
  command.includes('ASSINATURAS DOS ATLETAS'))),
  'a folha da chave substitui as folhas individuais de jogos eliminatórios');
const realizedCommands = realizedBracket.commands.join('\n');
for (const athlete of ['Tatiana Rossi DAmico','Fernanda Gomes','Joana Granato',
  'Bianca Vicintin Abud','Cris Spina','Luciana Campos',String.raw`Fl\341via Fabbrocini Sanches`,'Fabrizia Frank'])
  assert(realizedCommands.includes(athlete), 'cada nome das duplas cabe na chave: ' + athlete);
assert(realizedCommands.includes('JOGO 37') && realizedCommands.includes('(FINAL)') &&
  realizedCommands.includes('CAMPE'), 'a chave liga o número real do jogo à final');
for(const orientation of ['landscape','portrait']) {
  const filled={...realized,undated:realized.undated.map(m=>m.id==='final'?{...m,p1:'Nome Finalista Um / Nome Finalista Dois',p2:'Nome Finalista Tres / Nome Finalista Quatro'}:m)};
  const pages=core.makePages(filled,{orientation});
  const sheet=pages.find(p=>p.commands.some(c=>c.includes('CHAVE ELIMINAT')));
  assert(!sheet.commands.some(c=>c.includes('Nome Finalista')),'final always leaves names blank for handwriting');
  const finalTitle=sheet.commands.findLastIndex(c=>c.includes(' Tm (FINAL) Tj'));
  const fields=sheet.commands.slice(finalTitle+1,finalTitle+5);
  assert.equal(fields.filter(c=>c.endsWith(' l S')).length,2,'two writing lines in final');
  assert.equal(fields.filter(c=>/14 14 re S$/.test(c)).length,2,'one empty score square per side in final');
  assert(!fields.some(c=>c.includes(' Tj ')),'no names, source labels or X in final fields');
  const semiTitle=sheet.commands.findIndex(c=>c.includes(' Tm (JOGO 37) Tj'));
  const semiFields=sheet.commands.slice(semiTitle+1,semiTitle+8);
  assert.equal(semiFields.filter(c=>c.includes(' Tm (X) Tj')).length,1,'only one X per semifinal');
  assert.equal(semiFields.filter(c=>/14 14 re S$/.test(c)).length,2);
  assert(semiFields.some(c=>c.includes('Tatiana Rossi DAmico / Fernanda Gomes')),'two partners share one line');
  if(process.env.SP_SUMULA_SIMPLE_FINAL_SAMPLE)fs.writeFileSync(process.env.SP_SUMULA_SIMPLE_FINAL_SAMPLE+'-'+orientation+'.pdf',core.encodePdf(pages));
}
const doubleBracket = {
  ...realized, future:null, pending:[], tiebreakGroups:[], groupStandings:[], days:[],
  matches:[
    { id:'main-1', phaseIndex:1, category:'Diamante', bracket:'main', round:1,
      number:1, p1:'A / B', p2:'C / D', nextMatchId:'main-final', nextSlot:'p1', elimination:true },
    { id:'main-final', phaseIndex:1, category:'Diamante', bracket:'main', round:2,
      number:2, p1:'A definir', p2:'A definir', elimination:true },
    { id:'lower-1', phaseIndex:1, category:'Diamante', bracket:'lower', round:1,
      number:3, p1:'E / F', p2:'G / H', nextMatchId:'lower-final', nextSlot:'p1', elimination:true },
    { id:'lower-final', phaseIndex:1, category:'Diamante', bracket:'lower', round:2,
      number:4, p1:'A definir', p2:'A definir', elimination:true }
  ], undated:[]
};
const doublePages = core.makePages(doubleBracket).filter(page =>
  page.commands.some(command => command.includes('CHAVE ELIMINAT')));
assert.strictEqual(doublePages.length, 1, 'chaves principal e inferior da mesma categoria dividem uma folha vertical');
assert(doublePages[0].commands.join('\n').includes('(MAIN)') &&
  doublePages[0].commands.join('\n').includes('(LOWER)'),
  'ambos os caminhos ficam identificados na folha');
const futureNonCamis = {
  ...doubleBracket, tournament:'Evento futuro', showCategories:true,
  matches:[], future:{ name:'Eliminatória', categories:[
    { category:'Feminino', bracket:'main', matches:[
      { id:'f-semi', round:1, p1:'A definir', p2:'A definir', nextMatchId:'f-final', nextSlot:'p1' },
      { id:'f-final', round:2, p1:'A definir', p2:'A definir' }
    ] },
    { category:'Masculino', bracket:'main', matches:[
      { id:'m-semi', round:1, p1:'A definir', p2:'A definir', nextMatchId:'m-final', nextSlot:'p1' },
      { id:'m-final', round:2, p1:'A definir', p2:'A definir' }
    ] }
  ] }
};
const futureNonCamisBrackets = core.makePages(futureNonCamis).filter(page =>
  page.commands.some(command => command.includes('CHAVE ELIMINAT')));
assert.strictEqual(futureNonCamisBrackets.length, 2,
  'torneio futuro sem dados CAMIS gera uma folha eliminatória por categoria');
assert(futureNonCamisBrackets.every(page => page.width < page.height &&
  page.commands.join('\n').includes('Em cada rodada, anote apenas quem avan')),
  'regra vertical e rodapé valem também para formatos futuros');
function largeFutureBracket(firstRoundGames) {
  const matches = [];
  for (let count=firstRoundGames, round=1; count>=1; count=count===1 ? 0 : Math.ceil(count/2), round++) {
    for (let i=0;i<count;i++) matches.push({ id:'r'+round+'-'+i, round,
      p1:round === 1 ? 'Atleta '+(i*4+1)+' / Atleta '+(i*4+2) : 'A definir',
      p2:round === 1 ? 'Atleta '+(i*4+3)+' / Atleta '+(i*4+4) : 'A definir',
      nextMatchId:count > 1 ? 'r'+(round+1)+'-'+Math.floor(i/2) : '',
      nextSlot:i%2 ? 'p2' : 'p1' });
  }
  return { ...futureNonCamis, showCategories:false,
    future:{ name:'Eliminatória', categories:[{ category:'Única', bracket:'main', matches }] } };
}
for (const count of [9,12,13]) {
  const pages = core.makePages(largeFutureBracket(count));
  assert(pages.length > 1 && pages.every(page => page.width === 595 && page.height === 842),
    'chave com '+count+' jogos iniciais se divide em A4');
  pages.forEach(page => page.commands.map(command =>
    /^0\.3 G 0\.7 w 18 [\d.]+ [\d.]+ ([\d.]+) re S$/.exec(command))
    .filter(Boolean).forEach(parts => assert(Number(parts[1]) >= 71.9,
      'cartões iniciais da chave com '+count+' jogos mantêm altura CAMIS Ouro')));
}
for (const count of [32,64]) {
  const pages = core.makePages(largeFutureBracket(count));
  assert.strictEqual(pages.length, count/8+1,
    'chave grande é repartida em subchaves A4 e uma folha final');
  assert(pages.every(page => page.width === 595 && page.height === 842),
    'chave grande usa somente A4 vertical');
  assert(!pages[0].commands.some(command => command.includes('(FINAL)')) &&
    pages[pages.length-1].commands.some(command => command.includes('(FINAL)')),
    'apenas a última folha identifica a final do torneio');
  let cardCount = 0;
  pages.forEach(page => {
    const byColumn = new Map();
    page.commands.map(command =>
      /^0\.3 G 0\.7 w ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re S$/.exec(command))
      .filter(Boolean).filter(parts=>Number(parts[3])>40 && Number(parts[4])>40).forEach(parts => {
        const x = Number(parts[1]);
        const card = { top:page.height-Number(parts[2])-Number(parts[4]),
          bottom:page.height-Number(parts[2]), height:Number(parts[4]) };
        if (!byColumn.has(x)) byColumn.set(x, []);
        byColumn.get(x).push(card);
        cardCount++;
      });
    byColumn.forEach(cards => {
      cards.sort((a,b) => a.top-b.top);
      assert(cards.every((card, i) => card.top >= 107 && card.bottom <= page.height-51 &&
        card.height >= (cards === byColumn.get(18) ? 71.9 : 49.9) &&
        (!i || card.top >= cards[i-1].bottom+4.9)),
      'a chave de '+count+' jogos mantém o tamanho dos cartões sem invadir o rodapé');
    });
  });
  assert.strictEqual(cardCount, count*2-1, 'cada jogo aparece uma única vez no conjunto de folhas');
}
const onlyFirstRound = core.collect({...camis, currentPhaseIndex:1},
  Array.from({ length:8 }, (_, i) => ({ id:'parcial-'+i, phaseIndex:1,
    category:'Diamante', round:1, scheduledGameNumber:40+i,
    p1:'Dupla '+i+' / Parceira '+i, p2:'Rival '+i+' / Outra '+i })));
const partialBrackets = core.makePages(onlyFirstRound).filter(page =>
  page.commands.some(command => command.includes('CHAVE ELIMINAT')));
assert.strictEqual(partialBrackets.length, 1,
  'oito jogos materializados da primeira rodada cabem em uma folha vertical');
assert(partialBrackets.every(page => page.width === 595 && page.height === 842 &&
  !page.commands.join('\n').includes(' · FINAL')),
  'folhas parciais preservam A4 e não anunciam finais inexistentes');
if (process.env.SP_SUMULA_REAL_SAMPLE)
  fs.writeFileSync(process.env.SP_SUMULA_REAL_SAMPLE, core.encodePdf([realizedBracket]));
const partialModel = core.collect(camis, [oneReal]);
assert(!partialModel.future.categories.some(b => b.category === 'Ouro'),
  'um jogo real suprime toda a projeção da sua categoria, sem duplicar confrontos');
assert.strictEqual(partialModel.undated.length, 1, 'jogo real sem horário ganha folha própria');
assert(partialModel.pending.some(s => s.includes('Ouro:')), 'materialização parcial fica explícita');
const noId = { phaseIndex:1, category:'Ouro', p1:'A', p2:'B', round:1 };
assert.strictEqual(core.collect(camis, [noId,{...noId}]).undated.length, 1,
  'espelhos sem ID, hora e quadra são deduplicados pela chave composta');
const unknownCategory = core.collect(camis, [{ phaseIndex:1, p1:'A', p2:'B' }]);
assert.strictEqual(unknownCategory.future.categories.length, 0,
  'jogo real sem categoria não deixa projetar nenhuma chave em torneio multicategoria');
assert(unknownCategory.pending.some(s => s.includes('sem categoria')));
console.log('✅ Súmula por quadra e lista de chamada');

// Only a court change in the immediately following Super8 round earns a hint.
{
  const tournament={name:'Oito',courtNames:['Quadra 1','Quadra 2'],phases:[{kind:'classification',classification:{partnerRotation:'groups',rotationCategoryRules:[{category:'C',groupFormation:{mode:'size',value:8}}]}}],scheduleWindow:{interleavedPlan:{groupAssignments:[{phaseIndex:0,category:'C',groupNumber:1,label:'C1',courts:[1,2]}]}}};
  const game=(id,round,court,a,b)=>({id,round,court,phaseIndex:0,category:'C',groupIdx:0,scheduledGroupLabel:'C1',scheduledAt:at('2026-11-21','09:00'),p1:a.join(' / '),p2:b.join(' / '),team1SlotIds:a.map(n=>'manual:'+n),team2SlotIds:b.map(n=>'manual:'+n),team1Uids:[null,null],team2Uids:[null,null]});
  const games=[game('a',1,'Quadra 1',['Ana','Bia'],['Clara','Dora']),game('b',1,'Quadra 2',['Eva','Fabi'],['Gabi','Helo']),game('c',2,'Quadra 1',['Ana','Eva'],['Clara','Gabi']),game('d',2,'Quadra 2',['Bia','Fabi'],['Dora','Helo'])];
  const model=core.collect(tournament,games),first=model.matches.find(m=>m.id==='a');
  assert.deepStrictEqual(first.nextCourts1,['','Q2']);assert.deepStrictEqual(first.nextCourts2,['','Q2']);
  assert.deepStrictEqual(model.matches.find(m=>m.id==='d').nextCourts1,['','']);
  const fastConfig=structuredClone(tournament);fastConfig.phases[0].classification.rotationCategoryRules[0].groupAlternation=true;
  const fast=core.collect(fastConfig,games);
  if(process.env.SP_SUMULA_FAST8_SAMPLE)fs.writeFileSync(process.env.SP_SUMULA_FAST8_SAMPLE,core.encodePdf(core.makePages(fast)));
  assert(Buffer.from(core.encodePdf(core.makePages(fast))).toString('latin1').includes(String.raw`Grupo C1 \267 C`),'Fast 8 imprime grupo e categoria mesmo com uma categoria única');
  assert(fast.matches.every(m=>m.court && m.time),'Fast 8 mantém a quadra e o horário previstos na súmula');
  assert(fast.matches.every(m=>!m.nextCourts1 && !m.nextCourts2),'alternado não imprime próxima quadra nos nomes');
  const fastPages=core.makePages(fast);
  assert(fastPages[0].commands.join('\n').includes('Quadra 1'),'primeira folha identifica a quadra 1');
  assert(fastPages[1].commands.join('\n').includes('Quadra 2'),'segunda folha identifica a quadra 2');

  for(const orientation of ['landscape','portrait']) {
    const pages=core.makePages(model,{orientation});
    const commands=pages.flatMap(p=>p.commands).join('\n');
    assert(commands.includes('Bia \\(Q2\\)'),'left label follows name');
    assert(commands.includes('\\(Q2\\) Dora'),'right label precedes name');
    if(process.env.SP_SUMULA_NEXT_COURT_SAMPLE)fs.writeFileSync(process.env.SP_SUMULA_NEXT_COURT_SAMPLE+'-'+orientation+'.pdf',core.encodePdf(pages));
  }
  const missing=core.collect(tournament,[games[0],{...games[3],round:3}]);
  assert.deepStrictEqual(missing.matches[0].nextCourts1,['',''],'never skip a missing round');
  const duplicate=core.collect(tournament,games.concat({...games[3],id:'ambiguous'}));
  assert.equal(duplicate.matches[0].nextCourts1[1],'','ambiguous next match is omitted');
  const noStructure=core.collect({...tournament,phases:[]},games);
  assert.equal(noStructure.matches[0].nextCourts1,undefined);
  const sameCourt=core.collect(tournament,games.map(m=>({...m,court:'Quadra 1'})));
  assert(sameCourt.matches.every(m=>!m.nextCourts1?.some(Boolean)&&!m.nextCourts2?.some(Boolean)));
}

{
 const cfg={courtNames:['Quadra 1','Quadra 2'],phases:[{kind:'classification',classification:{partnerRotation:'groups',rotationCategoryRules:[{category:'C',groupFormation:{mode:'size',value:8}}]}}],scheduleWindow:{interleavedPlan:{groupAssignments:[{phaseIndex:0,category:'C',label:'C1',groupNumber:1,courts:[1,2]}]}}};
 const a={id:'uid-a',phaseIndex:0,category:'C',scheduledGroupLabel:'C1',round:1,court:'Quadra 1',p1:'Ana / Bia',p2:'Clara / Dora',team1Uids:['a','b'],team2Uids:['c','d']};
 const b={...a,id:'uid-b',round:2,court:'Quadra 2',p1:'Clara / Ana',p2:'Dora / Bia',team1Uids:['c','a'],team2Uids:['d','b']};
 const model=core.collect(cfg,[a,b]);
 assert.deepStrictEqual(model.undated.find(m=>m.id==='uid-a').nextCourts1,['Q2','Q2'],'linked accounts also resolve across side/partner changes');
 const noId=core.collect(cfg,[{...a,team1Uids:[null,null],team2Uids:[null,null]},{...b,team1Uids:[null,null],team2Uids:[null,null]}]);
 assert(noId.undated.every(m=>!m.nextCourts1?.some(Boolean)),'unresolved names do not guess next courts');
}

// Ordem das categorias é configurada, independente do nome comercial ou do grupo.
{
 const B='Retinol · Categoria B',C='Colágeno · Categoria C';
 const config={name:'Categorias fictícias',combinedCategories:[C,B],categoryDefinitions:[{label:B},{label:C}],courtNames:['Quadra 1','Quadra 3']};
 const fixture=[{id:'order-c',category:C,scheduledGroupLabel:'C',scheduledGameNumber:3,court:'Quadra 3',scheduledAt:at('2026-11-29','08:00'),p1:'Cora / Dora',p2:'Eva / Fabi'},
  {id:'order-b',category:B,scheduledGroupLabel:'A',scheduledGameNumber:1,court:'Quadra 1',scheduledAt:at('2026-11-29','08:00'),p1:'Zara / Ana',p2:'Bia / Clara'}];
 const model=core.collect(config,fixture),calls=core.callList(model);
 assert.deepStrictEqual(calls.map(b=>b.category),[B,C]);
 assert.deepStrictEqual(calls[0].athletes.map(a=>a.name),['Ana','Bia','Clara','Zara']);
 assert(calls[0].athletes.every(a=>a.games[0].number===1));
 const pages=core.makeCallListPages(model);
 assert(pages[0].commands.join(' ').includes('Retinol'));assert(pages[1].commands.join(' ').includes('Col'));
 const combined=core.collect({...config,categoryDefinitions:[],combinedCategories:[B,C,B]},fixture);
 assert.deepStrictEqual(core.callList(combined).map(b=>b.category),[B,C]);assert.deepStrictEqual(combined.categoryOrder,[B,C]);
 const varied=core.collect(config,fixture.map(m=>({...m,category:m.category===B?'retinol   · categoria b':'COLAGENO · CATEGORIA C'})));
 assert(core.callList(varied)[0].category.startsWith('retinol'));
 const extra=core.collect(config,[...fixture,{...fixture[0],id:'unknown-z',category:'Zulu extra'},
  {...fixture[0],id:'unknown-a',category:'Alfa extra',p1:'A definir',p2:'Ana / Bia'}]);
 assert.deepStrictEqual(core.callList(extra).map(b=>b.category),[B,C,'Alfa extra','Zulu extra']);
 assert(core.callList(extra)[2].skipped.length===1);
 const fallback={...model};delete fallback.categoryOrder;assert.deepStrictEqual(core.callList(fallback).map(b=>b.category),[C,B]);
 const undated=core.collect(config,fixture.map(m=>({...m,scheduledAt:undefined})));
 assert.deepStrictEqual(undated.undated.map(m=>m.category),[B,C]);
 if(process.env.SP_SUMULA_CATEGORIES_SAMPLE)fs.writeFileSync(process.env.SP_SUMULA_CATEGORIES_SAMPLE,core.encodePdf(pages));
 console.log('✓ PDF: categorias na ordem configurada, grupos independentes, fallback estável e primeiro jogo preservado');
}

// Origem impressa acompanha a vaga canônica, mesmo com ordem e slots trocados.
const sourceModel={...realized,matches:[],undated:[],tiebreakGroups:[],groupStandings:[],future:{source:'official-plan',categories:[{category:'Retinol',matches:[
 {id:'s1',round:1,source1:'D',source2:'A',nextMatchId:'f',nextSlot:'p2'},
 {id:'s2',round:1,source1:'B',source2:'C',nextMatchId:'f',nextSlot:'p1'},
 {id:'f',round:2}
]}]}};
for(const orientation of ['portrait','landscape']){
 const pages=core.makePages(sourceModel,{orientation});
 const sheet=pages.find(p=>p.commands.some(c=>c.includes('ROTEIRO DA')));
 const commands=sheet.commands;
 for(const group of ['D','A','B','C']){
  const label=commands.findIndex(c=>c.includes('(Vencedor do Grupo '+group+')'));
  assert(label>=0,'origem oficial de '+group+' fica explícita');
  const line=commands[label-2],score=commands[label-1];
  assert(line.endsWith(' l S')&&/14 14 re S$/.test(score),'origem imediatamente sob a linha e o placar da mesma vaga');
  const lineY=Number(line.match(/ ([\d.]+) m /)[1]);
  const labelY=Number(commands[label].match(/ ([\d.]+) Tm /)[1]);
  assert(Math.abs(lineY-labelY-6)<.02,'legenda 6 pontos abaixo da linha');
 }
 const first=commands.findIndex(c=>c.includes('(Vencedor do Grupo D)'));
 assert(commands[first+3].includes('Vencedor do Grupo A'),'o mesmo jogo mantém D contra A');
 const final=commands.findLastIndex(c=>c.includes(' Tm (FINAL) Tj'));
 assert.equal(commands.slice(final+1,final+5).filter(c=>c.endsWith(' l S')).length,2);
 assert(!commands.slice(final+1,final+5).some(c=>c.includes(' Tj ')),'final permanece sem origens nem nomes');
 if(process.env.SP_SUMULA_ORIGIN_SAMPLE)fs.writeFileSync(process.env.SP_SUMULA_ORIGIN_SAMPLE.replace('.pdf','-'+orientation+'.pdf'),core.encodePdf(pages));
 const ambiguous=JSON.parse(JSON.stringify(sourceModel));ambiguous.future.source='geometry';ambiguous.future.categories[0].matches[0].source1='A2';
 const literal=core.makePages(ambiguous,{orientation}).flatMap(p=>p.commands).join('\n');
 assert(literal.includes('(A2)')&&!literal.includes('Vencedor do Grupo A2'),'código ambíguo nunca vira vencedor inventado');
}

const longOrigin=JSON.parse(JSON.stringify(sourceModel));
longOrigin.future.categories[0].matches[0].source1='Grupo Retinol Feminino Intermediario Principal';
for(const orientation of ['portrait','landscape']) {
 const pages=core.makePages(longOrigin,{orientation});
 const labels=pages.flatMap(p=>p.commands).filter(c=>/\/F1 (?:5|5\.5) Tf/.test(c));
 assert(labels.some(c=>c.includes('Vencedor do Grupo Retinol')),'origem longa preserva identificação sem reticências');
 assert(labels.some(c=>c.includes('Principal')),'a segunda linha mantém o final da origem');
 assert(!labels.some(c=>c.includes('...')),'legendas nunca cortam a identidade');
}
const impossible=JSON.parse(JSON.stringify(sourceModel));impossible.future.categories[0].matches[0].source1='W'.repeat(600);
assert.throws(()=>core.makePages(impossible),/origem da semifinal é extensa/,'limite físico gera erro explícito, nunca origem cortada');
const manyOrigins=JSON.parse(JSON.stringify(sourceModel));manyOrigins.future.categories[0].matches=[];
for(let round=1,count=32;count>=1;round++,count/=2)for(let i=0;i<count;i++)manyOrigins.future.categories[0].matches.push({
 id:'round'+round+'-'+i,round,source1:'A'+i,source2:'B'+i,
 ...(count>1?{nextMatchId:'round'+(round+1)+'-'+Math.floor(i/2),nextSlot:i%2?'p2':'p1'}:{})
});
for(const orientation of ['portrait','landscape']){
 const pages=core.makePages(manyOrigins,{orientation});
 assert(pages.length>1,'chave grande mantém paginação');
 assert(pages.flatMap(p=>p.commands).some(c=>c.includes('Vencedor')),'continuações preservam origem da semifinal');
 for(const page of pages)for(const command of page.commands){
  const text=command.match(/ ([\d.-]+) ([\d.-]+) Tm /);
  if(text)assert(Number(text[1])>=0&&Number(text[1])<=page.width&&Number(text[2])>=0&&Number(text[2])<=page.height,'texto dentro da página A4');
 }
}
