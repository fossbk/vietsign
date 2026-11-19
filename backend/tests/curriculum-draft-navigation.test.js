const test = require('node:test'), assert = require('node:assert/strict');
let config, role, published, snapshots;
const c = require('../src/features/curriculum/services/curriculumContent.service');
const conn = {
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {},
    execute: async (sql, params) => {
        const version = { version_id: 11, publication_status: published ? 'published' : 'draft', content_hash: c.hash(config), config };
        if (sql.startsWith('SELECT a.*,l.content_status')) return [[{ activity_id: 1, is_active: 1, lesson_active: 1, content_status: published ? 'ready' : 'drafting', game_type: config.game_type }]];
        if (sql.startsWith('SELECT * FROM curriculum_attempt WHERE user_id')) return [[]];
        if (sql.includes("publication_status='published'")) return [published ? [version] : []];
        if (sql.includes("publication_status='draft'") || sql.startsWith('SELECT * FROM curriculum_activity_version WHERE version_id')) return [[version]];
        if (sql.startsWith('SELECT code FROM user')) return [[{ code: role }]];
        if (sql.startsWith('SELECT a.*, i.approval_status')) return [[{ asset_id: 1, verification_status: 'verified', approval_status: 'approved', playable_url: '/sample.png' }]];
        if (sql.startsWith('INSERT INTO curriculum_attempt(')) { snapshots.push(JSON.parse(params[6])); return [{ affectedRows: 1 }]; }
        if (sql.startsWith('INSERT INTO curriculum_attempt_class')) return [{ affectedRows: 1 }];
        if (sql.startsWith('SELECT * FROM curriculum_attempt_answer')) return [[]];
        throw new Error('Unexpected query: ' + sql);
    }
};
function mock(module, exports) { const file = require.resolve(module); require.cache[file] = { id: file, filename: file, loaded: true, exports }; }
mock('../src/db', { getConnection: async () => conn });
mock('../src/features/curriculum/services/curriculumReview.service', {
    practiceForStart: async () => ({ version_id: 11 }), projection: async () => null
});
mock('../src/features/curriculum/services/curriculumGroup.service', { scopedConfig: async (_conn, _id, value) => value });
const attempts = require('../src/features/curriculum/services/curriculumAttempt.service');
const rounds = require('../src/features/curriculum/services/curriculumRounds.service');
test.beforeEach(() => {
    role = 'TEACHER'; published = false; snapshots = [];
    config = {
        runtime_version: 2, game_type: 'ChoiceQuizGame', sourcePackage: { phase: 'G3A', privateMetadata: 'do not project' },
        draftNotices: ['Media approval pending'], source_refs: [{ source: 'synthetic' }], asset_ids: [1],
        rounds: [{ id: 'first', title: 'First' }, { id: 'second', title: 'Second', unlockAfterRound: 'first', unlockCondition: 'answered_all' }],
        tasks: ['first', 'second'].map(id => ({ id, roundId: id, kind: 'choice', label: 'secret answer', prompt: { type: 'text', content: 'Choose' }, options: [{ id: 'a', presentation: { type: 'text', content: 'A' } }, { id: 'b', presentation: { type: 'text', content: 'B' } }], correct: ['a'] })),
        policy: { status: 'approved', completion: 'all_correct', max_retries: 1, star_thresholds: null, ai_enabled: false }
    };
});

test('teacher draft preview opens all rounds without editing content or exposing answer labels', async () => {
    const before = c.hash(config), a = await attempts.start(3, 1, { requestId: 'preview' });
    assert.equal(a.isPreview, true); assert.equal(a.config.previewNavigation, true);
    assert.ok(a.config.rounds.every(r => r.available)); assert.equal(a.config.tasks[0].label, undefined);
    assert.deepEqual(a.config.sourcePackage, { phase: 'G3A' }); assert.deepEqual(a.config.draftNotices, config.draftNotices);
    assert.equal(c.hash(config), before); assert.equal(snapshots.length, 1);
    const task = snapshots[0].tasks[1], feedback = rounds.grade(snapshots[0], task, { choiceIds: task.correct }, []);
    assert.equal(feedback.correct, true);
    const partial = rounds.summarize(snapshots[0], [{ task_id: task.id, response: feedback }]);
    assert.equal(partial.answered, 1); assert.equal(partial.required, 2); assert.equal(partial.isCompleted, 0);
});
test('student cannot request personal draft navigation', async () => {
    role = 'STUDENT';
    await assert.rejects(() => attempts.start(1, 1, { requestId: 'student', previewNavigation: true }), e => e.status === 403);
    assert.deepEqual(snapshots, []);
});
test('class attempts strip a stored preview flag and keep round locks and draft notes private', async () => {
    role = 'STUDENT'; config.previewNavigation = true; const before = c.hash(config);
    const a = await attempts.start(1, 1, { requestId: 'class' }, { practiceId: 'assigned' });
    assert.equal(a.isPreview, true); assert.equal(a.config.previewNavigation, undefined); assert.equal(a.config.rounds[1].available, false);
    assert.equal(a.config.draftNotices, undefined); assert.equal(a.config.sourcePackage, undefined);
    assert.equal(snapshots[0].previewNavigation, undefined); assert.equal(c.hash(config), before);
    assert.throws(() => rounds.grade(snapshots[0], snapshots[0].tasks[1], { choiceIds: snapshots[0].tasks[1].correct }, []), e => e.status === 409);
});
test('published content cannot enable preview navigation and ordinary students retain locks', async () => {
    assert.throws(() => c.validate({ ...config, previewNavigation: true }, true), /publish/);
    published = true; role = 'STUDENT';
    const a = await attempts.start(1, 1, { requestId: 'published', previewNavigation: true });
    assert.equal(a.isPreview, false); assert.equal(a.config.previewNavigation, undefined); assert.equal(a.config.rounds[1].available, false);
});
test('unknown source phases cannot inherit preview navigation from a saved draft', async () => {
    config.sourcePackage.phase = 'unknown'; config.previewNavigation = true;
    const a = await attempts.start(3, 1, { requestId: 'unknown' });
    assert.equal(a.config.previewNavigation, undefined); assert.equal(a.config.rounds[1].available, false);
});
