const test = require('node:test');
const assert = require('node:assert/strict');
const dbPath = require.resolve('../src/db');
let row, allowed, writes, requests;
const db = { execute: async (sql, params) => {
    requests.push(sql);
    if (sql.startsWith('SELECT progress_id')) return [row ? [{ progress_id: 7, user_id: 1, result_source: 'server' }] : []];
    if (sql.startsWith('SELECT code')) return [[{ code: allowed ? 'ADMIN' : 'STUDENT' }]];
    if (sql.startsWith('SELECT attempt_id')) return [[row]];
    if (sql.startsWith('UPDATE curriculum_game_progress')) { writes.push(params); return [{ affectedRows: 1 }]; }
    throw new Error('Unexpected query: ' + sql);
} };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
const { updateFeedback } = require('../src/features/curriculum/services/curriculum.services');
test.beforeEach(() => { row = { attempt_id: 'versioned-attempt', game_type: 'VideoPracticeRecorder' }; allowed = true; writes = []; requests = []; });

test('legacy feedback endpoint cannot overwrite versioned recording feedback', async () => {
    const before = structuredClone(row);
    await assert.rejects(() => updateFeedback(7, 'overwrite', 6), e => e.status === 410 && /từng mục/.test(e.message));
    assert.deepEqual(writes, []);
    assert.deepEqual(row, before);
});
test('authorization is checked before disclosing versioned submission details', async () => {
    allowed = false;
    await assert.rejects(() => updateFeedback(7, 'overwrite', 2), e => e.status === 403);
    assert.ok(!requests.some(sql => sql.startsWith('SELECT attempt_id')));
    assert.deepEqual(writes, []);
});
test('authorized feedback on an unversioned recording remains supported', async () => {
    row.attempt_id = null;
    assert.deepEqual(await updateFeedback(7, 'legacy feedback', 6), { progressId: 7, teacherFeedback: 'legacy feedback' });
    assert.deepEqual(writes, [['legacy feedback', 7]]);
});
test('non-recording feedback and existing validation remain compatible', async () => {
    row.game_type = 'ChoiceQuizGame';
    await updateFeedback(7, 'quiz feedback', 6);
    assert.equal(writes.length, 1);
    await assert.rejects(() => updateFeedback(7, null, 6), e => e.status === 400);
    row = null;
    await assert.rejects(() => updateFeedback(7, 'missing', 6), e => e.status === 404);
    assert.equal(writes.length, 1);
});
