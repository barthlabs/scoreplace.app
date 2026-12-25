import score from '../../../js/domain/notification-score.js';
const safe=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
let container;
window.ScorePlacePilot={
 mount(el){container=el;},
 render(board,side){container.innerHTML=score.renderScoreboard(board,safe,()=>side);},
 unmount(){container.innerHTML='';}
};
