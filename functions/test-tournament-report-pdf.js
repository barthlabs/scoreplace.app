'use strict';
const assert=require('node:assert/strict');
const {renderReport,clean}=require('./tournament-report-pdf');
(async()=>{
  assert.equal(clean('Ana\n😀'), 'Ana');
  for(const report of [{participants:120,completedMatches:119,periodLabel:'19 e 20 de dezembro de 2026'},{}]) {
    const pdf=await renderReport({name:'Ranking Social Paineiras FINALS',report});
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
    assert(/\/Count 2\b/.test(pdf.toString('latin1')),'duas páginas');
  }
  console.log('✓ PDF final em duas páginas');
})().catch(e=>{console.error(e);process.exit(1);});
