'use strict';

const { digest } = require('../functions-autodraw/court-readiness-digests');
const { checkTargetedPublication } = require('./backend-publication-core');

const REQUIRED_FUNCTIONS = Object.freeze([
  'endMatchOnCourt'
]);
const REGIONS = Object.freeze({
  v2:['us-east1', 'us-east4', 'us-south1'],
  v3:['us-east1', 'us-east4', 'us-south1', 'us-central1', 'southamerica-east1']
});

function validateFunctionSet(manifest) {
  const names = manifest && manifest.functions;
  if (!Array.isArray(names) || !names.length ||
      new Set(names).size !== names.length || REQUIRED_FUNCTIONS.some(name => !names.includes(name))) {
    throw new Error('manifesto deve incluir endMatchOnCourt, sem duplicatas');
  }
}

function regionalRows(rows, version, sourceCommit, sourceDigest) {
  if (!Array.isArray(rows)) throw new Error(`manifesto regional ${version} inválido`);
  const serviceName = `sp-op-end-court-${version}`;
  const targetRows = rows.filter(row => row && row.name === serviceName && row.target === 'endMatchOnCourt');
  const expectedRegions = REGIONS[version];
  if (targetRows.length !== expectedRegions.length) throw new Error(`manifesto ${version} incompleto ou duplicado`);
  const byRegion = new Map();
  for (const row of targetRows) {
    if (!expectedRegions.includes(row.region) || byRegion.has(row.region)) {
      throw new Error(`região ${version} inválida ou duplicada: ${row.region}`);
    }
    if (row.commit !== sourceCommit || row.sourceDigest !== sourceDigest ||
        !String(row.image || '').includes('@sha256:') || !/^https:\/\//.test(row.url || '') ||
        !row.revision || row.env?.SP_SOURCE_DIGEST !== sourceDigest ||
        row.env?.SP_OPERATION_REGION !== row.region) {
      throw new Error(`revisão regional ${version}/${row.region} não confere com a fonte validada`);
    }
    byRegion.set(row.region, row);
  }
  if (expectedRegions.some(region => !byRegion.has(region))) {
    throw new Error(`manifesto ${version} não cobre todas as regiões esperadas`);
  }
  return targetRows;
}

function compatibleContract(regionalManifests, publicConfigs, sourceCommit, sourceDigest) {
  const contracts = Object.keys(REGIONS).map(version => {
    const rows = regionalRows(regionalManifests[version], version, sourceCommit, sourceDigest);
    const config = publicConfigs[version]?.services?.[rows[0].name];
    if (!digest(config?.digest) || !digest(config?.centralSourceDigest) || rows.some(row =>
      row.url !== config.urls?.[row.region] || row.compat?.source !== config.digest ||
      row.compat?.central !== config.centralSourceDigest)) {
      throw new Error('Contrato de cliente diverge das revisões servidas: ' + version);
    }
    return {sourceDigest:config.digest,centralSourceDigest:config.centralSourceDigest};
  });
  if (contracts[0].sourceDigest !== contracts[1].sourceDigest ||
      contracts[0].centralSourceDigest !== contracts[1].centralSourceDigest) {
    throw new Error('Contratos v2 e v3 divergem');
  }
  return contracts[0];
}

function buildReadyDocument({ requiredManifest, receipt, exportedNames, regionalManifests,
  sourceDigest, centralSourceDigest, publicConfigs }) {
  validateFunctionSet(requiredManifest);
  const sourceCommit = requiredManifest.backendCommit;
  if (!/^[a-f0-9]{40}$/.test(sourceCommit || '') ||
      !/^[a-f0-9]{64}$/.test(sourceDigest || '') ||
      !/^[a-f0-9]{64}$/.test(centralSourceDigest || '')) {
    throw new Error('commit ou digest recalculado inválido; readiness permanece false');
  }
  const publication = checkTargetedPublication(requiredManifest, receipt, sourceCommit, exportedNames);
  if (!publication.ok || publication.verified.length !== requiredManifest.functions.length) {
    throw new Error(`publicação central não confirmada: ${publication.reason || 'conjunto incompleto'}`);
  }
  const rowsV2 = regionalRows(regionalManifests?.v2, 'v2', sourceCommit, sourceDigest);
  const rowsV3 = regionalRows(regionalManifests?.v3, 'v3', sourceCommit, sourceDigest);
  const regions = [...new Set([...rowsV2, ...rowsV3].map(row => row.region))];
  const expectedUnion = [...new Set([...REGIONS.v2, ...REGIONS.v3])];
  if (regions.length !== expectedUnion.length || expectedUnion.some(region => !regions.includes(region))) {
    throw new Error('cobertura de regiões não confere');
  }
  const protocol = publicConfigs
    ? { ...compatibleContract(regionalManifests,publicConfigs,sourceCommit,sourceDigest),
      writerSourceDigest:sourceDigest,writerCentralSourceDigest:centralSourceDigest }
    : {sourceDigest,centralSourceDigest};
  return { ready:true, ...protocol, sourceCommit,
    verifiedVersions:['v2', 'v3'], regions };
}

module.exports = { REQUIRED_FUNCTIONS, REGIONS, validateFunctionSet, regionalRows, compatibleContract, buildReadyDocument };
