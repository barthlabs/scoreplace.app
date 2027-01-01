'use strict';

const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

/** The public pair is the contract used by installed clients. */
function executionDigests(document) {
  const source = Object.hasOwn(document, 'writerSourceDigest');
  const central = Object.hasOwn(document, 'writerCentralSourceDigest');
  if (source !== central) return null;
  const regionalDigest = source ? document.writerSourceDigest : document.sourceDigest;
  const centralDigest = central ? document.writerCentralSourceDigest : document.centralSourceDigest;
  if (!digest(regionalDigest) || !digest(centralDigest)) return null;
  return {regionalDigest, centralDigest};
}

function readyForExecution(document, centralDigest, regionalDigest) {
  const actual = executionDigests(document);
  return document.ready === true && actual !== null && actual.centralDigest === centralDigest &&
    (!regionalDigest || actual.regionalDigest === regionalDigest);
}

module.exports = {digest, executionDigests, readyForExecution};
