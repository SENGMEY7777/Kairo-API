# KAIRO Backend Project Structure

## Runtime flow

```text
HTTP/WebSocket request
        |
        v
routes -> controllers -> services -> models/repositories -> MySQL
  |          |             |
  |          |             +-- domain errors and business rules
  |          +---------------- validation and response mapping
  +--------------------------- authentication, authorization, rate limits

Workflow requests additionally use:
planner -> risk evaluation -> approval -> scheduler -> executor -> telemetry
```

## Ownership boundaries

| Area | Responsibility |
| --- | --- |
| `routes/` | HTTP route registration and middleware composition |
| `controllers/` | Request parsing, validation entry points, and responses |
| `services/` | Domain workflows and application use cases |
| `models/` and `repositories/` | Persistence and database access |
| `middleware/` | Authentication, authorization, correlation IDs, errors, and limits |
| `core/` | Planner, scheduler, executor, risk checks, WebSocket events, and self-healing |
| `core/planner/` | Planner rules, normalization, validation, templates, and public module boundary |
| `configs/` | Environment, database, OAuth, LLM, and permission configuration |
| `schemas/` | Database DDL and versioned migrations |
| `test/` | Node.js unit and behavior tests |

## Planner boundary

Consumers should import the planner through `core/planner.js` or
`core/planner/index.js`. The compatibility facade keeps existing imports stable,
while the implementation remains split into focused modules:

- `engine.js` owns planning orchestration and persistence integration.
- `normalizationRules.js` owns deterministic task policy rules.
- `normalizationPipeline.js` owns rule ordering.
- `planNormalizer.js` owns input normalization.
- `planValidator.js` owns schema and safety validation.
- `productionCodeTemplates.js` owns deterministic scaffold content.
- `constants.js` owns shared planner constants.

## Verification contract

Every change should pass:

```bash
npm run verify
```

The CI workflow runs the same command on Node.js 22 for every pull request and
push to `main`.
