# Hall Booking readiness

## Live URL

The [public Render Free deployment](https://webdev-121326043.onrender.com) is recorded in `course.json`. The course checker verified HTTPS, HTTP 200 on `/health`, and an HTML page with a valid title.

The `Dockerfile` runs one Node.js 22 instance as a non-root user. This public demo uses ephemeral SQLite storage on Render Free. Accounts and bookings can be lost when the service restarts, spins down, or redeploys. A deployment that preserves data needs a writable persistent volume at `/data`.

```sh
docker build -t hall-booking .
docker run --name hall-booking -p 3000:3000 --mount source=hall-booking-data,target=/data hall-booking
```

How I checked. `node --experimental-sqlite scripts/check-production.js` started the actual server with `NODE_ENV=production` against a new file database and restarted it with the same file. `/health` and `/login` returned HTTP 200 on both starts. SQLite reported five recorded migrations and three demo halls each time. Docker build was attempted, but Docker Desktop's Linux engine pipe was unavailable.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT` | Production mode and listen port |
| `DATABASE_PATH` | SQLite file path on the persistent volume |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google sign-in configuration. The HTTPS redirect URI ends with `/auth/google/callback`. |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional server-side model credentials and an optional model override |
| `HALL_SESSION_TOKEN` | Ordinary user session for a local MCP process. Only that process needs the token. |

## When things fail

Invalid input returns a readable error. A competing booking returns HTTP 409, and the failed insert leaves the database unchanged. An expired session blocks project operations. A model failure leads back to manual search. How I checked. `npm test` covers the booking conflict, session and model failure paths.

## Four states

The catalog was exercised with a fake model in Chrome. The screenshots record [loading](docs/evidence/model-loading.png), [empty](docs/evidence/model-empty.png), [failure](docs/evidence/model-failure.png), and [success](docs/evidence/model-results.png). The [booking confirmation](docs/evidence/booking-confirmed.png) is evidence from the same keyboard run.

## Request waterfall

The catalog loads its HTML and assets, fetches `/api/halls` for the initial list, and sends `POST /api/halls/model-search` when the user requests model-assisted search. Hall details fetch the hall record and its current slots. How I checked. One local Chrome run at 380 px recorded the catalog HTML at 0 ms, CSS and JavaScript starting at 9–13 ms, and `GET /api/halls` starting at 29 ms and completing 4 ms later. `scripts/check-browser.js` prints the waterfall.

## Security

Tested hashed passwords, expired sessions, Google token claims and signature with local fixtures, explicit linking, and ownership checks. A second user could not read the owner's bookings through MCP. The request logging test checks that sensitive arguments are absent from MCP output. Live Google sign-in and public TLS were outside the local tests.

## Known gaps

1. The public demo uses ephemeral SQLite. Persistent hosting and a public booking flow test remain open. The local Docker engine was unavailable when the image build was attempted.
2. Google and Gemini require a live environment smoke test. Automated tests use controlled responses.
3. The course resource page and `PROJECT_BRIEF.md` were unavailable. The requirements comparison uses the course template, checked-in specification, CI and exercise checks.
4. The UI audit covers Chrome and the main scenario. Labels were checked through the accessibility tree. A manual screen-reader session and testing on physical phones remain outside this audit. Exercise 5 still needs the actual peer review and test-first finding history.

## Model

The app sends only the consented description, reference date, timezone, equipment labels and a fixed extraction instruction to Gemini. Account identifiers, session and booking records stay in the application. Missing configuration, timeout, provider errors including 429, and invalid output retain the manual search fallback. The adapter was verified with fake HTTP responses.

The standard paid Gemini 3.8 Flash list rates on 2026-12-12 were $0.75 per million input tokens and $3.75 per million output tokens including thinking. An illustrative 300 input and 120 billed output tokens would cost about $0.000675. That is an estimate, since there was no live call. [Provider pricing](https://aistudio.google.com/docs/pricing#gemini-3.8-flash)

## MCP

`npm run --silent mcp` runs the stdio server. The lecture tools need no user session. Each project tool validates the ordinary Hall Booking session supplied through `HALL_SESSION_TOKEN` against the same SQLite database as REST. A caller may find halls, create a booking for their current user and list only that user's bookings. Availability parity and a REST-created booking that conflicts through MCP were tested on the same database.
