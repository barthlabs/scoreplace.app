// Dados exclusivamente fictícios, compartilhados pelas duas direções visuais.
const fixture = {
  tournaments: [
    {id:'t1', title:'Copa das Quadras', status:'Em andamento', count:8},
    {id:'t2', title:'Encontro de Raquetes das Quadras da Região Metropolitana', status:'Encerrado', count:16}
  ],
  players:['Atleta de Nome Muito Comprido A','Atleta B','Atleta de Nome Composto C','Atleta D'],
  presets:[{name:'Super 8', count:8},{name:'Eliminatória', count:16},{name:'Rei/Rainha', count:8}],
  guests:['Convidado A','Convidado B']
};
const main=document.querySelector('main'), back=document.querySelector('.backbar');
let stack=['inicio'], selected=fixture.tournaments[0], mode='normal', draft={name:'',count:8,category:''};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const button=(label,go,primary=false)=>`<button ${primary?'class="primary"':''} data-go="${go}">${label}</button>`;
const score=()=>`<div class="score"><div class="names">${fixture.players.slice(0,2).map(n=>`<div>${esc(n)}</div>`).join('')}</div><span class="points">6</span><div class="names">${fixture.players.slice(2).map(n=>`<div>${esc(n)}</div>`).join('')}</div><span class="points">4</span></div>`;
const views={
 inicio:()=>`<h1>Início</h1><div class="grid hero"><section class="card"><h2>Partida casual</h2><p>Organize uma partida avulsa.</p>${button('Criar partida','casual',true)}</section><section class="card"><h2>Torneios</h2><p>Consulte seus torneios.</p>${button('Ver torneios','torneios',true)}</section><section class="card wide row"><div><h2>Presença</h2><p>Pessoas e convidados.</p></div>${button('Ver presença','presenca')}</section></div>`,
 torneios:()=>`<div class="row"><h1>Torneios</h1>${button('Criar novo torneio','novo',true)}</div>${mode!=='normal'?stateHtml():`<section class="card"><h2>Seus torneios</h2>${fixture.tournaments.length?fixture.tournaments.map((t,i)=>`<article class="entry row"><div><h3>${esc(t.title)}</h3><small>${esc(t.status)} · ${esc(t.count)} participantes</small></div><button data-tournament="${i}">Abrir</button></article>`).join(''):'<p>Nenhum torneio.</p>'}</section>`}`,
 torneio:()=>`<h1>${esc(selected.title)}</h1><section class="card"><p>${esc(selected.status)} · ${esc(selected.count)} participantes</p><h2>Próximos jogos</h2>${selected.status==='Encerrado'?'<p>Nenhum jogo previsto.</p>':`<article class="entry"><small>Jogo 1 · Classificatória</small>${score()}</article>`}<details class="entry"><summary>Últimos resultados</summary><article><small>Jogo 2 · Classificatória</small>${score()}</article></details></section>`,
 notificacoes:()=>`<h1>Notificações</h1>${mode!=='normal'?stateHtml():`<section class="card"><h2>Recentes</h2><article class="entry"><h3>Resultado confirmado</h3>${score()}<div class="row">${button('Ver torneio','torneio')}<small>21/10/2026</small></div></article></section>`}`,
 salvo:()=>`<section class="card" data-announcement><h1>Prévia salva nesta sessão</h1><p>${esc(draft.name)}</p></section>`,
 novo:()=>`<h1>Criar novo torneio</h1><section class="card"><h2>Presets</h2><div class="row">${fixture.presets.map((p,i)=>`<button data-preset="${i}">${p.name} · ${p.count}</button>`).join('')}</div><form id="draft"><label>Nome <input name="name" value="${esc(draft.name)}" required></label><label>Participantes <input name="count" type="number" min="2" value="${esc(draft.count)}" required></label><label>Categoria (opcional) <input name="category" value="${esc(draft.category)}"></label><button class="primary">Salvar prévia</button></form></section>`,
 casual:()=>`<h1>Partida casual</h1><section class="card"><h2>Nova partida</h2><p>Selecione os participantes na criação da partida.</p>${button('Continuar','jogadores',true)}</section>`,
 jogadores:()=>`<h1>Participantes</h1><section class="card">${fixture.players.map(n=>`<p>${esc(n)}</p>`).join('')}</section>`,
 presenca:()=>`<h1>Presença</h1><section class="card"><h2>Pessoas</h2><p>${esc(fixture.players[1])}</p><details class="entry"><summary>Convidados</summary>${fixture.guests.map(n=>`<p>${esc(n)}</p>`).join('')}</details></section>`
};
function stateHtml(){return `<section class="card" data-announcement><p>${{vazio:'Nenhum item disponível.',carregando:'Carregando…',erro:'Não foi possível carregar.'}[mode]}</p></section>`}
function render(){const page=stack.at(-1);main.setAttribute('aria-busy',String(mode==='carregando'&&(page==='torneios'||page==='notificacoes')));main.innerHTML=views[page]();document.querySelector('#announcement').textContent=main.querySelector('[data-announcement]')?.textContent||'';back.hidden=stack.length===1;document.querySelectorAll('nav button').forEach(b=>b.dataset.page===page?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));}
function goBack(){if(stack.length>1){stack.pop();mode='normal';render();main.focus()}}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 if(b.id==='back')return goBack();
 if(b.dataset.preset!==undefined){const p=fixture.presets[Number(b.dataset.preset)];draft={...draft,name:p.name,count:p.count};render();main.querySelector('[name=name]').focus();return}
 if(b.dataset.tournament!==undefined){selected=fixture.tournaments[Number(b.dataset.tournament)];stack.push('torneio')}
 else if(b.dataset.page){stack=[b.dataset.page];mode='normal'}
 else if(b.dataset.go){if(b.dataset.go==='novo')draft={name:'',count:8,category:''};stack.push(b.dataset.go);mode='normal'}else return;
 render();main.focus();window.scrollTo(0,0);
});
document.addEventListener('input',e=>{if(e.target.closest('#draft')&&e.target.name)draft[e.target.name]=e.target.value});
document.addEventListener('submit',e=>{if(e.target.id==='draft'){e.preventDefault();stack.push('salvo');render();main.focus()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.target.closest('input,select,textarea,summary')&&stack.length>1){e.preventDefault();goBack()}});
document.querySelector('#theme').addEventListener('change',e=>document.body.dataset.theme=e.target.value);
// Controle de cenários do protótipo, acessível por URL, sem conexão externa.
const params=new URLSearchParams(location.search);
if(['vazio','carregando','erro'].includes(params.get('estado'))){mode=params.get('estado');stack=['inicio',params.get('pagina')==='notificacoes'?'notificacoes':'torneios']}
render();
