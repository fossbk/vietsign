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
- Practice video storage, public URLs, AI jobs and upload atomicity are separate follow-up work; these changes do not make existing video URLs private. See [`docs/e2e/EXAM_ACCESS_REPORT.md`](../docs/e2e/EXAM_ACCESS_REPORT.md).
