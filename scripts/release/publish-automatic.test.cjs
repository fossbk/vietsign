const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {plan, publishAutomatic} = require('./publish-automatic.cjs');
const sha = 'a'.repeat(40), imageId = 'sha256:' + 'b'.repeat(64), digest = 'sha256:' + 'c'.repeat(64);
const versions = {backend: '1.1.70', frontend: '1.1.86'};
const environment = () => ({GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', RELEASE_SHA: sha,
  PUBLISH_HEAD_SHA: sha, GITHUB_REPOSITORY: 'owner/repo', DOCKERHUB_USERNAME: 'owner'});
const manifest = () => ({sha, repository: 'owner/repo', runId: '123', runAttempt: '1',
  images: Object.fromEntries(['backend', 'frontend'].map(kind => [kind, {imageId, localTag: `vietsign-ci-${kind}:sha-${sha}`}]))});
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vietsign-auto-publication-'));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const calls = [];
  return {dir, calls, options: {env: environment(), versions, verify: async () => manifest(),
    run: args => calls.push(args), lookup: async () => ({digest, imageId})}};
}

test('restores original repositories and tags, with optional namespace override', () => {
  const items = plan(manifest(), versions, environment());
  assert.equal(items[0].repository, 'owner/vietsign-be');
  assert.equal(items[1].repository, 'owner/vietsign-fe');
  assert.deepEqual(items[0].tags, ['aaaaaaa', 'v1.1.70', 'latest']);
  assert.deepEqual(items[1].tags, ['aaaaaaa', 'v1.1.86', 'latest']);
  assert.equal(plan(manifest(), versions, {...environment(), DOCKERHUB_NAMESPACE: 'team'})[0].repository, 'team/vietsign-be');
});

test('PR, wrong branch, outdated commit, foreign bundle and invalid version cannot push', async t => {
  for (const change of [
    o => o.env.GITHUB_EVENT_NAME = 'pull_request',
    o => o.env.GITHUB_REF = 'refs/heads/feature',
    o => o.env.PUBLISH_HEAD_SHA = 'd'.repeat(40),
    o => o.env.RELEASE_SHA = 'invalid',
    o => o.env.GITHUB_REPOSITORY = 'other/repo',
    o => o.verify = async () => ({...manifest(), sha: 'd'.repeat(40)}),
    o => o.versions = {...versions, frontend: 'bad version'},
    o => o.env.DOCKERHUB_NAMESPACE = '../bad',
  ]) {
    const {dir, calls, options} = fixture(t);
    change(options);
    await assert.rejects(publishAutomatic(dir, options));
    assert.equal(calls.length, 0);
  }
});

test('checksum/identity verification failure prevents all writes', async t => {
  const {dir, calls, options} = fixture(t);
  options.verify = async () => {throw Error('checksum mismatch');};
  await assert.rejects(publishAutomatic(dir, options), /checksum/);
  assert.equal(calls.length, 0);
});

test('publishes tested local images without rebuild and records all six registry digests', async t => {
  const {dir, calls, options} = fixture(t);
  options.env.GITHUB_STEP_SUMMARY = path.join(dir, 'summary.md');
  const result = await publishAutomatic(dir, options);
  assert.equal(result.status, 'complete');
  assert.equal(calls.filter(args => args[0] === 'push').length, 6);
  assert.ok(calls.every(args => ['tag', 'push'].includes(args[0])));
  assert.equal(calls[0][1], manifest().images.backend.localTag);
  assert.equal(result.images.frontend.tags.at(-1).reference, 'owner/vietsign-fe@' + digest);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'automatic-publication.json'))), result);
  assert.match(fs.readFileSync(options.env.GITHUB_STEP_SUMMARY, 'utf8'), /No pod rollout/);
});

test('manual run on main retains original build-and-push behavior', async t => {
  const {dir, options} = fixture(t);
  options.env.GITHUB_EVENT_NAME = 'workflow_dispatch';
  assert.equal((await publishAutomatic(dir, options)).status, 'complete');
});

test('automatic publication accepts containerd manifest IDs and records all tags', async t => {
  const {dir, calls, options} = fixture(t);
  const m = manifest(); for (const image of Object.values(m.images)) image.imageId = digest;
  options.verify = async () => m;
  const result = await publishAutomatic(dir, options);
  assert.equal(result.status, 'complete');
  assert.equal(calls.filter(args => args[0] === 'push').length, 6);
  assert.equal(result.images.backend.tags.length, 3);
  assert.equal(result.images.frontend.tags.at(-1).reference, 'owner/vietsign-fe@' + digest);
});

test('partial failure retains confirmed backend references and retry can finish', async t => {
  const {dir, calls, options} = fixture(t);
  options.run = args => {calls.push(args); if (args[0] === 'push' && args[1].includes('vietsign-fe:')) throw Error('network failed');};
  await assert.rejects(publishAutomatic(dir, options), /network failed/);
  const partial = JSON.parse(fs.readFileSync(path.join(dir, 'automatic-publication.json')));
  assert.equal(partial.status, 'incomplete');
  assert.equal(partial.images.backend.tags.length, 3);
  assert.equal(partial.images.frontend.tags.length, 0);
  options.run = args => calls.push(args);
  assert.equal((await publishAutomatic(dir, options)).status, 'complete');
});

test('registry mismatch or missing digest stops before updating any remaining tags', async t => {
  for (const value of [null, {imageId: digest, digest}, {imageId, digest: ''}]) {
    const {dir, calls, options} = fixture(t);
    options.lookup = async () => value;
    await assert.rejects(publishAutomatic(dir, options));
    assert.equal(calls.filter(args => args[0] === 'push').length, 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'automatic-publication.json'))).status, 'incomplete');
  }
});
