'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('@playwright/test');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
(async () => {
  const browser = await chromium.launch();
  try {
    for (const theme of ['dark','light']) for (const width of [320,390,1440]) {
      const page = await browser.newPage({viewport:{width,height:900}});
      await page.setContent('<!doctype html><html data-theme="'+theme+'"><body><main id="view"></main></body></html>');
      for (const file of ['css/style.css','css/components.css'])
        await page.addStyleTag({path:path.join(root,file)});
      await page.evaluate(() => {
        window.AppStore = {currentUser:{uid:'fixture'},tournaments:[]};
        window._safeHtml = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
        window._t = k => k;
        window.FirestoreDB = {getNotifications:async () => [
          {_id:'a',type:'friend_request',fromUid:'other',message:'Solicitação de amizade com nome bastante comprido',read:false},
          {_id:'b',type:'tournament_invite',tournamentId:'t',message:'Invitation to the long tournament name',read:false},
          {_id:'c',type:'general',message:'Aviso curto',read:true}
        ],getUnreadNotifications:async()=>[]};
        window.IntersectionObserver = class {observe(){} disconnect(){}};
      });
      await page.addScriptTag({path:path.join(root,'js/views/notifications-view.js')});
      await page.evaluate(()=>renderNotifications(document.getElementById('view')));
      await page.locator('.sp-notification-card').first().waitFor();
      const state = await page.evaluate(() => ({
        cards:document.querySelectorAll('.sp-notification-card').length,
        meta:document.querySelectorAll('.sp-notification-meta').length,
        actions:[...document.querySelectorAll('.sp-notification-action')].map(e=>e.getBoundingClientRect().height),
        width:document.documentElement.scrollWidth,
        viewport:innerWidth,
        heading:document.querySelector('.sp-notification-heading').getBoundingClientRect().width
      }));
      assert.equal(state.cards,3);
      assert.equal(state.meta,3);
      assert(state.actions.length>=3 && state.actions.every(h=>h>=44));
      assert(state.width<=state.viewport && state.heading>0);
      await page.close();
    }
    console.log('✓ notificações: densidade, ações e largura em dois temas');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
