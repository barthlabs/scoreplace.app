'use strict';
const fs = require('fs');
const CasualStatsCore = require('../js/casual-stats-core');
function casualFixture(match) {
  return { matchType: 'casual', finishedAt: '2026-12-20', playerUids: ['test'], ...match };
}
function renderHome(name = 'Rodrigo', casualMatch, lang = 'pt', tournaments = []) {
  const source = fs.readFileSync(require.resolve('../js/views/dashboard.js'), 'utf8');
  const logoStart = source.indexOf('function _spHomeVenueLogoMarkup(');
  const logoEnd = source.indexOf('function _spHomeLoadPresence(', logoStart);
  const start = source.indexOf('function _spHomeRecordedDate(');
  const end = source.indexOf('    _spHomeLoadPresence(container, user);', start);
  if (logoStart < 0 || logoEnd < logoStart || start < 0 || end < start) throw new Error('Entrada não localizada');
  const container = {};
  const translations = {};
  const dictionary = lang === 'en' ? '../js/i18n-en.js' : '../js/i18n-pt.js';
  new Function('window', fs.readFileSync(require.resolve(dictionary), 'utf8'))({ _translations:translations });
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const window = { CasualStatsCore, _lang:lang, _safeHtml:escape, _firstNameOnly:n => n, AppStore:{
    currentUser:{uid:'test',displayName:name}, getMyParticipations:() => tournaments, getMyOrganized:() => []
  }};
  new Function('window','container','_t','localStorage',source.slice(logoStart,logoEnd) + source.slice(source.indexOf('function _dashboardTimestamp('), source.indexOf('function renderDashboard(')) + source.slice(start,end) + '\n}\n_spHomeRender(container);')(
    window, container, (key, values) => (translations[lang][key] || key).replace(/\{(\w+)\}/g, (token, field) => values?.[field] ?? token),
    {getItem: () => casualMatch ? JSON.stringify([casualMatch].flat().map(casualFixture)) : null});
  return container.innerHTML;
}
module.exports = {renderHome};
