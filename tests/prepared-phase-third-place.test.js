const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../js/views/bracket.js'), 'utf8');
const start = source.indexOf('  function preparedPhaseHtml() {');
const end = source.indexOf('  // Banner: W.O.', start);
const helperStart = source.indexOf('function _phaseOperationalCategoriesForPreview(');
const helperEnd = source.indexOf('// ─── Construtor de Fases:', helperStart);
assert(start >= 0 && end > start && helperStart >= 0 && helperEnd > helperStart);
const helper = source.slice(helperStart, helperEnd);
const render = new Function('t', 'window', helper + source.slice(start, end) + '\nreturn preparedPhaseHtml();');
const prefix = 'phase-1-b-';
const semi1 = {id:prefix+'R1-P1', category:'Categoria B', phaseIndex:1, round:1,
  p1:'Dupla 1',p2:'TBD',p2GroupSource:'Grupo 2',nextMatchId:prefix+'R2-P1',nextSlot:'p1',
  loserNextMatchId:prefix+'3P',loserNextSlot:'p1'};
const semi2 = {id:prefix+'R1-P2',category:'Categoria B',phaseIndex:1,round:1,
  p1:'Dupla 3',p2:'Dupla 4',nextMatchId:prefix+'R2-P1',nextSlot:'p2',
  loserNextMatchId:prefix+'3P',loserNextSlot:'p2'};
const t = {currentPhaseIndex:0,phaseBracketPlanVersion:1,phaseBracketPlanV1:{phaseIndex:1,
  operationalAtByCategory:{},matches:[
    {id:'phase-1-a-R1-P1',category:'Categoria A',phaseIndex:1,round:1,p1:'Real A',p2:'Real B'},
    semi1,semi2,{id:prefix+'R2-P1',category:'Categoria B',phaseIndex:1,round:2,p1:'TBD',p2:'TBD'},
    {id:prefix+'3P',category:'Categoria B',phaseIndex:1,round:2,isThirdPlace:true,p1:'TBD',p2:'TBD'}
  ]},matches:[{id:'phase-1-a-R1-P1',category:'Categoria A',phaseIndex:1,winner:'Real A'},
    semi1,semi2,{id:prefix+'R2-P1',category:'Categoria B',phaseIndex:1,p1:'TBD',p2:'TBD'},
    {id:prefix+'3P',category:'Categoria B',phaseIndex:1,isThirdPlace:true,p1:'TBD',p2:'TBD'}]};
const html = render(t,{_safeHtml:String});
assert.match(html,/Categoria B/);
assert.doesNotMatch(html,/Categoria A/);
assert.match(html,/Semifinal/);
assert.match(html,/Final/);
assert.match(html,/3º lugar/);
assert.match(html,/Vencedor do confronto R1-P1/);
assert.match(html,/Perdedor do confronto R1-P1/);
assert.match(html,/Grupo 2/);
assert.deepEqual(Array.from(new Function('t', helper+'return _phaseOperationalCategoriesForPreview(t,1);')(t)),
  ['Categoria A'], 'jogos TBD instalados antecipadamente não ativam a categoria');
t.matches=[];
t.phaseCategoryMaterialized={'Categoria A':{at:'2026-12-19T10:00:00Z'}};
assert.doesNotMatch(render(t,{_safeHtml:String}),/Categoria A/);
assert.match(render(t,{_safeHtml:String}),/Categoria B/);
console.log('✓ prévia mantém categorias pendentes, final e disputa de terceiro');
