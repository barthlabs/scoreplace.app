'use strict';
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), assert=require('node:assert/strict'), ts=require('typescript');
const root=path.resolve(__dirname,'..');
const sourcePath=path.join(root,'src/domain/notification-score.ts');
const src=fs.readFileSync(sourcePath,'utf8');
const program=ts.createProgram([sourcePath],{
 target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.None,strict:true,noEmit:true,skipLibCheck:true,ignoreDeprecations:'6.0'});
const diagnostics=ts.getPreEmitDiagnostics(program);
if(diagnostics.length) throw Error(ts.formatDiagnosticsWithColorAndContext(diagnostics,{
 getCurrentDirectory:()=>root,getCanonicalFileName:f=>f,getNewLine:()=> '\n'}));
const compiled=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.None,ignoreDeprecations:'6.0'},reportDiagnostics:true});
assert.equal(compiled.diagnostics.length,0);
const renderer=require('../js/domain/notification-score.js');
const js=fs.readFileSync(path.join(root,'prototypes/scoreplace-2027/legacy-placar.js'),'utf8');
const safe=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
const cases=[
 {p1:'Ana / Bia',p2:'Cris / Duda',sets:[{p1:6,p2:4}],winner:'p1'},
 {p1:'Nome bastante comprido para testar / Bia',p2:'Cris',sets:[{p1:6,p2:6},{p1:10,p2:8,superTiebreak:true}]},
 {p1:'<Ana> / Bia',p2:'Cris & Duda',sets:[{p1:null,p2:3,label:'Set 1'}]},
 {p1:'Ana',p2:'Bia',sets:[]}
];
let side=1;
const reference=vm.runInNewContext(js+'\n_scoreboardHtml',{window:{_safeHtml:safe},_notifWinnerSide:()=>side});
const values=[null,undefined,0,1,6,10,'7','', '—'];
for(let i=0;i<150;i++){
 const a=values[i%values.length],b=values[(i*7+3)%values.length];
 cases.push({p1:i%3?'Ana / Bia':'<Nome longo & sobrenome> / C',p2:'Duda / Eva',
  sets:[{p1:a,p2:b},{p1:b,p2:a,superTiebreak:true}]});
}
for(side of [1,2,null]) for(const b of cases){
 assert.equal(renderer.renderScoreboard(b,safe,()=>side),reference({scoreboard:b}));
}
console.log(JSON.stringify({scope:'Paridade de HTML em fixtures sintéticas; não mede desempenho do app.',cases:cases.length,winningSides:3,
  legacyBytes:Buffer.byteLength(js),typescriptBytes:Buffer.byteLength(src),
  compiledScriptBytes:Buffer.byteLength(compiled.outputText)},null,2));
