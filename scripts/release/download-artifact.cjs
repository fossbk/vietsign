const fs = require('node:fs'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const {Readable, Transform} = require('node:stream'), {pipeline} = require('node:stream/promises');
const policy = require('./policy.cjs');
async function download(file, {fetcher = fetch, env = process.env} = {}) {
  assert.match(env.GITHUB_REPOSITORY || '', /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
  const id = policy.id(env.ARTIFACT_ID);
  assert.match(env.ARTIFACT_DIGEST || '', /^sha256:[a-f0-9]{64}$/);
  assert.ok(env.GITHUB_TOKEN, 'Read-only Actions token required');
  assert.ok(!fs.existsSync(file), 'Do not overwrite downloaded artifact');
  // fetch strips Authorization when GitHub redirects to the artifact storage origin.
  const response = await fetcher(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/artifacts/${id}/zip`, {
    headers: {Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
    signal: AbortSignal.timeout(600000),
  });
  assert.equal(response.status, 200, 'Artifact download failed');
  const hash = crypto.createHash('sha256');
  try {
    await pipeline(Readable.fromWeb(response.body), new Transform({transform(chunk, encoding, callback) {hash.update(chunk); callback(null, chunk);}}), fs.createWriteStream(file, {flags: 'wx'}));
    assert.equal(`sha256:${hash.digest('hex')}`, env.ARTIFACT_DIGEST, 'GitHub artifact digest mismatch; refusing extraction');
  } catch (error) {fs.rmSync(file, {force: true}); throw error;}
}
if (require.main === module) download(process.argv[2]).catch(error => {console.error(error.message); process.exitCode = 1;});
module.exports = {download};
