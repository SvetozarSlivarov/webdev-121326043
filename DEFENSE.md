# Defence notes

<!-- Exercise 5 writes this, before the defence, while the project is fresh.
     These are your own answers, in your own words. The question bank is on the course
     site under Resources → The defence. The committee will not ask whether an agent
     wrote the code; everyone in the room knows it did, and the course required it.
     It will ask whether the system is yours. -->

## What it does

Hall Booking lets students and lecturers find a hall by date, capacity and equipment, reserve an available slot, and cancel their own booking. The demo walks through the catalog, model-assisted search with controlled data, the booking confirmation and My bookings.
<!-- Two sentences, then the demo. Who uses it, and for what. -->

## The three files I will open

<!-- Pick them now, not on the day. One should show a rule being enforced,
     one should show a boundary between layers, one is yours to choose. -->

1. [`src/data/migrations/004_booking_conflicts.sql`](src/data/migrations/004_booking_conflicts.sql). Explain why two strict inequalities allow adjacent intervals, how inserts and updates are guarded, and what happens when two writers compete.
2. [`src/services/bookings.js`](src/services/bookings.js). Trace authentication, interval validation, owner checks and domain outcomes. Show the same service called by REST and MCP.
3. [`src/services/model-search.js`](src/services/model-search.js). Show the timeout, validation of extracted criteria, the SQLite availability check, and the fallback to manual search. Point out where explicit booking confirmation happens in the browser.

## Decisions I can defend

<!-- One paragraph each: what I chose, what I rejected, and what would change my mind.
     "The agent chose it" is not an answer. -->

- Stack. Express and EJS serve the UI from one Node.js process. SQLite fits one instance with a persistent file and makes the write transaction easy to demonstrate.
- Where the rules live. Services enforce the business rules. HTTP routes and MCP tools adapt their results, and repositories handle SQL.
- Authentication and authorization. Password and Google sign-in create the same application session. The account owns its bookings. A second account cannot read or cancel them.
- Model. Gemini extracts search criteria. The server validates the criteria and uses current booking data to verify availability.
- MCP. The three booking tools authenticate with an ordinary user session and operate through the same services as REST. Lecture tools can still run without a session.
- Database shape. `hall_equipment` links halls and equipment many-to-many. Bookings reference a hall and a user. Users can have a password and a linked external identity.

## How I know it works

`npm test` exercises the acceptance cases, including real concurrent SQLite writes and a conflict between REST and MCP. `npm run coverage` enforces 80% overall line coverage and 100% service lines, branches and functions. The Chrome audit ran the keyboard flow at 380, 768 and 1280 px. The production smoke test started and restarted the server with the same database file.
<!-- Evidence, not claims. Which tests prove which acceptance criteria, what the
     coverage numbers are and what they do not tell you, what you checked by hand. -->

## What is wrong with it

Public deployment and live Google/Gemini calls are still unverified. The browser evidence covers one browser, one keyboard path and sampled text contrast. See [READINESS.md](READINESS.md) for the ranked gaps.
<!-- List your gaps before the committee does. Ranked by risk, from READINESS.md. -->

## The thing in this repository I did not write and cannot explain

For rehearsal, trace the Google callback from the state and browser cookie to the signed ID token and explain what each check prevents. The student's personal reflection is still to be completed before the defence.
<!-- Answer this one honestly, in writing, before the defence. Everybody has one.
     Finding it now means you either learn it or say so plainly on the day, and both
     of those go better than being shown it by somebody else. -->
