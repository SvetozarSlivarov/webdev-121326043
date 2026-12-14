# Instructions for the agent

Read this file at the start of every session. Keep it short and correct; update it when the project changes.

## Project
Hall Booking lets students and lecturers find halls and manage their own reservations. See [SPEC.md](SPEC.md) for the scope and acceptance criteria.

## Commands
- Install and start with `npm ci` and `npm start`.
- Automated tests including HTTP and MCP — `npm test`.
- PostgreSQL integration test — set `TEST_POSTGRES_URL` to a dedicated test database, then run `node --experimental-sqlite --test test/postgres.test.js`.
- CI coverage gates — `npm run coverage`.
- Browser audit with installed Chrome — `node --experimental-sqlite scripts/check-browser.js`.
- Local production and migration smoke test — `node --experimental-sqlite scripts/check-production.js`.
- Exercise 2 spec check — `node checks/ex2.mjs`.
- Exercise 1 MCP conformance check — `node mcp-server/check.mjs -- node mcp-server/server.js`.
- MCP server — `npm run --silent mcp`.

## Conventions
Use English for code and identifiers. The application uses `src/routes/`, `src/services/` and `src/data/`. Services return domain outcomes. HTTP routes map those outcomes to status codes and readable messages. Render requires `DATABASE_URL` and runs numbered migrations from `src/data/postgres-migrations/`. Local SQLite uses `src/data/migrations/`.

## Layers
The booking application has two entry points:

- HTTP route handler → service → data access → database
- MCP tool → **the same service** → data access → database

A route handler reads the request and turns a result into a status code. A service holds the
rules and knows nothing about HTTP or about MCP. Only the data layer writes SQL. An MCP tool
that talks to the database directly is a second, unguarded way into your data: never add one.

## The model feature
- The provider is named in `src/services/model-client.js`. `src/services/model-search.js` validates extracted criteria and checks availability through the catalog service.
- The key comes from an environment variable and is never committed or logged.
- Every call has a timeout and a deterministic fallback, so the app still works when the provider is down or rate-limited.
- The model's output is re-checked against real data before anything is saved or shown.
- Tests never call the provider: they pass in a fake client.

## The MCP server
<!-- Where it lives and how it authenticates. -->
- Lives in `mcp-server/`. Lecture and booking tools use stdio.
- Every booking tool calls a service function. Direct access to the data layer or database is prohibited.
- Booking tools use the ordinary app session from `HALL_SESSION_TOKEN` and the same database as HTTP.
- Adding a tool means adding a row to the table in `SPEC.md` too.

## Tests and coverage
- Every acceptance criterion in `SPEC.md` has an id like `AC-3`, and a test whose title contains that id.
- The coverage gate runs in CI: 100% of the service layer, 80% overall.
- A test is evidence. Changing a test so the code passes destroys the evidence.

## Always ask before
- deleting files or folders
- editing a migration that has already run
- installing or removing dependencies
- pushing, tagging or changing CI
- anything that touches secrets or `.env`
- changing an authentication or authorization rule
- adding, renaming or removing an MCP tool
- changing a coverage threshold
- sending user data to a third-party model

## Never
- commit secrets, passwords, API keys or an OAuth client secret
- weaken or delete a test to make it pass
- lower a coverage threshold or switch off a CI job to make the build green
- add an MCP tool that reaches past the service layer
- log a prompt that contains somebody's personal data
