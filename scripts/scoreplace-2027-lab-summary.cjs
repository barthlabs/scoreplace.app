'use strict';
const {summarize}=require('./scoreplace-2027-statistics.cjs');
function summarizeRows(rows) {
 const out={};
 for (const row of [...rows].sort((a,b)=>a.key.localeCompare(b.key))) {
  const metrics={};
  for (const name of ['navigationMs','lcpMs','cls','transferBytes']) {
   const values=row.samples.map(s=>s[name]).filter(v=>Number.isFinite(v)&&v>=0);
   metrics[name]=values.length?summarize(values):{count:0,median:null,p95:null};
  }
  out[row.key]={metrics,errors:row.samples.reduce((n,s)=>n+(s.errors||0),0),
   blocked:row.samples.reduce((n,s)=>n+(s.blocked||0),0)};
 }
 return out;
}
module.exports={summarizeRows};
