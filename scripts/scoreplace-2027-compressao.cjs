'use strict';
// Recria o build antes da medição. Saída JSON em stdout, diagnóstico em stderr.
const fs=require('node:fs'), path=require('node:path'), z=require('node:zlib');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
function sizes(source){
 const bytes=Buffer.from(source);
 return {raw:bytes.length,gzip:z.gzipSync(bytes,{level:9}).length,
  br:z.brotliCompressSync(bytes,{params:{[z.constants.BROTLI_PARAM_QUALITY]:11}}).length};
}
function filesFromHtml(html){
 return [...new Set([...html.matchAll(/<script[^>]+src="(js\/[^"?]+\.js)(?:\?[^"]*)?"/g)].map(m=>m[1]))];
}
function totals(rows,key){
 return rows.reduce((sum,row)=>{for(const metric of ['raw','gzip','br'])sum[metric]+=row[key][metric];return sum},{raw:0,gzip:0,br:0});
}
async function main(){
 const es=require('esbuild');
 const build=spawnSync('npm',['run','build:hosting'],{cwd:root,encoding:'utf8',maxBuffer:32*1024*1024});
 if(build.status!==0)throw Error('Build local falhou: '+(build.stderr||build.error||build.status));
 const files=filesFromHtml(fs.readFileSync(path.join(root,'index.html'),'utf8'));
 if(!files.length)throw Error('Nenhum script encontrado');
 const rows=[];
 for(const file of files){
  const src=fs.readFileSync(path.join(root,file),'utf8');
  const built=fs.readFileSync(path.join(root,'www',file),'utf8');
  const alternative=await es.transform(src,{loader:'js',minifyWhitespace:true,minifySyntax:false,minifyIdentifiers:false,charset:'utf8',target:'esnext',legalComments:'inline'});
  rows.push({file,source:sizes(src),build:sizes(built),alternative:sizes(alternative.code)});
 }
 const source=totals(rows,'source'),buildSizes=totals(rows,'build'),alternative=totals(rows,'alternative');
 console.log(JSON.stringify({scope:'Soma por arquivo dos scripts locais do HTML. Build Vite reconstruído. Não mede rede ou execução.',esbuild:es.version,gzipLevel:9,brotliQuality:11,source,build:buildSizes,alternative,rows},null,2));
}
module.exports={sizes,filesFromHtml,totals};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
