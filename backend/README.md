# Vietsignschool_BE

## Password recovery

Apply `database/migrations/20261202_add_auth_session_version.sql` before deployment. The application also creates the session-version table on first use, following the existing schema initialization pattern. The baseline database must include `password_reset_tokens`.

Configure these server environment variables to enable `/auth/forgot-password` and `/auth/reset-password`:

```dotenv
APP_WEB_URL=https://your-web-domain.example
SMTP_HOST=smtp.your-provider.example
SMTP_PORT=587
SMTP_SECURE=false
SMTP_REQUIRE_TLS=true
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
MAIL_FROM=VietSign <noreply@your-domain.example>
```

Use port 465 with `SMTP_SECURE=true` for implicit TLS. `APP_WEB_URL` is the trusted public frontend URL; request Host/Origin headers never control reset links. Missing configuration returns 503. The E2E runner overrides all these settings with isolated localhost Mailpit; it never sends external email.

- `status=inactive` blocks new login and existing access tokens. Reactivation restores status-based access; password rotation separately invalidates all previous access tokens.
- Self password change, administrator reset and email recovery atomically update the password, increment the user's credential version and invalidate outstanding reset links. Users must log in again. Legacy access tokens without a version are accepted as version 0 until the first password rotation.
- Recovery tokens are random, stored as SHA-256 hashes, valid for 15 minutes and consumed once. Resending supersedes older links only when SMTP accepts the new message. Existing plaintext reset tokens from another implementation are not accepted by this flow.
- Requests receive the same response before account lookup and SMTP delivery. Delivery runs asynchronously in the API process; `PASSWORD_RESET_DELIVERY_FAILED` is logged without credentials or email contents. Delivery is best effort: an API restart may require a new request; SMTP acceptance is not proof of inbox delivery.
- Recovery limits are 5 requests per email and 100 recovery requests per IP per 15 minutes, with a bounded in-process store. Multiple API replicas/restarts require a shared limiter or gateway policy for a global limit. The app does not trust arbitrary forwarding headers; configure a trusted proxy deliberately if deploying behind one.
- Signed media tickets keep their existing expiry/authorization behavior; this session rotation applies to access tokens. Inactive checks also apply to existing media-ticket handlers.

Validation and deployment limits are recorded in [`docs/e2e/AUTH_LIFECYCLE_REPORT.md`](../docs/e2e/AUTH_LIFECYCLE_REPORT.md).

## Exam submissions and grading

Apply `database/migrations/20261203_add_exam_submission_request.sql` before deploying the exam changes. The service also initializes this table on first theory submission; replaying the migration preserves existing retry records.

- Theory submissions accept `requestId` (1–128 ASCII letters, digits, `_` or `-`). Reuse it with identical answers when retrying a request; a changed answer set returns 409. A new ID starts a new attempt. The web client supplies a UUID. Legacy clients omitting the ID still create a new attempt on every request.
- Scores use the stored answer key and a 10-point scale. Student identity comes from the authenticated session. Answers must reference questions and choices in this exam; one-answer questions accept at most one choice.
- Exam lists, statistics, question-bank access and results use current classroom/organization permissions. Learners receive answer keys only through their submitted review. A classless private exam is available to its creator and global administrators; a classless public exam can be read by authenticated users.
- Exams with attempts cannot be deleted or have their classroom, visibility or questions replaced. Renaming remains available. Questions referenced by any exam cannot be edited/deleted; create a new question or remove unused references first.
- Practice grading requires `attemptId` and a complete `details` array of `{ id, isCorrect }`, using row IDs returned by the practice-submission endpoint. A newer attempt returns 409; nonexistent submissions return 404. The server derives the score from these decisions and preserves the submission timestamp. Deploy the updated frontend with this backend contract.
- The 4A exam scope is recorded in [`docs/e2e/EXAM_ACCESS_REPORT.md`](../docs/e2e/EXAM_ACCESS_REPORT.md). Practice media protection is covered by the following deployment steps.

## Practice video upload, private playback and AI (4B)

Deploy the frontend and backend together. Apply `database/migrations/20261203_add_exam_practice_media.sql`; runtime initialization uses the same DDL inside `src`, including in the backend Docker image. Keep FFmpeg and FFprobe installed (the backend Dockerfile already installs them). On Windows, set `FFMPEG_PATH` and `FFPROBE_PATH` to the executables if they are not on PATH.

- Upload requires explicit `examId`, `vocabularyIds` in the same order as `videos`, and an authenticated session. Only valid WebM/MP4 video with frames, dimensions up to 4096×4096 and duration up to 60 seconds is accepted. Limits: 10 MB per file, 50 files and 50 MB total. Smaller per-file/count limits can be configured with `PRACTICE_MAX_VIDEO_FILE_SIZE_BYTES` / `PRACTICE_MAX_VIDEO_COUNT`.
- Send a stable `requestId` for retries; changed content with the same ID returns 409. Omitting the ID retains legacy behavior (a new attempt each time). Attempts and their video mappings are immutable. Upload batches roll back on failure; persisted staging records let the worker recover orphan cleanup after interruption.
- New objects use the private `MINIO_PRACTICE_BUCKET_NAME` bucket. Submission responses expose a ticket endpoint, not the storage URL. Tickets last at most five minutes and are bound to the mapping and originating login session. Streaming rechecks account status, credential version, logout revocation and classroom access, and supports byte ranges with `private, no-store`.
- `PRACTICE_UPLOAD_TMP_DIR` optionally overrides the owned temporary directory. Aborted/rejected uploads are removed; the worker also sweeps owned temp/staged files older than one hour. Keep at least one worker running for AI and cleanup.
- By default the API starts the practice worker. To run it separately, set `PRACTICE_AI_WORKER_ENABLED=false` on the API and run `node src/scripts/practiceAiWorker.js` with the same database/storage/AI environment. Jobs are persisted per mapping/model, claimed with expiring leases and retried at most three times. Defaults: `PRACTICE_AI_GRADING_TIMEOUT_MS=45000`, `PRACTICE_AI_MAX_ATTEMPTS=3`, `PRACTICE_AI_RETRY_DELAY_MS=2000`, `PRACTICE_AI_POLL_MS=1000`. Set `AI_MODEL_BASE_URL` and `AI_MODEL3_BASE_URL` to the intended model endpoints. AI results never update teacher scores. Exhausted jobs remain visible as failed; teachers can still grade.
- `MINIO_REQUEST_TIMEOUT_MS` defaults to 15000. Temporary storage HTTP failures surface immediately instead of the SDK's long automatic retry sequence. User retries reuse the upload ID; background jobs use the durable retry policy.

Existing public MinIO URLs require migration; deploying the API guards alone does not revoke direct storage access. During a maintenance window, with exam uploads paused and a database/storage backup available, run from `backend`:

```powershell
node src/scripts/migratePracticeVideos.js
node src/scripts/migratePracticeVideos.js --apply
```

The first command only inventories mappings. `--apply` initializes private storage, copies recognized objects, verifies SHA-256, switches each mapping, denies the old direct URL and deletes the old object. It can be rerun after interruption. Run one migration process at a time. Unrelated public samples remain public. A failed deletion retains the deny policy until a later successful run; backend aliases remain guarded by a retained key hash.

Configure `MINIO_PUBLIC_URL`, `MINIO_ENDPOINT`/`MINIO_PORT` and `APP_API_URL` to recognize historical owned URLs. Unknown external origins, missing objects and unsupported keys are reported through nonzero `blocked`/`cleanupPending` counts and exit code 1; do not reopen traffic until these are resolved. The migration never downloads arbitrary external URLs. Previous clients holding a public URL must obtain a fresh authorized ticket. These deployment commands have been verified against disposable fixtures; production data has not been migrated in this task.

See [`docs/e2e/PRACTICE_VIDEO_REPORT.md`](../docs/e2e/PRACTICE_VIDEO_REPORT.md) for test evidence and limits, including the distinction between the local AI contract stub and actual model accuracy.
