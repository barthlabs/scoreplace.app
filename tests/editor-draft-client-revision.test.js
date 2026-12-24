'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../js/views/create-tournament.js'), 'utf8');
const start = source.indexOf('async function _saveIncompleteEditorDraft(issue, hint, target) {');
const end = source.indexOf('\n        if (_formatReadinessIssue || _saveReadinessIssue) {', start);
assert.ok(start > 0 && end > start, 'localiza o save usado no editor');
const helper = source.slice(start, end);
const loadedFields = {
  name:'Antes', courtOrder:[2, 1], rigorRequire:true,
  scheduleWindow:{days:[{day:'2026-12-19',startTime:'09:00',endTime:'22:00'}],
    categoryCourts:[{category:'A',day:'2026-12-19',courts:[1,2]}],
    categoryOpenings:[{category:'A',day:'2026-12-19',startTime:'09:00',courts:[1]}]}
};
let storedRevision = 'rev-0', serial = 0;
const calls = [];
const draftState = {tournamentId:'tour-test', revision:'rev-0', loadedDraft:{revision:'rev-0',fields:loadedFields},
  scheduleWindow:loadedFields.scheduleWindow};
const window = {
  _tournamentEditDraftState:draftState,
  _getCreateFormCategoryData:() => ({}),
  _safeHtml:s => s,
  AppStore:{tournaments:[], _saveToCache:() => {}},
  _callCF:async (_name, payload) => {
    calls.push(payload);
    if (payload.expectedRevision !== storedRevision) throw new Error('ABORTED');
    storedRevision = 'rev-' + (++serial);
    return {data:{draft:{revision:storedRevision,fields:payload.fields,fmt2:payload.fmt2}}};
  }
};
const document = {getElementById:() => null};
const alerts = [];
const notifications = [];
const tourData = {name:'Depois'}; // _readEstimatedGameHours() não produziu scheduleWindow
const save = new Function('window','document','showAlertDialog','showNotification','editId','tourData','_f2cfg',
  helper + '\nreturn _saveIncompleteEditorDraft;')(window, document, (...args) => alerts.push(args),(...args)=>notifications.push(args),
  'tour-test', tourData, {classifAtiva:false});
(async () => {
  const newTournamentSave = new Function('window','document','showAlertDialog','showNotification','editId','tourData','_f2cfg',
    helper + '\nreturn _saveIncompleteEditorDraft;')(window,document,(...args)=>alerts.push(args),(...args)=>notifications.push(args),null,tourData,{classifAtiva:false});
  await newTournamentSave('schedule_incomplete','Defina o horário inicial');
  assert.equal(calls.length,0,'torneio novo incompleto não grava documento');
  await save('group_cross_incomplete','Ajuste os grupos');
  await save('group_cross_incomplete','Ajuste os grupos');
  assert.deepEqual(calls.map(x => x.expectedRevision), ['rev-0','rev-1']);
  assert.equal(draftState.revision, 'rev-2');
  assert.deepEqual(calls[1].fields.courtOrder, [2,1]);
  assert.deepEqual(calls[1].fields.scheduleWindow.categoryCourts, loadedFields.scheduleWindow.categoryCourts);
  assert.deepEqual(calls[1].fields.scheduleWindow.categoryOpenings, loadedFields.scheduleWindow.categoryOpenings);
  assert.equal(calls[1].fields.name, 'Depois');
  assert.equal(alerts.length, 1);
  assert.deepEqual(notifications.map(item=>item[0]),['Alterações salvas','Alterações salvas']);
  assert.match(source, /_clearEditorDraftRevision\s*=\s*_promoteDraftState\.revision/);
  await assert.rejects(() => window._callCF('saveTournamentEditorDraft',
    {expectedRevision:null, fields:{}, fmt2:{}}), /ABORTED/);
  await assert.rejects(() => window._callCF('saveTournamentEditorDraft',
    {expectedRevision:'rev-0', fields:{}, fmt2:{}}), /ABORTED/);
  console.log('✓ rascunho do editor: saves repetidos usam revisão confirmada e preservam agenda');
})().catch(error => { console.error(error); process.exitCode=1; });
