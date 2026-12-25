'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const tokens=JSON.parse(fs.readFileSync(path.join(root,'design/scoreplace-tokens.json'),'utf8'));
const css=path.join(root,'css/components.css'),original=fs.readFileSync(css,'utf8');
const begin='/* SCOREPLACE TOKENS BEGIN */',end='/* SCOREPLACE TOKENS END */';
const a=original.indexOf(begin),b=original.indexOf(end,a);
if(a<0||b<0) throw Error('Marcadores de tokens ausentes');
const lines=Object.entries(tokens).map(([key,value])=>{
 if(!/^--ds-[\w-]+$/.test(key)||typeof value!=='string'||/[;{}]/.test(value)) throw Error('Token inválido: '+key);
 return '  '+key+': '+value+';';
});
const block=begin+'\n:root {\n'+lines.join('\n')+'\n}\n'+end;
const next=original.slice(0,a)+block+original.slice(b+end.length);
if(process.argv.includes('--check')){
 if(next!==original){console.error('Tokens divergentes. Execute node scripts/scoreplace-design-tokens.cjs');process.exitCode=1;}
 else console.log('Tokens de design atualizados');
}else fs.writeFileSync(css,next);
