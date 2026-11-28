const assert = require('node:assert/strict');
const SHA = /^[a-f0-9]{40}$/, DIGEST = /^sha256:[a-f0-9]{64}$/;
function sha(value) { assert.match(value || '', SHA, 'Expected full lowercase commit SHA'); return value; }
function id(value) { assert.match(String(value || ''), /^[1-9][0-9]*$/, 'Expected positive run ID/attempt'); return String(value); }
function namespace(value) { assert.match(value || '', /^[a-z0-9][a-z0-9_-]{1,38}$/, 'Invalid Docker Hub namespace'); return value; }
const tag = value => 'sha-' + sha(value);
const localImage = (kind, value) => { assert.ok(['backend', 'frontend'].includes(kind)); return `vietsign-ci-${kind}:${tag(value)}`; };
function candidate({run, workflow, jobs, artifacts, repository, expectedSha}) {
  sha(expectedSha);
  assert.equal(workflow.path, '.github/workflows/ci-cd.yml');
  assert.equal(run.workflow_id, workflow.id);
  assert.equal(run.repository.full_name, repository);
  assert.equal(run.head_repository.full_name, repository);
  assert.equal(run.head_branch, 'main');
  assert.ok(['push', 'workflow_dispatch'].includes(run.event), 'Only trusted main CI events can publish');
  assert.equal(run.head_sha, expectedSha);
  assert.equal(run.status, 'completed'); assert.equal(run.conclusion, 'success');
  id(run.id); id(run.run_attempt);
  for (const name of ['verify', 'images']) {
    // Caller uses the attempt-specific endpoint; run_attempt is not in all job responses.
    const found = jobs.filter(job => job.name === name);
    assert.equal(found.length, 1, `Missing/duplicate current-attempt ${name} job`);
    assert.equal(found[0].run_id, run.id);
    assert.equal(found[0].head_sha, expectedSha);
    assert.equal(found[0].status, 'completed');
    if (found[0].run_attempt !== undefined) assert.equal(found[0].run_attempt, run.run_attempt);
    assert.equal(found[0].conclusion, 'success', `${name} must pass, not skip`);
  }
  const name = `release-images-${expectedSha}-${run.id}-${run.run_attempt}`;
  const found = artifacts.filter(a => a.name === name && !a.expired);
  assert.equal(found.length, 1, 'Expected exactly one non-expired candidate artifact');
  assert.equal(found[0].workflow_run?.id, run.id);
  assert.equal(found[0].workflow_run?.head_sha, expectedSha);
  assert.match(found[0].digest || '', DIGEST, 'Artifact has no integrity digest');
  return {artifactId: id(found[0].id), artifactDigest: found[0].digest, runAttempt: id(run.run_attempt)};
}
function manifest(value, expected) {
  assert.equal(value.schema, 1); sha(value.sha);
  for (const field of ['sha', 'repository', 'runId', 'runAttempt']) assert.equal(String(value[field]), String(expected[field]), `Candidate ${field} mismatch`);
  assert.deepEqual(Object.keys(value.images).sort(), ['backend', 'frontend']);
  for (const kind of ['backend', 'frontend']) {
    const item = value.images[kind];
    assert.equal(item.file, `${kind}.tar`);
    assert.equal(item.localTag, localImage(kind, value.sha));
    assert.match(item.sha256 || '', /^[a-f0-9]{64}$/);
    assert.match(item.imageId || '', DIGEST);
    assert.equal(item.platform, 'linux/amd64');
  }
  return value;
}
function imageIdentity(info, expectedSha, expectedId) {
  assert.equal(info.Id, expectedId); assert.equal(info.Os, 'linux'); assert.equal(info.Architecture, 'amd64');
  assert.equal(info.Config.Labels['org.opencontainers.image.revision'], expectedSha);
  assert.ok(info.Config.User && !['root', '0'].includes(info.Config.User.split(':')[0]), 'Production image must run non-root');
}
function remoteIdentity(remote, imageId) {
  if (remote === null) return 'absent';
  assert.match(imageId || '', DIGEST);
  assert.match(remote.digest || '', DIGEST);
  assert.match(remote.imageId || '', DIGEST);
  // Classic Docker reports the config digest as inspect.Id. The containerd
  // image store can report the single-platform manifest digest instead.
  // Both are content-addressed identities of the tested image; require an
  // exact match to one, never accept an unrelated or malformed digest.
  assert.ok(remote.imageId === imageId || remote.digest === imageId,
    'SHA tag already exists with different image bytes; refusing overwrite');
  return 'reuse';
}
module.exports = {sha, id, namespace, tag, localImage, candidate, manifest, imageIdentity, remoteIdentity};
