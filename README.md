# AI Agent Workflow API

An Express.js AI workflow platform that plans user goals as DAG workflows, executes approved tools, streams telemetry through WebSocket, and supports self-healing retries.

## Features

- LLM-powered workflow planning with Gemini.
- DAG task scheduling and sandboxed workspace execution.
- Human-in-the-loop approval for risky operations.
- Self-healing retries for failed tasks.
- MySQL persistence with parameterized queries.
- JWT authentication with token-version invalidation.
- Role-based access control for `ADMIN`, `OPERATOR`, and `DEVELOPER` users.
- Sensitive-data masking for telemetry logs and WebSocket events.
- Command blacklist, path-traversal protection, timeouts, and rate limiting.
- Approval-gated SSH access to explicitly configured remote targets.

## Requirements

- Node.js 20+
- MySQL 8+
- Gemini API key

## Installation

```bash
git clone <repository-url>
cd Kairo-Backend
npm install
cp .env.example .env
```

Configure `.env` with local values. Never commit `.env` or print its secrets.

Required configuration includes:

```env
NODE_ENV=development
PORT=8080
APP_URL=http://localhost:8080
CORS_ORIGIN=http://localhost:8080

DB_HOST=localhost
DB_PORT=3306
DB_NAME=SMAgen_db
DB_USER=ai_agent
DB_PASSWORD=your_database_password

JWT_SECRET=your_long_random_secret_at_least_32_characters
GEMINI_API_KEY=your_gemini_api_key
```

Create the database and application user using a MySQL administrator account, then import `schemas/database.sql`.
Before production deployment, apply the password-reset migration from
`schemas/migrations/20261128_password_reset_tokens.sql` with a MySQL administrator
or migration job. The application database user must have permission to read and
write the resulting tables.

## Run

```bash
node app.js
```

The API runs at:

```text
http://localhost:8080
```

The same server now serves the SMAgen dashboard at `http://localhost:8080/`.
Sign in with a developer account, then use `Auto` mode for normal Q&A or
`Workflow` mode for a DAG plan with task status and telemetry. The general chat
API is available at:

```http
POST /api/v1/chat
```

It requires the same Bearer JWT as the workflow endpoints and accepts a
`message` plus an optional short `history` array.

## Quality checks

Run the complete local verification before opening a pull request:

```bash
npm run verify
```

This checks JavaScript syntax across the application and runs the full Node.js
test suite. To inspect test coverage locally, run:

```bash
npm run test:coverage
```

The same verification runs automatically in GitHub Actions for pushes to
`main` and for pull requests.

## Authentication

Send the JWT in the request header:

```http
Authorization: Bearer <token>
```

### Developer authentication

```http
POST /api/v1/developers/register
POST /api/v1/developers/login
POST /api/v1/developers/forgot-password
POST /api/v1/developers/reset-password
POST /api/v1/developers/send-otp
POST /api/v1/developers/verify-otp
DELETE /api/v1/developers/logout
```

### Admin authentication

```http
POST /api/v1/admin/auth/login
DELETE /api/v1/admin/auth/logout
```

Passwords must contain at least 8 characters, uppercase and lowercase letters, a number, and one of `@$!%*?&`.

### Forgot password

`POST /api/v1/developers/forgot-password` always returns the same success message
whether or not the email exists. This prevents account enumeration. If the email
belongs to an active account, KAIRO sends a single-use reset link that expires in
15 minutes.

Reset-request endpoints return `202 Accepted`, include `data.status: "accepted"`,
and send `Cache-Control: no-store` so the response is not cached. The response
never confirms whether the email belongs to an account.

```bash
curl -X POST http://localhost:8080/api/v1/developers/forgot-password \
  -H "Content-Type: application/json" \
  -d '{"email":"developer@example.com"}'
```

Complete the reset with the token from the email:

```bash
curl -X POST http://localhost:8080/api/v1/developers/reset-password \
  -H "Content-Type: application/json" \
  -d '{"token":"<token-from-email>","password":"NewSecure1!"}'
```

### OTP password reset

For code-based recovery, request a six-character OTP:

```bash
curl -X POST http://localhost:8080/api/v1/developers/send-otp \
  -H "Content-Type: application/json" \
  -d '{"email":"developer@example.com"}'
```

Verify the OTP to receive a short-lived reset token:

```bash
curl -X POST http://localhost:8080/api/v1/developers/verify-otp \
  -H "Content-Type: application/json" \
  -d '{"email":"developer@example.com","otp":"a1KMjn"}'
```

Finally, reset the password with the returned `reset_token`:

```bash
curl -X POST http://localhost:8080/api/v1/developers/reset-password \
  -H "Content-Type: application/json" \
  -d '{"reset_token":"<reset-token-from-verification>","password":"NewSecure1!"}'
```

For clients that already use the request shape shown in the API collection, the
final reset can also be completed directly with the email and verified OTP:

```bash
curl -X POST http://localhost:8080/api/v1/developers/reset-password \
  -H "Content-Type: application/json" \
  -d '{"email":"developer@example.com","otp":"a1KMjn","password_hash":"NewSecure1!","confirm_password":"NewSecure1!"}'
```

Here, `password_hash` is a compatibility field name for the plain new password;
the backend hashes it before storage and never trusts a client-provided hash.
New clients should prefer the clearer `password` field in the secure
`verify-otp` then `reset-password` flow above.

OTP codes expire after 5 minutes and are limited to five attempts. The API
never returns the OTP, and the database stores only its SHA-256 hash. OTP
verification returns a separate short-lived reset token, which is required for
the final password change. The same OTP endpoints are available under
`/api/v1/admin/auth` for admin and operator accounts.

The same endpoints are available under `/api/v1/admin/auth` for admin and
operator accounts. Reset tokens are generated with a cryptographically secure
random source, stored only as SHA-256 hashes, invalidated after one use, and
all existing JWT sessions are revoked after a successful reset. Configure
`FRONTEND_URL` so email links open the deployed reset-password page.

## Workflow API

Both `/workflow` and `/workflows` prefixes are supported.

```http
POST /api/v1/workflows/create
GET  /api/v1/workflows/listWorkflows
POST /api/v1/workflows/run
POST /api/v1/workflows/run/:runId
GET  /api/v1/workflows/runs
GET  /api/v1/workflows/runs/:runId
```

Example workflow run request:

```bash
curl -X POST http://localhost:8080/api/v1/workflows/run \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"goalPrompt":"List the files in the workspace"}'
```

## Approval API

Only `ADMIN` and `OPERATOR` users can approve or reject risky tasks. `DEVELOPER` users receive `403 FORBIDDEN`.

```http
GET  /api/v1/admin/approvals/pending
GET  /api/v1/admin/approvals/:id
POST /api/v1/admin/approvals/:id/decision
```

## WebSocket telemetry

Connect to the same server with a valid JWT, then join a workflow run:

```js
socket.emit('join_run', runId, (response) => {
  console.log(response);
});

socket.on('telemetry', (data) => {
  console.log(data);
});
```

Telemetry masks API keys, JWTs, bearer tokens, passwords, and database connection strings before database persistence or WebSocket emission.

## SSH remote execution

SSH is disabled until `SSH_TARGETS_JSON` contains at least one configured target. KAIRO accepts a target alias, not an arbitrary host, and every SSH task requires `HITL` approval. Configure SSH using an existing key and a least-privileged remote user:

```env
SSH_CONNECT_TIMEOUT_SECONDS=10
SSH_TARGETS_JSON={"staging":{"host":"server.example.com","user":"deploy","port":22,"identityFile":"/Users/user/.ssh/id_ed25519","knownHostsFile":"/Users/user/.ssh/known_hosts"}}
```

The private key is never sent to the planner or stored in `toolInput`. The executor uses `BatchMode=yes`, `StrictHostKeyChecking=yes`, connection and command timeouts, output masking, and `shell: false`. Remote commands must be a single command without shell chaining, newlines, nested SSH, or destructive primitives such as `sudo`, `rm`, `shutdown`, and `reboot`.

Example workflow task input:

```json
{
  "target": "staging",
  "command": "git status",
  "cwd": "/var/www/app"
}
```

Start with read-only checks such as `whoami`, `pwd`, `ls -la`, and `git status`. Use approval-gated write commands such as `npm install`, `npm run build`, `git pull`, or `pm2 restart app` only after reviewing the target and command.

## Security controls

- `helmet` security headers and restricted CORS.
- Authentication rate limit: 5 login/register attempts per IP every 15 minutes.
- Workflow rate limit: 20 workflow triggers per user every hour.
- Prepared SQL statements with `?` placeholders only.
- Dangerous command blocking and a hard 30-second command timeout.
- Workspace path-traversal and symlink checks.
- API keys are stored as SHA-256 hashes; the raw key is returned only once.
- Incrementing `token_version` invalidates all existing JWTs for a user.
- Password reset links are single-use, 15-minute tokens stored only as hashes,
  with request and completion rate limits.
- Approval actions are restricted to `ADMIN` and `OPERATOR` roles.

## Validation

Run JavaScript syntax and whitespace checks:

```bash
rg --files -g '*.js' -g '!node_modules' -g '!workspaces/**' | xargs -n1 node --check
git diff --check
```

## Important security notes

- Keep `.env` out of Git.
- Use a dedicated MySQL user instead of `root`.
- Use `NODE_ENV=production`, HTTPS, explicit CORS, SMTP credentials, and database TLS in production.
- Rotate any credential that was accidentally exposed in a terminal, screenshot, log, or chat.
