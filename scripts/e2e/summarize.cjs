// Persist a credential-free index of an existing run, never raw traces/requests.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const runId = process.argv[2];
assert.match(runId || '', /^[a-f0-9]{16}$/, 'Supply the runId printed by the runner');
const source = path.join(root, 'frontend/test-results/web', runId);
const report = JSON.parse(fs.readFileSync(path.join(source, 'results.json'), 'utf8'));
const environment = JSON.parse(fs.readFileSync(path.join(source, 'environment.json'), 'utf8'));
const cleanup = JSON.parse(fs.readFileSync(path.join(source, 'cleanup.json'), 'utf8'));
const tests = [];
function walk(suite) {
  for (const spec of suite.specs || []) {
    for (const test of spec.tests) {
      const result = test.results.at(-1);
      tests.push({ title: spec.title, file: spec.file.replaceAll('\\', '/'),
        kind: spec.title.includes('@api') ? 'supporting-api' : 'browser-ui',
        outcome: test.status, status: result?.status || 'notRun',
        attempts: test.results.length, durationMs: test.results.reduce((n, r) => n + r.duration, 0) });
    }
  }
  for (const child of suite.suites || []) walk(child);
}
walk(report);
const counts = {};
for (const test of tests) counts[test.status] = (counts[test.status] || 0) + 1;
const output = { runId, mode: environment.mode, bundler: environment.bundler || 'turbopack', createdAt: environment.createdAt,
  commit: environment.commit, sourceManifestSha256: environment.sourceManifestSha256,
  schema: environment.schema, counts, tests,
  cleanupVerified: cleanup.containers.length === (environment.containers?.length || 2) &&
    cleanup.containers.every(c => c.removed && (!environment.containers || environment.containers.includes(c.name))),
  rawArtifacts: `frontend/test-results/web/${runId}/`,
  limits: ['Only the test cases listed in this report', 'Chromium desktop', 'No live AI/Supabase; email tested only via local SMTP capture', 'No physical device checks', 'Not a production release sign-off'],
};
const destination = path.join(root, 'docs/e2e/runs', `${runId}.json`);
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, JSON.stringify(output, null, 2) + '\n');
console.log(JSON.stringify({ runId, counts, cleanupVerified: output.cleanupVerified, output: path.relative(root, destination) }));
