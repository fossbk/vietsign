const test = require('node:test');
const assert = require('node:assert/strict');

let config, role, activityLevel, published, snapshots;
const c = require('../src/features/curriculum/services/curriculumContent.service');
const conn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, params) => {
        const version = {
            version_id: 11,
            publication_status: published ? 'published' : 'draft',
            content_hash: c.hash(config),
            config,
        };
        if (sql.startsWith('SELECT a.*,l.content_status')) {
            return [[{
                activity_id: 1,
                activity_level: activityLevel,
                is_active: 1,
                lesson_active: 1,
                content_status: published ? 'ready' : 'drafting',
                game_type: config.game_type,
            }]];
        }
        if (sql.startsWith('SELECT * FROM curriculum_attempt WHERE user_id')) return [[]];
        if (sql.includes("publication_status='published'")) return [published ? [version] : []];
        if (sql.includes("publication_status='draft'") || sql.startsWith('SELECT * FROM curriculum_activity_version WHERE version_id')) return [[version]];
        if (sql.startsWith('SELECT code FROM user')) return [[role ? { code: role } : undefined].filter(Boolean)];
        if (sql.startsWith('SELECT a.*, i.approval_status')) return [[{ asset_id: 1, verification_status: 'verified', approval_status: 'approved', playable_url: '/sample.png' }]];
        if (sql.startsWith('INSERT INTO curriculum_attempt(')) { snapshots.push(JSON.parse(params[6])); return [{ affectedRows: 1 }]; }
        if (sql.startsWith('INSERT INTO curriculum_attempt_class')) return [{ affectedRows: 1 }];
        if (sql.startsWith('SELECT * FROM curriculum_attempt_answer')) return [[]];
        throw new Error('Unexpected query: ' + sql);
    },
};

function mock(modulePath, exports) {
    const file = require.resolve(modulePath);
    require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

mock('../src/db', { getConnection: async () => conn, execute: conn.execute });
mock('../src/features/curriculum/services/curriculumReview.service', {
    practiceForStart: async () => ({ version_id: 11 }),
    projection: async () => null,
});
mock('../src/features/curriculum/services/curriculumGroup.service', {
    scopedConfig: async (_conn, _id, value) => value,
});

const access = require('../src/features/curriculum/services/curriculumAccess.service');
const attempts = require('../src/features/curriculum/services/curriculumAttempt.service');
const rounds = require('../src/features/curriculum/services/curriculumRounds.service');

const originalFlag = process.env.CURRICULUM_STUDENT_DRAFT_ACCESS;

test.beforeEach(() => {
    delete process.env.CURRICULUM_STUDENT_DRAFT_ACCESS;
    role = 'STUDENT';
    activityLevel = 'T';
    published = false;
    snapshots = [];
    config = {
        runtime_version: 2,
        game_type: 'ChoiceQuizGame',
        sourcePackage: { phase: 'G3A', privateMetadata: 'do not project' },
        draftNotices: ['Media approval pending'],
        source_refs: [{ source: 'synthetic' }],
        asset_ids: [1],
        rounds: [
            { id: 'first', title: 'First' },
            { id: 'second', title: 'Second', unlockAfterRound: 'first', unlockCondition: 'answered_all' },
        ],
        tasks: ['first', 'second'].map(id => ({
            id,
            roundId: id,
            kind: 'choice',
            label: 'secret answer',
            prompt: { type: 'text', content: 'Choose' },
            options: [
                { id: 'a', presentation: { type: 'text', content: 'A' } },
                { id: 'b', presentation: { type: 'text', content: 'B' } },
            ],
            correct: ['a'],
        })),
        policy: { status: 'approved', completion: 'all_correct', max_retries: 1, star_thresholds: null, ai_enabled: false },
    };
});

test.after(() => {
    if (originalFlag === undefined) delete process.env.CURRICULUM_STUDENT_DRAFT_ACCESS;
    else process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = originalFlag;
});

test('access capabilities stay closed for students by default and enable only student T-level draft play when flagged', async () => {
    assert.equal(access.studentDraftAccessEnabled(), false);
    assert.deepEqual(await access.capabilities(1), { role: 'student', canPreview: false, canStudentOpenDraft: false });

    process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = 'true';
    assert.equal(access.studentDraftAccessEnabled(), true);
    assert.deepEqual(await access.capabilities(1), { role: 'student', canPreview: false, canStudentOpenDraft: true });
    assert.equal(await access.canPreview(1), false);

    role = 'TEACHER';
    assert.deepEqual(await access.capabilities(2), { role: 'teacher', canPreview: true, canStudentOpenDraft: false });

    role = 'USER';
    assert.deepEqual(await access.capabilities(3), { role: 'user', canPreview: false, canStudentOpenDraft: false });

    role = '';
    assert.deepEqual(await access.capabilities(4), { role: '', canPreview: false, canStudentOpenDraft: false });
});

test('when CURRICULUM_STUDENT_DRAFT_ACCESS=true, student can start T-level draft without previewNavigation, draftNotices, or unlocked rounds', async () => {
    process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = 'true';
    config.previewNavigation = true;
    const before = c.hash(config);

    const a = await attempts.start(1, 1, { requestId: 'student-t-draft', previewNavigation: true });
    assert.equal(a.isPreview, true);
    assert.equal(a.config.previewNavigation, undefined);
    assert.equal(a.config.draftNotices, undefined);
    assert.equal(a.config.sourcePackage, undefined);
    assert.equal(a.config.rounds[0].available, true);
    assert.equal(a.config.rounds[1].available, false);
    assert.equal(a.config.tasks[0].label, undefined);
    assert.equal(snapshots.length, 1);
    assert.equal(snapshots[0].previewNavigation, undefined);
    assert.equal(c.hash(config), before);
    assert.throws(
        () => rounds.grade(snapshots[0], snapshots[0].tasks[1], { choiceIds: snapshots[0].tasks[1].correct }, []),
        e => e.status === 409
    );
});

test('when CURRICULUM_STUDENT_DRAFT_ACCESS=true, student still cannot start C/H group drafts directly', async () => {
    process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = 'true';
    for (const level of ['C', 'H']) {
        activityLevel = level;
        await assert.rejects(
            () => attempts.start(1, 1, { requestId: `student-${level}` }),
            e => e.status === 403
        );
    }
    assert.deepEqual(snapshots, []);
});

test('when CURRICULUM_STUDENT_DRAFT_ACCESS is false or unset, student cannot start T-level draft', async () => {
    await assert.rejects(
        () => attempts.start(1, 1, { requestId: 'student-blocked-unset' }),
        e => e.status === 403
    );
    process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = 'false';
    await assert.rejects(
        () => attempts.start(1, 1, { requestId: 'student-blocked-false' }),
        e => e.status === 403
    );
    assert.deepEqual(snapshots, []);
});

test('teacher draft preview retains previewNavigation and draftNotices regardless of student flag', async () => {
    process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = 'true';
    role = 'TEACHER';
    const a = await attempts.start(2, 1, { requestId: 'teacher-preview' });
    assert.equal(a.isPreview, true);
    assert.equal(a.config.previewNavigation, true);
    assert.ok(a.config.rounds.every(r => r.available));
    assert.deepEqual(a.config.draftNotices, config.draftNotices);
});
