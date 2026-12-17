'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('@playwright/test');

(async () => {
  const html = fs.readFileSync(path.resolve(__dirname,'../index.html'),'utf8');
  const refreshedAssets = [
    'css/bracket.css','js/firebase-db.js','js/views/tournament-sumula.js',
    'js/views/tournaments-enrollment-report.js','js/views/format2-ui.js',
    'js/views/official-groups-editor.js','js/views/bracket-logic.js','js/views/rules.js'
  ];
  for (const asset of refreshedAssets) {
    const match = html.match(new RegExp(asset.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\?v=(\\d+)\\.(\\d+)\\.(\\d+)'));
    assert.ok(match,`${asset} precisa de URL versionada`);
    const version=match.slice(1).map(Number);
    assert.ok(version[0]>2 || version[0]===2 && (version[1]>7 || version[1]===7 && version[2]>=181),
      `${asset} precisa invalidar o cache anterior à migração dos grupos`);
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}});
    await page.setContent('<main id="view"></main>');
    await page.addStyleTag({content:':root{--bg-card:#205e88;--text-main:#f3fbfd;--text-bright:#fff;--text-muted:#dbeafe;--border-color:#93c5fd;--sp-c-22c55e:#22c55e;--sp-c-ef4444:#ff6b65}body{margin:0;padding:24px;background:#14537f;color:#fff;font-family:Arial,sans-serif}'});
    await page.addStyleTag({path:path.resolve(__dirname,'../css/bracket.css')});
    await page.addScriptTag({path:path.resolve(__dirname,'../js/views/bracket-logic.js')});
    await page.addScriptTag({path:path.resolve(__dirname,'../js/views/bracket.js')});
    const result = await page.evaluate(() => {
      window._safeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, c =>
        ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      window._computeMonarchStandings = group => group.players.map(name =>
        ({name,wins:0,losses:0,gamesWon:0,gamesLost:0,played:0}));
      window._computeStandings = () => [{name:'Ana'}];
      const t = {id:'test-formed',combinedCategories:['Fem A','Masc B'],
        fmt2:{eliminatoria:{openingGroupSource:'formed'}},
        participants:[{name:'Nina',category:'Fem A'},{name:'Ana',category:'Fem A'}],
        officialGroupsByCategory:{'Fem A':[['Ana','Bea','Cris','Duda'],['Eva','Fabi','Gabi','<img id="xss">']],
          'Masc B':[['Ivo','João','Kai']]},officialGroupNamesByCategory:{'Fem A':['Grupo 1','Chave Azul']},tiebreakers:['saldo_games','confronto_direto']};
      const before = JSON.stringify(t);
      document.getElementById('view').innerHTML = window._renderFormedOpeningGroupsHtml(t);
      const after = JSON.stringify(t);
      const view = document.getElementById('view');
      const sections = [...view.querySelectorAll('.sp-formed-category')];
      const titles = sections.map(section => section.querySelector('h4').textContent.trim());
      const counts = sections.map(section => section.querySelectorAll('.sp-formed-group-tile').length);
      const first = sections[0].querySelector('.sp-formed-group-tile');
      const names = [...first.querySelectorAll('tbody tr td:nth-child(2)')].map(el => el.textContent);
      const metrics = [...first.querySelectorAll('tbody tr:first-child td')].map(el => el.textContent);
      const saldoHead = first.querySelector('th.sp-standing-saldo-games');
      const saldoLayout = {break:!!saldoHead.querySelector('br'),title:saldoHead.title,width:saldoHead.getBoundingClientRect().width};
      const initialStatus = first.querySelector('.sp-operations-standing-tile-head small');
      const note = first.querySelector('.sp-formed-group-notes');
      const noteText = first.textContent.includes('Critérios adicionais');
      const incomplete = sections[1].querySelector('.sp-formed-group-tile');
      const defaultStandings = window._computeMonarchStandings;
      window._computeMonarchStandings = group => defaultStandings(group).map((row,index) =>
        index===0 ? {...row,gamesWon:6,gamesLost:4,played:1,wins:1,winRate:1} : row);
      const scored = document.createElement('div');
      scored.innerHTML = window._renderFormedOpeningGroupsHtml(t);
      const scoredPercent = scored.querySelector('.sp-formed-group-tile tbody tr td:last-child').textContent;
      window._computeMonarchStandings = defaultStandings;
      const partial = {...t,rounds:[{round:1,category:'Fem A',monarchGroups:[{
        category:'Fem A',name:'Grupo 1',players:['Ana','Bea','Cris','Duda'],
        matches:[{id:'game-1',round:1,category:'Fem A',monarchGroup:0,team1:['Ana','Bea'],team2:['Cris','Duda'],winner:'Bea',scoreP1:6,scoreP2:4}]
      }]}]};
      window._computeMonarchStandings = group => group.matches.length ?
        ['Bea','Ana','Cris','Duda'].map((name,index)=>({name,wins:index<2?1:0,losses:index<2?0:1,
          gamesWon:index<2?6:4,gamesLost:index<2?4:6,played:1})) : defaultStandings(group);
      const partialView=document.createElement('div');partialView.innerHTML=window._renderFormedOpeningGroupsHtml(partial);
      const partialRows=[...partialView.querySelector('.sp-formed-group-tile').querySelectorAll('tbody tr')];
      const partialNames=partialRows.map(row=>row.querySelector('td:nth-child(2)').textContent);
      const partialGreen=partialRows.map(row=>row.classList.contains('sp-formed-provisional-qualified'));
      window._computeMonarchStandings = defaultStandings;
      const live = document.createElement('div');
      live.innerHTML = window._bracketStandingTileHtml(t,{category:'Fem A',label:'Grupo 1',players:['Ana','Bea'],matches:[]});
      const liveStatus = live.querySelector('.sp-operations-standing-tile-head small')?.textContent;
      const livePercent = live.querySelector('tbody tr td:last-child')?.textContent;
      t.rankingPrimary='wins';t.tiebreakers=['aproveitamento','saldo_games'];
      view.innerHTML=window._renderFormedOpeningGroupsHtml(t);
      const revisedHeadings=[...view.querySelector('.sp-formed-group-tile').querySelectorAll('th')].map(el=>el.textContent);
      const revisedAproveitamento=view.querySelector('.sp-formed-group-tile tbody tr td:nth-child(5)')?.textContent;
      delete t.officialGroupNamesByCategory;
      view.innerHTML=window._renderFormedOpeningGroupsHtml(t);
      const fallbackTitle=view.querySelector('.sp-formed-group-tile strong').textContent;
      const legacy = {camisOfficialGroups:{'Fem A':[['Um','Dois','Três','Quatro']]}};
      return {before,after,titles,counts,names,metrics,revisedHeadings,revisedAproveitamento,fallbackTitle,partialNames,partialGreen,
        headings:[...first.querySelectorAll('th')].map(el => el.textContent),
        groupTitle:first.querySelector('strong').textContent,
        secondGroupTitle:sections[0].querySelectorAll('.sp-formed-group-tile strong')[1].textContent,
        saldoLayout,initialStatus:!!initialStatus,note:!!note,noteText,scoredPercent,liveStatus,livePercent,
        ungrouped:sections[0].querySelector('.sp-formed-ungrouped')?.textContent,
        xss:!!view.querySelector('#xss'),
        placeholder:sections[0].textContent.includes('<img id="xss">'),
        empty:incomplete.querySelectorAll('tbody tr').length,
        last:incomplete.querySelector('tbody tr:last-child td:nth-child(2)')?.textContent,
        formed:window._hasFormedOpening(t),legacy:window._hasFormedOpening(legacy),
        draw:window._hasFormedOpening({...legacy,fmt2:{eliminatoria:{openingGroupSource:'draw'}}}),
        drawHtml:window._renderFormedOpeningGroupsHtml({...legacy,fmt2:{eliminatoria:{openingGroupSource:'draw'}}})};
    });
    assert.equal(result.before,result.after,'renderização não altera o torneio');
    assert.deepEqual(result.counts,[2,1]);
    assert.match(result.titles[0],/Fem A/);
    assert.deepEqual(result.names,['Ana','Bea','Cris','Duda']);
    assert.deepEqual(result.headings,['#','Atleta','V','D','Pontos','Saldo games','%']);
    assert.equal(result.groupTitle,'Fem A · Grupo 1');
    assert.equal(result.secondGroupTitle,'Fem A · Chave Azul');
    assert.equal(result.fallbackTitle,'Fem A · Grupo A');
    assert.deepEqual(result.revisedHeadings,['#','Atleta','V','D','Aprov.','Saldo games','%']);
    assert.deepEqual(result.metrics.slice(2),['0','0','0','0','0%']);
    assert.equal(result.scoredPercent,'60%');
    assert.deepEqual(result.partialNames,['Bea','Ana','Cris','Duda']);
    assert.deepEqual(result.partialGreen,[true,true,false,false]);
    assert.equal(result.revisedAproveitamento,'—');
    assert.equal(result.saldoLayout.break,true);
    assert.equal(result.saldoLayout.title,'Saldo games');
    assert.ok(result.saldoLayout.width <= 60,'saldo de games cabe em coluna compacta');
    assert.equal(result.initialStatus,false);
    assert.equal(result.note,false);
    assert.equal(result.noteText,false);
    assert.equal(result.liveStatus,'0/0 rodadas');
    assert.equal(result.livePercent,'0%');
    assert.match(result.ungrouped,/Sem grupo · 1/);
    assert.match(result.ungrouped,/Nina/);
    assert.doesNotMatch(result.ungrouped,/Ana/);
    assert.equal(result.xss,false);
    assert.equal(result.placeholder,true);
    assert.equal(result.empty,4);
    assert.equal(result.last,'Placeholder 04');
    assert.equal(result.formed,true);
    assert.equal(result.legacy,true);
    assert.equal(result.draw,false);
    assert.equal(result.drawHtml,'');
    const persisted = await page.evaluate(() => {
      const layout=[['Fem B+ A',4],['Fem B- C+',4],['Fem C- D+',8],['Fem D-',4],
        ['Masc B+ A',2],['Masc B- C+',4],['Masc C- D+',4]];
      let next=1;
      const participants=[];
      const officialGroupsByCategory={};
      for(const [category,count] of layout){
        officialGroupsByCategory[category]=Array.from({length:count},(_,groupIndex)=>({players:
          Array.from({length:4},(_,slotIndex)=>{
            if(category==='Fem C- D+' && groupIndex===0 && slotIndex===3)return 'A DEFINIR 1';
            if(category==='Fem C- D+' && groupIndex===7 && slotIndex===3)return 'A DEFINIR 2';
            const name='Atleta '+String(next++).padStart(3,'0');
            participants.push({name,category});
            return name;
          })
        }));
      }
      window._computeStandings=()=>[];
      window._computeMonarchStandings=group=>group.players.map(name=>
        ({name,wins:0,losses:0,gamesWon:0,gamesLost:0,played:0}));
      const tournament={id:'persisted-groups',combinedCategories:layout.map(item=>item[0]),
        fmt2:{eliminatoria:{openingGroupSource:'formed'}},participants,officialGroupsByCategory,
        rankingPrimary:'wins',tiebreakers:['saldo_games','sorteio']};
      const target=document.createElement('div');
      target.innerHTML=window._renderFormedOpeningGroupsHtml(tournament);
      const names=[...target.querySelectorAll('.sp-formed-group-tile tbody tr td:nth-child(2)')]
        .map(cell=>cell.textContent.trim());
      const expected=Object.values(officialGroupsByCategory).flatMap(groups=>groups.flatMap(group=>group.players))
        .map(name=>name.replace(/^A DEFINIR (\d+)$/,(_,number)=>'Placeholder '+number.padStart(2,'0')));
      return {groups:target.querySelectorAll('.sp-formed-group-tile').length,
        categories:target.querySelectorAll('.sp-formed-category').length,
        names,expected,ungrouped:target.querySelectorAll('.sp-formed-ungrouped').length,
        placeholders:names.filter(name=>/^Placeholder /.test(name))};
    });
    assert.equal(persisted.groups,30);
    assert.equal(persisted.categories,7);
    assert.deepEqual(persisted.names,persisted.expected,'as 120 posições persistidas aparecem na ordem oficial');
    assert.equal(persisted.names.filter(name=>/^Atleta /.test(name)).length,118);
    assert.deepEqual(persisted.placeholders,['Placeholder 01','Placeholder 02']);
    assert.equal(persisted.ungrouped,0,'nenhum atleta definido cai em Sem grupo');
    const filtered=await page.evaluate(() => {
      window._inscritosFilterBar=options=>'<div id="fbwrap-'+options.stateKey+'"></div>';
      window._filterBarState={formedGroups:{sort:'order-asc',gender:'all',skill:'all',search:''}};
      const t={id:'bar-test',combinedCategories:['Fem A','Masc B'],fmt2:{eliminatoria:{openingGroupSource:'formed'}},
        participants:[],officialGroupsByCategory:{'Fem A':[['Ana','Bea','Cris','Duda'],['Eva','Fabi','Gabi','Hana']],
          'Masc B':[['Ivo','João','Kai','Leo']]}};
      const target=document.getElementById('view');
      target.innerHTML=window._renderFormedOpeningGroupsHtml(t);
      const original=[...target.querySelectorAll('.sp-formed-group-tile')].map(tile=>tile.textContent);
      window._filterBarState.formedGroups.search='Gabi';window._applyFormedOpeningBar();
      const searchMatches=[...target.querySelectorAll('.sp-formed-group-tile:not([hidden])')].map(tile=>tile.dataset.groupName);
      window._filterBarState.formedGroups.search='';window._filterBarState.formedGroups.gender='Masc';window._applyFormedOpeningBar();
      const genderMatches=[...target.querySelectorAll('.sp-formed-category:not([hidden])')].map(section=>section.dataset.category);
      window._filterBarState.formedGroups.gender='all';window._filterBarState.formedGroups.sort='order-desc';window._applyFormedOpeningBar();
      const reverse=[...target.querySelectorAll('.sp-formed-category[data-category="Fem A"] .sp-formed-group-tile')].map(tile=>tile.dataset.groupName);
      return {hasBar:!!target.querySelector('#fbwrap-formedGroups'),searchMatches,genderMatches,reverse,
        rowsUnchanged:[...target.querySelectorAll('.sp-formed-group-tile')].flatMap(tile=>[...tile.querySelectorAll('tbody tr td:nth-child(2)')].map(cell=>cell.textContent)),
        originalRows:original.join(' ')};
    });
    assert.equal(filtered.hasBar,true);
    assert.deepEqual(filtered.searchMatches,['Grupo B']);
    assert.deepEqual(filtered.genderMatches,['Masc B']);
    assert.deepEqual(filtered.reverse,['Grupo B','Grupo A']);
    assert.match(filtered.originalRows,/Ana.*Bea.*Cris.*Duda/);
    assert.equal(filtered.rowsUnchanged.length,12,'filtros não removem atletas nem linhas de classificação');
    if (process.env.SP_PREVIEW_PATH) await page.screenshot({path:process.env.SP_PREVIEW_PATH,fullPage:true});
    console.log('✓ ficha de grupos formados: categorias, quartetos, critérios e fonte explícita');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
