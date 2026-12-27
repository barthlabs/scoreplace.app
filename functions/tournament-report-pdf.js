'use strict';
const PDFDocument=require('pdfkit');
const P={header:'#124D75',left:'#124B73',right:'#166DAE',paper:'#E5EEF1',ink:'#203F4D',
  muted:'#496875',gold:'#FFC400',white:'#F4FAFD',row:'#D6E5EA',row2:'#DCE9ED',panel:'#CDE0E5'};
function clean(v,max=120) {
  return String(v??'').normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f]/g,' ')
    .replace(/[^\u0020-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022]/gu,'').trim().slice(0,max);
}
function reportForDisplay(report) {
  return report?.version===1 || report?.version===2 ? {...report,actualEnd:null,durationMs:null} : report;
}
function renderReport({name,report}) {
  const r=reportForDisplay(report);
  return new Promise((resolve,reject)=>{
    const d=new PDFDocument({size:'A4',margin:0,info:{Title:clean(name)+' — Relatório final | ScorePlace',Author:'ScorePlace'}});
    d.registerFont('Regular',require('path').join(__dirname,'fonts/arimo-400.ttf'));
    d.registerFont('Bold',require('path').join(__dirname,'fonts/arimo-700.ttf'));
    const chunks=[]; d.on('data',c=>chunks.push(c));d.on('end',()=>resolve(Buffer.concat(chunks)));d.on('error',reject);
    const W=d.page.width,H=d.page.height,M=32,C=W-2*M;
    const rect=(x,y,w,h,c,rad=0)=>{(rad?d.roundedRect(x,y,w,h,rad):d.rect(x,y,w,h)).fill(c);};
    const gradient=(x,y,w,h,rad=12)=>{
      const g=d.linearGradient(x,y,x+w,y).stop(0,P.left).stop(1,P.right);
      d.roundedRect(x,y,w,h,rad).fill(g);
    };
    const text=(s,x,y,size=10,color=P.ink,bold=false,opts={})=>{
      d.font(bold?'Bold':'Regular').fontSize(size).fillColor(color)
        .text(clean(s,300),x,y,{lineBreak:false,...opts});
    };
    const num=n=>Number.isFinite(n)&&n>=0?new Intl.NumberFormat('pt-BR').format(n):null;
    const date=n=>Number.isFinite(n)&&n>0&&n<=8640000000000000
      ? new Date(n).toISOString().slice(0,16).replace('T',' ')+' UTC':'Sem dado verificado';
    const duration=n=>n==null?'Sem dado':num(Math.floor(n/60000))+' min';
    const header=()=>{
      rect(0,0,W,H,P.paper);rect(0,0,W,65,P.header);
      rect(35,38,8,12,'#A7BED0',1);rect(45,24,9,26,P.gold,1);rect(56,38,9,12,'#ED922D',1);
      // Estrela do pódio
      const cx=49.5,cy=18,outer=5,inner=2.1;
      for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,rad=i%2?inner:outer;
        const x=cx+Math.cos(a)*rad,y=cy+Math.sin(a)*rad;
        if(i===0)d.moveTo(x,y);else d.lineTo(x,y);
      }
      d.closePath().fill(P.gold);
      text('ScorePlace',76,24,13,P.white,true);text('.app',144,24,13,P.gold,true);
      text('RELATÓRIO FINAL',W-205,29,9,P.white,true,{width:140,align:'right'});
    };
    const podiumPages=[];
    const podiumNameWidth=C-78;
    const medalColors={1:P.gold,2:'#A7BED0',3:'#ED922D'};
    const podiumBottom=H-53;
    let pageRows, podiumY;
    const newPodiumPage=()=>{
      pageRows=[];
      podiumPages.push(pageRows);
      podiumY=130;
    };
    for (const section of r.podiums || []) {
      const heading=clean([section.category,section.tier].filter(Boolean).join(' · '),215);
      const headingHeight=d.font('Bold').fontSize(13).heightOfString(heading,{width:C-22})+15;
      const rows=section.positions.map(({rank,names})=>{
        const nameText=names.map(name=>clean(name,100)).join(' / ');
        const height=d.font('Regular').fontSize(10).heightOfString(nameText,{width:podiumNameWidth})+16;
        return {rank,nameText,height};
      });
      const height=headingHeight+rows.reduce((sum,row)=>sum+row.height,0)+12;
      if (!pageRows || podiumY+height>podiumBottom) newPodiumPage();
      pageRows.push({heading,headingHeight,rows,y:podiumY});
      podiumY+=height;
    }
    const pageCount=2+podiumPages.length;
    const footer=n=>{
      rect(M,H-39,C,0.7,'#BCD3DB');
      text('ScorePlace  •  Relatório final',M,H-29,8,P.muted);
      text(n+' / '+pageCount,W-M-40,H-29,8,P.muted,false,{width:40,align:'right'});
    };
    header();
    gradient(M,82,C,153,15);
    text('RESUMO PARA PATROCINADORES',M+17,98,9,P.gold,true);
    d.font('Bold').fontSize(24).fillColor(P.white)
      .text(clean(name,90)||'Torneio',M+17,118,{width:235,height:61,ellipsis:true});
    const period=clean(r.periodLabel,80);
    if(period) text(period,M+17,196,11,'#D6E8F1');
    let y=251;
    // Só há cartões para valores disponíveis e positivos na apresentação comercial.
    const cards=[
      [num(r.participants),'Participantes','cadastro consultado'],
      [num(r.completedMatches),'Jogos concluídos','placares registrados'],
      [r.durationMs >= 60000 ? duration(r.durationMs) : null,'Duração registrada','início ao encerramento'],
      [r.titleWinnerCounts?.length ? num(r.titleWinnerCounts.length) : null,'Títulos registrados','dados disponíveis']
    ].filter(c=>c[0] && c[0]!=='0');
    if(cards.length) {
      text('Destaques do evento',M,y,17,P.ink,true);
      text('Indicadores selecionados para apresentação comercial.',M,y+24,9,P.muted);
      const gap=12,cw=(C-gap)/2;
      cards.forEach(([value,label,caption],i)=>{
        const x=M+(i%2)*(cw+gap),cy=301+Math.floor(i/2)*97;
        gradient(x,cy,cw,85);
        text(value,x+13,cy+10,24,P.white,true);
        text(label,x+13,cy+43,10,P.white,true);
        text(caption,x+13,cy+65,8,'#D5E8F3');
      });
      y=301+Math.ceil(cards.length/2)*97+12;
    } else y=251;
    const unique=r.spectators?.uniqueCount, sessions=r.spectators?.sessions;
    if((Number.isFinite(unique)&&unique>0)||(Number.isFinite(sessions)&&sessions>0)) {
      text('Audiência',M,y,17,P.ink,true);y+=26;
      if(unique>0){text(num(unique)+' espectadores únicos',M,y,11,P.ink);y+=18;}
      if(sessions>0){text(num(sessions)+' sessões de acompanhamento',M,y,11,P.ink);y+=18;}
    }
    const partnershipY=Math.max(y+18,550);
    rect(M,partnershipY,C,88,P.panel,12);
    text('Oportunidade de parceria',M+15,partnershipY+11,14,P.ink,true);
    d.font('Regular').fontSize(10).fillColor(P.ink).text(
      'Conheça as próximas edições e converse com a organização sobre formatos de patrocínio e presença no evento.',
      M+15,partnershipY+37,{width:C-30,lineGap:2});
    footer(1);
    d.addPage({size:'A4',margin:0});header();
    text('Detalhamento operacional',M,85,22,P.ink,true);
    text('Visão interna para análise do organizador e do desenvolvedor.',M,116,10,P.muted);
    const row=(yy,label,value,i)=>{
      rect(M,yy,C,30,i%2?P.row2:P.row,6);
      text(label,M+11,yy+9,10,P.ink);
      text(value,M+C*.60,yy+9,10,P.ink,true,{width:C*.38,align:'left'});
    };
    const section=(title,entries,top)=>{
      const present=entries.filter(e=>e[1]!=null && e[1]!=='');
      if(!present.length) return top;
      text(title,M,top,16,P.ink,true);
      present.forEach(([a,b],i)=>row(top+25+i*32,a,b,i));
      return top+25+present.length*32+22;
    };
    y=section('Horários e pontualidade',[
      ['Período previsto no cadastro',period],
      ['Início registrado',r.actualStart ? date(r.actualStart) : null],
      ['Último placar registrado',r.lastResultAt ? date(r.lastResultAt) : null],
      ['Término registrado',r.actualEnd ? date(r.actualEnd) : null],
      ['Duração total',r.durationMs==null?null:duration(r.durationMs)],
      ['Atraso no início',r.delayMs==null?null:duration(r.delayMs)]
    ],151);
    y=section('Resultados esportivos',[
      ['Participantes',num(r.participants)],['Jogos concluídos',num(r.completedMatches)],
      ['Títulos registrados',r.titleWinnerCounts ? num(r.titleWinnerCounts.length) : null]
    ],y);
    section('Audiência medida',[
      ['Espectadores únicos',num(unique)],['Sessões de acompanhamento',num(sessions)]
    ],y);
    footer(2);
    podiumPages.forEach((sections,index)=>{
      d.addPage({size:'A4',margin:0});header();
      text('Pódios por categoria',M,85,22,P.ink,true);
      for (const {heading,headingHeight,rows,y:top} of sections) {
        let yy=top;
        rect(M,yy,C,headingHeight,P.header,5);
        text(heading,M+11,yy+7,13,P.white,true,{width:C-22,lineBreak:true});
        yy+=headingHeight;
        for (const {rank,nameText,height} of rows) {
          rect(M,yy,C,height,rank===1 ? P.row : P.row2,4);
          rect(M,yy+3,3,height-6,medalColors[rank]);
          d.font('Bold').fontSize(11).fillColor(P.ink).text(rank+'º',M+12,yy+8,{lineBreak:false});
          d.font('Regular').fontSize(10).fillColor(P.ink)
            .text(nameText,M+56,yy+8,{width:podiumNameWidth});
          yy+=height;
        }
      }
      footer(index+3);
    });
    d.end();
  });
}
module.exports={renderReport,clean,reportForDisplay};
