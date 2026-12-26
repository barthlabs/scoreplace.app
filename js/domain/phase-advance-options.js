(function(root) {
  'use strict';
  const options = Object.freeze(['playin','standby','bye','exclusion']);
  if (typeof module !== 'undefined' && module.exports) module.exports = options;
  else root.SCOREPLACE_PHASE_ADVANCE_OPTIONS = options;
})(typeof window !== 'undefined' ? window : globalThis);
