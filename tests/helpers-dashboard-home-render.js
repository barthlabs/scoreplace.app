'use strict';
const fs = require('fs');
function renderHome(name = 'Rodrigo', casualMatch, lang = 'pt') {
  const source = fs.readFileSync(require.resolve('../js/views/dashboard.js'), 'utf8');
  const start = source.indexOf('    var user = window.AppStore.currentUser || {};', source.indexOf('function _spHomeRender('));
  const end = source.indexOf('    _spHomeLoadPresence(container, user);', start);
  if (start < 0 || end < start) throw new Error('Entrada não localizada');
  const container = {};
  const translations = {};
  const dictionary = lang === 'en' ? '../js/i18n-en.js' : '../js/i18n-pt.js';
  new Function('window', fs.readFileSync(require.resolve(dictionary), 'utf8'))({ _translations:translations });
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const window = { _lang:lang, _safeHtml:escape, _firstNameOnly:n => n, AppStore:{
    currentUser:{uid:'test',displayName:name}, getMyParticipations:() => [], getMyOrganized:() => []
  }};
  new Function('window','container','_t','localStorage',source.slice(start,end))(
    window, container, (key, values) => (translations[lang][key] || key).replace(/\{(\w+)\}/g, (token, field) => values?.[field] ?? token),
    {getItem: () => casualMatch ? JSON.stringify([casualMatch].flat().map(match => ({ matchType: 'casual', finishedAt: '2026-12-20',
      playerUids: ['test'], ...match }))) : null});
  return container.innerHTML;
}
module.exports = {renderHome};
