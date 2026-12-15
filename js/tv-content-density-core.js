(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScoreplaceTvContentDensity = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var KEYS = ['courts', 'rankings', 'results', 'upcoming'];
  var VALUES = ['compact', 'normal', 'large'];
  function defaults() { return {courts:'normal',rankings:'normal',results:'normal',upcoming:'normal'}; }
  function normalize(input) {
    if (input == null) return defaults();
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.getPrototypeOf(input) !== Object.prototype) throw new Error('Densidade inválida.');
    if (Object.keys(input).length > KEYS.length || Object.keys(input).some(function (key) { return !KEYS.includes(key); })) throw new Error('Seção de TV desconhecida.');
    var output = defaults();
    KEYS.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(input,key)) {
        if (!VALUES.includes(input[key])) throw new Error('Densidade inválida para ' + key + '.');
        output[key] = input[key];
      }
    });
    return output;
  }
  return {KEYS:KEYS,VALUES:VALUES,defaults:defaults,normalize:normalize};
});
