'use strict';
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {renderReport,clean,reportForDisplay}=require('./tournament-report-pdf');
(async()=>{
  assert.equal(clean('Ana\n😀'), 'Ana');
  for(const report of [{participants:120,completedMatches:119,periodLabel:'19 e 20 de dezembro de 2026'},{}]) {
    const pdf=await renderReport({name:'Ranking Social Paineiras FINALS',report});
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
    assert(/\/Count 2\b/.test(pdf.toString('latin1')),'duas páginas');
  }
  const legacy={version:2,actualEnd:Date.parse('2026-12-27T10:00:00Z'),durationMs:183*3600000,
    participants:120,completedMatches:122};
  const legacyCopy=JSON.stringify(legacy);
  assert.equal(reportForDisplay(legacy).actualEnd,null);
  assert.equal(reportForDisplay(legacy).durationMs,null);
  assert.equal(JSON.stringify(legacy),legacyCopy);
  const current={version:3,administrativeClosedAt:legacy.actualEnd,lastResultAt:Date.parse('2026-12-20T21:00:00Z'),
    actualEnd:null,durationMs:null,participants:120,completedMatches:122};
  for(const report of [legacy,current]) {
    const pdf=await renderReport({name:'Ranking Social Paineiras FINALS',report});
    const extract=spawnSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
    if(extract.error?.code==='ENOENT'){
      console.log('✓ modelo do PDF validado; pdftotext indisponível');
      continue;
    }
    assert.equal(extract.status,0,extract.stderr);
    assert.match(extract.stdout,/122/);
    assert.doesNotMatch(extract.stdout,/2026-12-27|Término registrado|Duração registrada|Duração total|Sem dado verificado/);
    assert.equal(extract.stdout.includes('Último placar registrado'),report.version===3);
    if(report.version===3) assert.match(extract.stdout,/2026-12-20 21:00 UTC/);
  }
  const podiums = Array.from({length:12},(_,i)=>({category:'Categoria '+(i+1),tier:'Chave Ouro',
    positions:[{rank:1,names:['Ana de Almeida','Bia da Costa']},{rank:2,names:['Cris Silva','Dani Leite']},
      {rank:3,names:['Lúcia de Souza','Luísa Gomes']}]}));
  for (const sections of [podiums.slice(0,1),podiums]) {
    const pdf=await renderReport({name:'Torneio de teste',report:{...current,version:4,podiums:sections}});
    const pages=Number(pdf.toString('latin1').match(/\/Count (\d+)/)?.[1]);
    assert.ok(pages>=3);
    if(sections.length===1) assert.equal(pages,3);
    else assert.ok(pages>3);
    const extract=spawnSync('pdftotext',['-layout','-','-'],{input:pdf,encoding:'utf8'});
    if (extract.error?.code!=='ENOENT') {
      assert.equal(extract.status,0,extract.stderr);
      const [summary,operational,...sports]=extract.stdout.split('\f');
      assert.match(summary,/120/);assert.match(summary,/122/);
      assert.doesNotMatch(summary + operational,/Audiência|Pódios/);
      assert.match(sports.join(' '),/Lúcia de Souza/);
      assert.match(sports.join(' '),new RegExp('Categoria '+sections.length+'\\b'));
      assert.match(sports.join(' '),new RegExp(pages+'\\s*/\\s*'+pages));
    }
  }
  console.log('✓ PDF preserva duas páginas e pagina pódios oficiais quando disponíveis');
})().catch(e=>{console.error(e);process.exit(1);});
