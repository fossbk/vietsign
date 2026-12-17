const test = require('node:test');
const assert = require('node:assert/strict');
const mysql = require('mysql2/promise');
const { randomBytes, randomUUID } = require('node:crypto');

test('Student curriculum draft access: T-level play/resume with strict group/editor/navigation isolation', { skip: !process.env.CURRICULUM_TEST_DB_URL }, async t => {
    const url = new URL(process.env.CURRICULUM_TEST_DB_URL);
    assert.equal(url.pathname, '/curriculum_g1_test');
    assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));

    const name = `curriculum_g5b_test_${randomBytes(6).toString('hex')}`;
    const admin = await mysql.createConnection({
        host: url.hostname,
        port: Number(url.port),
        user: url.username,
        password: url.password,
    });
    await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`);
    await admin.end();
    url.pathname = '/' + name;

    const db = mysql.createPool({ uri: url.toString(), multipleStatements: true, connectionLimit: 6, charset: 'utf8mb4' });
    const dbPath = require.resolve('../src/db');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: db };
    process.env.JWT_SECRET = 'student-draft-access-test-only';

    const service = require('../src/features/curriculum/services/curriculum.services');
    const attempts = require('../src/features/curriculum/services/curriculumAttempt.service');
    const learning = require('../src/features/curriculum/services/curriculumLearning.service');
    const groups = require('../src/features/curriculum/services/curriculumGroup.service');
    const editor = require('../src/features/curriculum/services/curriculumEditor.service');
    const reviews = require('../src/features/curriculum/services/curriculumReview.service');
    const c = require('../src/features/curriculum/services/curriculumContent.service');

    const previousFlag = process.env.CURRICULUM_STUDENT_DRAFT_ACCESS;
    let server;

    try {
        await require('./helpers/curriculumG5bFixture.cjs').seed(db);
        await db.query("INSERT INTO user(user_id,code,name,is_deleted) VALUES(5,'USER','General User',0),(6,'STUDENT','Other Student',0)");

        const [[tAct]] = await db.query("SELECT * FROM curriculum_activity WHERE activity_code='L1.BT.01.T01'");
        const [[groupAct]] = await db.query("SELECT * FROM curriculum_activity WHERE activity_code='L1.GROUP.B01-B03.H.G1'");

        // Add a playable 2-round draft version on L1.BT.01.T01 to exercise round locking, answers, resume, and finalize.
        const twoRoundDraft = {
            runtime_version: 2,
            game_type: 'FlipCardViewer',
            title: 'Student draft fixture',
            sourcePackage: { phase: 'G3A' },
            draftNotices: ['Internal editorial note'],
            source_refs: [{ fixture: 'student-draft-access' }],
            asset_ids: [],
            rounds: [
                { id: 'r1', title: 'Round 1' },
                { id: 'r2', title: 'Round 2', unlockAfterRound: 'r1', unlockCondition: 'answered_all' },
            ],
            tasks: [
                { id: 'v1', roundId: 'r1', kind: 'view', label: 'Card 1', prompt: { type: 'text', content: 'A' } },
                { id: 'v2', roundId: 'r2', kind: 'view', label: 'Card 2', prompt: { type: 'text', content: 'B' } },
            ],
            policy: { status: 'approved', completion: 'viewed_all', max_retries: null, star_thresholds: null },
        };
        c.validate(twoRoundDraft);
        const [[nextVer]] = await db.execute('SELECT MAX(version_number)+1 n FROM curriculum_activity_version WHERE activity_id=?', [tAct.activity_id]);
        await db.execute(
            "INSERT INTO curriculum_activity_version(activity_id,version_number,content_hash,publication_status,config) VALUES(?,?,?,'draft',?)",
            [tAct.activity_id, nextVer.n, c.hash(twoRoundDraft), JSON.stringify(twoRoundDraft)]
        );

        await t.test('default flag OFF keeps T-level drafts closed to students', async () => {
            delete process.env.CURRICULUM_STUDENT_DRAFT_ACCESS;
            const lesson = await service.getLessonByCode('L1.BT.01', 3);
            assert.ok(lesson.activities.every(a => a.can_preview === false && a.draft_version_id === null));
            await assert.rejects(() => service.getActivityByCode('L1.BT.01.T01', 3), e => e.status === 403);
            await assert.rejects(() => attempts.start(3, tAct.activity_id, { requestId: 'blocked-off' }), e => e.status === 403);
        });

        await t.test('flag ON opens T-level lessons/activities to STUDENT with round locks, progress, resume, and no editorial privileges', async () => {
            process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = 'true';

            const lesson = await service.getLessonByCode('L1.BT.01', 3);
            assert.ok(lesson.activities.length > 0);
            assert.ok(lesson.activities.every(a => a.activity_level === 'T' && a.can_preview === true && a.draft_version_id === null));

            const activityMeta = await service.getActivityByCode('L1.BT.01.T01', 3);
            assert.equal(activityMeta.activity_id, tAct.activity_id);
            assert.equal(activityMeta.preview_version_id, null);
            assert.equal(activityMeta.game_config, null);

            const started = await attempts.start(3, tAct.activity_id, { requestId: 'student-t01-start', previewNavigation: true });
            assert.equal(started.isPreview, true);
            assert.equal(started.config.previewNavigation, undefined);
            assert.equal(started.config.draftNotices, undefined);
            assert.equal(started.config.sourcePackage, undefined);
            assert.equal(started.config.rounds[0].available, true);
            assert.equal(started.config.rounds[1].available, false);

            // Locked round 2 cannot be skipped by student
            await assert.rejects(
                () => attempts.answer(3, started.attemptId, { eventId: randomUUID(), taskId: 'v2', action: 'view' }),
                e => e.status === 409
            );

            // Answer round 1 and verify overview + resume + current-attempt unlock round 2
            await attempts.answer(3, started.attemptId, { eventId: randomUUID(), taskId: 'v1', action: 'view' });

            const midOverview = await learning.overview(3);
            assert.equal(midOverview.summary.attempted, 1);
            assert.equal(midOverview.resume.scope, 'self_study');
            assert.equal(midOverview.resume.attemptId, started.attemptId);
            assert.equal(midOverview.activities.find(a => a.activityId === tAct.activity_id).progress.attemptId, started.attemptId);

            // HTTP current-attempt resumes the student's open attempt without creating a new one
            const app = require('express')();
            app.use('/curriculum', require('../src/features/curriculum/routes/curriculum.routes'));
            server = app.listen(0, '127.0.0.1');
            await new Promise(resolve => server.once('listening', resolve));
            const jwt = require('jsonwebtoken');
            const baseUrl = `http://127.0.0.1:${server.address().port}/curriculum`;
            const authGet = async (p, id, code = 'STUDENT') => {
                const res = await fetch(baseUrl + p, {
                    headers: { Authorization: 'Bearer ' + jwt.sign({ user_id: id, code }, process.env.JWT_SECRET) },
                });
                return { status: res.status, body: await res.json() };
            };

            const resumed = await authGet(`/activities/${tAct.activity_id}/current-attempt`, 3);
            assert.equal(resumed.status, 200);
            assert.equal(resumed.body.data.attemptId, started.attemptId);
            assert.equal(resumed.body.data.config.rounds[1].available, true);

            // Another student cannot see user 3's attempt or progress
            const otherCurrent = await authGet(`/activities/${tAct.activity_id}/current-attempt`, 6);
            assert.equal(otherCurrent.status, 200);
            assert.equal(otherCurrent.body.data, null);
            await assert.rejects(() => attempts.get(6, started.attemptId), e => e.status === 403);

            // Complete round 2 and finalize: counted in learning progress, not official completion
            await attempts.answer(3, started.attemptId, { eventId: randomUUID(), taskId: 'v2', action: 'view' });
            const result = await attempts.submit(3, started.attemptId, { idempotencyKey: 'student-t01-done' });
            assert.equal(result.resultSource, 'preview');
            assert.equal(result.isCompleted, 0);
            assert.equal(result.stars, 0);

            const doneOverview = await learning.overview(3);
            assert.equal(doneOverview.summary.officialCompleted, 0);
            assert.equal(doneOverview.activities.find(a => a.activityId === tAct.activity_id).progress.status, 'viewed');
            assert.equal(doneOverview.lessons.find(l => l.lessonCode === 'L1.BT.01').attempted, 1);
        });

        await t.test('flag ON still blocks C/H groups, editor, reviews, non-student USER role, and preserves class priority + teacher preview', async () => {
            process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = 'true';

            // C/H group editorial activities remain blocked outside class practices
            await assert.rejects(() => service.getActivityByCode('L1.GROUP.B01-B03.H.G1', 3), e => e.status === 403);
            await assert.rejects(() => attempts.start(3, groupAct.activity_id, { requestId: 'student-group-denied' }), e => e.status === 403);
            assert.ok((await groups.list(3)).every(g => g.can_preview === false));
            await assert.rejects(() => groups.detail(3, 'L1.GROUP.B01-B03'), e => e.status === 403);

            // Editor and teacher reviews remain strictly blocked
            await assert.rejects(() => editor.list(3), e => e.status === 403);
            await assert.rejects(() => editor.detail(3, tAct.activity_id), e => e.status === 403);
            await assert.rejects(() => reviews.queue(3, {}), e => e.status === 403);

            // General USER role does not gain student draft access
            const userLesson = await service.getLessonByCode('L1.BT.01', 5);
            assert.ok(userLesson.activities.every(a => a.can_preview === false && a.draft_version_id === null));
            await assert.rejects(() => service.getActivityByCode('L1.BT.01.T01', 5), e => e.status === 403);

            // Class practice still outranks open self-study in learning-overview resume
            const [[t02]] = await db.query("SELECT * FROM curriculum_activity WHERE activity_code='L1.BT.01.T02'");
            const openSelf = await attempts.start(3, t02.activity_id, { requestId: 'student-t02-open' });
            assert.equal((await learning.overview(3)).resume.attemptId, openSelf.attemptId);

            const practice = await reviews.createPractice(2, { classId: 1, activityId: groupAct.activity_id, speaker: 'Speaker A', requestId: 'class-priority' });
            const afterAssign = await learning.overview(3);
            assert.equal(afterAssign.resume.scope, 'class');
            assert.equal(afterAssign.resume.practiceId, practice.practice_id);

            // Teacher retains full preview capabilities
            const teacherLesson = await service.getLessonByCode('L1.BT.01', 2);
            assert.ok(teacherLesson.activities.every(a => a.can_preview === true && a.draft_version_id !== null));
            const teacherAttempt = await attempts.start(2, tAct.activity_id, { requestId: 'teacher-preview-ok' });
            assert.equal(teacherAttempt.config.previewNavigation, true);
            assert.deepEqual(teacherAttempt.config.draftNotices, twoRoundDraft.draftNotices);
            assert.ok(teacherAttempt.config.rounds.every(r => r.available));
        });
    } finally {
        if (previousFlag === undefined) delete process.env.CURRICULUM_STUDENT_DRAFT_ACCESS;
        else process.env.CURRICULUM_STUDENT_DRAFT_ACCESS = previousFlag;
        if (server) await new Promise(resolve => server.close(resolve));
        await db.query(`DROP DATABASE \`${name}\``);
        await db.end();
    }
});
