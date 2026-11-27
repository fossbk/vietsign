// Compatibility publisher for the original main -> Docker Hub flow.
// Uses the images already built and smoke-tested by CI; never builds or touches DBs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const policy = require('./policy.cjs');
const bundle = require('./image-bundle.cjs');
const {remote} = require('./publish.cjs');

function plan(manifest, versions, env) {
  assert.ok(['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME), 'Only push/manual CI can publish');
  assert.equal(env.GITHUB_REF, 'refs/heads/main', 'Only main can publish');
  const sha = policy.sha(env.RELEASE_SHA);
  assert.equal(env.PUBLISH_HEAD_SHA, sha, 'Refusing publication from an outdated main commit');
  assert.equal(manifest.sha, sha, 'Candidate SHA mismatch');
  assert.equal(manifest.repository, env.GITHUB_REPOSITORY, 'Candidate repository mismatch');
  const namespace = policy.namespace(env.DOCKERHUB_NAMESPACE || env.DOCKERHUB_USERNAME);
  // Validate BOTH package versions before writing either repository.
  return ['backend', 'frontend'].map(kind => {
    const version = versions[kind];
    assert.match(version || '', /^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$/, `Invalid ${kind} Docker version`);
    assert.ok(version.length < 127, 'Docker tag is too long');
    return {
      kind,
      repository: `${namespace}/vietsign-${kind === 'backend' ? 'be' : 'fe'}`,
      // Match the original checkout's default seven-character short SHA tag.
      tags: [sha.slice(0, 7), `v${version}`, 'latest'],
      image: manifest.images[kind],
    };
  });
}

async function publishAutomatic(dir, {
  env = process.env,
  versions = Object.fromEntries(['backend', 'frontend'].map(kind => [kind, require(`../../${kind}/package.json`).version])),
  verify = bundle.verify,
  run = bundle.docker,
  lookup = remote,
} = {}) {
  const manifest = await verify(dir, false);
  const items = plan(manifest, versions, env);
  const record = {schema: 1, mode: 'automatic-compatibility', sha: manifest.sha,
    sourceRunId: manifest.runId, sourceRunAttempt: manifest.runAttempt, status: 'incomplete', images: {}};
  const save = () => fs.writeFileSync(path.join(dir, 'automatic-publication.json'), JSON.stringify(record, null, 2) + '\n');
  save();
  try {
    for (const item of items) {
      const published = record.images[item.kind] = {imageId: item.image.imageId, tags: []};
      for (const tag of item.tags) {
        const reference = `${item.repository}:${tag}`;
        run(['tag', item.image.localTag, reference]);
        run(['push', reference]);
        const confirmed = await lookup(item.repository, tag);
        assert.ok(confirmed, 'Published image missing from registry');
        assert.equal(confirmed.imageId, item.image.imageId, 'Published image differs from tested image');
        assert.match(confirmed.digest || '', /^sha256:[a-f0-9]{64}$/, 'Missing registry digest');
        published.tags.push({tag: reference, digest: confirmed.digest, reference: `${item.repository}@${confirmed.digest}`});
        save();
      }
    }
    record.status = 'complete';
    save();
    if (env.GITHUB_STEP_SUMMARY) {
      fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `## Automatic image publication: ${manifest.sha}\n\n` +
        Object.entries(record.images).map(([kind, item]) => `- ${kind}: \`${item.tags.at(-1).reference}\``).join('\n') +
        '\n\nCompatibility tags updated. No pod rollout, migration or content import was performed by this workflow.\n');
    }
    return record;
  } catch (error) {
    save();
    throw error;
  }
}

if (require.main === module) publishAutomatic(process.argv[2]).catch(error => {console.error(error.message); process.exitCode = 1;});
module.exports = {plan, publishAutomatic};
