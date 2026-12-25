import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
const h=React.createElement;
function Scoreboard({board,side}){
 const heads=board.sets.map((set,i)=>h('th',{key:i,scope:'col'},set?.label||(set?.superTiebreak?'STB':'Set '+(i+1))));
 function row(name,key,number){
  const won=side===number;
  const names=String(name||'?').split(/\s+\/\s+/).filter(Boolean);
  const longest=names.reduce((n,v)=>Math.max(n,Array.from(v).length),0);
  const size=longest>28?' sp-notif-team-very-long':longest>19?' sp-notif-team-long':'';
  const cells=board.sets.map((set,i)=>{
   const a=set?.p1,c=set?.p2,value=set?.[key];
   const valid=a!=null&&c!=null&&a!==''&&c!==''&&Number.isFinite(Number(a))&&Number.isFinite(Number(c));
   const state=!valid||Number(a)===Number(c)?'':
    (key==='p1'?Number(a)>Number(c):Number(c)>Number(a))?' sp-notif-set-win':' sp-notif-set-loss';
   return h('td',{key:i,className:'sp-notif-set'+state},String(value!=null?value:'–'));
  });
  return h('tr',{key},h('th',{scope:'row',className:'sp-notif-team'+size+(won?' sp-notif-team-win':''),
   'aria-label':won?String(name)+' — vencedor':undefined},names.map((n,i)=>h('span',{key:i,className:'sp-notif-player'},n))),cells);
 }
 return h('div',{className:'sp-notif-score'},h('table',null,
  h('thead',null,h('tr',null,h('th',{scope:'col','aria-label':'Equipe'}),heads)),
  h('tbody',null,row(board.p1,'p1',1),row(board.p2,'p2',2))));
}
let root;
window.ScorePlacePilot={
 mount(el){root=createRoot(el);},
 render(board,side){flushSync(()=>root.render(h(Scoreboard,{board,side})));},
 unmount(){flushSync(()=>root.unmount());}
};
