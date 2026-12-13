# UI checklist

<!-- Exercise 4 hands this in. Tick an item only when you have checked it, and replace
     the "how I checked" line with what you actually did. An unticked box is not a
     failure: it is a gap you then write into READINESS.md. A ticked box you cannot
     demonstrate at the defence is worse than an unticked one. -->

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: Reviewed the shared spacing and typography variables in `src/public/styles.css`, then reran the three-width Chrome audit.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: Playwright with Chrome 159 checked that page content fit each viewport during the main flow. The header wraps at narrow widths. The archived 380 px screens document that layout.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: Reserved space for equipment and the hall summary. Chrome's Layout Shift API measured less than 0.1 on each checked screen during the main flow at all three widths.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: The catalog, hall detail and bookings templates include the loading status in the initial HTML. Playwright held their requests open and checked that the status was visible before the response.
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: Playwright checked the message for a capacity with no matches, a date with no available times, and an account without bookings.
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: Playwright injected a non-JSON 503 for each list screen, checked the readable fallback, and separately checked the incorrect-password alert.
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: The keyboard scenario verified the booking confirmation and the cancellation announcement during the same page visits.

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: `node --experimental-sqlite scripts/check-browser.js` used Tab, Enter, Space and keyboard text input to register, search, book, cancel, sign out, and sign in again at all three widths.
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: The Playwright Chrome keyboard run checked the computed outline of each focused control used in the scenario.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: Playwright and Chrome 159.0.8154.58 read computed text and background colors. The browser audit script applied the WCAG relative luminance formula. The lowest sampled ratio was 7.05:1 at all three widths on the registration, catalog, hall detail and bookings screens.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: Playwright checked labels for all visible inputs in the main flow and matched their names in Chrome's accessibility tree. This was an accessibility-tree check.
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: The browser script asserted the expected title and `lang="en"` for registration, sign-in, catalog, hall details and bookings.
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: Chrome measured the bounding box of enabled controls and links along the main flow at all three widths. Each was at least 44 × 44 CSS pixels. Checkbox labels were measured as the clickable target.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: A delayed fake model made the browser show “Checking availability…” before the simulated response.
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: The fake client threw, the catalog displayed the manual-search message and the next keyboard submission succeeded.
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: Playwright asserted the “Suggested criteria” label and the separate wording that availability is verified against the booking database.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: The course demo uses a single light palette, which was measured during the browser audit.

## Evidence

Model search states at 380 px with a fake provider. ![Loading state](evidence/model-loading.png)
![Empty state](evidence/model-empty.png)
![Failure state](evidence/model-failure.png)
![Results state](evidence/model-results.png)

![Booking confirmed at 380 px](evidence/booking-confirmed.png)

<!-- Screenshots of at least the four states of one screen, and of the model feature
     thinking and failing. A link to them is enough; they do not have to be in the repo. -->
