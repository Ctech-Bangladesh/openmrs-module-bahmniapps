# UHC screens on Bahmni apps 1.1.0 — porting notes

Branch `uhc-on-1.1.0`, cut from upstream tag `1.1.0` (`255bc4ef5`). Source of the customisations: branch
`uhc-all-in-all` (`54486fad6`). Ported on 2026-12-02. Nothing was pushed.

## 1. Base that the custom work sits on

- The fork was built on upstream branch **release-0.92**. The last upstream commit in its history is
  `f44b3edbf` (2020-02-12, `Revert "Merge branch 'master' into release-0.92"`).
- `git merge-base uhc-all-in-all 1.1.0` gives `25b3725d1` (2019-08-22, upstream master) — that is only where
  release-0.92 and master share history; the correct 3-way base for each file is `f44b3edbf`.
- Custom work after `f44b3edbf`: 98 non-merge commits (15 merges). The first two (`c6b97376d` package-lock,
  `121e48928` "update from previous bahmni-apps(.92) gitlab") already contain hospital changes, so the diff was
  taken from `f44b3edbf`, not from `121e48928`.
- Files changed `f44b3edbf..uhc-all-in-all`: 42 text files (plus `package-lock.json`) and 45 images.

Method: for each changed text file, `git merge-file <1.1.0 file> <f44b3edbf file> <fork file>`, then every
result was read and either kept, rewritten by hand, or reverted to 1.1.0.

## 2. What was ported

| Area | Commit | Content |
|---|---|---|
| Login / home / icons | `42d2d5d80` | Login header text "EMR LOGIN"; footer "Powered by Crystal Technology Bangladesh Ltd." instead of the Bahmni logo and help link; page title "OpenMRS+"; home font; location switcher hidden on the home dashboard; all 45 images (`images/module_icon/*`, `images/homepage/*`, `openmrsplus.png`, `eappointmentLogo.png`). |
| Shared | `4a4ba4c62` | `silentError` request option in `common/util/httpErrorInterceptor.js` (new, needed for the guards below). |
| Clinical / consultation / print | `f14f34ffb`, `503dccd25` | "Template" button (single page prescription, port 6061) shown only when `singlePagePrescription`; "Certificate" button that marks the queue token consulted and opens the visit page; "Add Death Certificate" button (port 6060) only when `customDeathCertificate`; "Room To Assign…" forms hidden from the observation template list; designation / ministry rows on the patient profile when `designationAndMinistryShow`; "Obs" label on the visit header button; `DateUtil.getDateWitTime`. |
| Queue / token / ticket print | `597c8b0f2` | Visit page: queue token generated after save; token serial and the extra `observations` print model (room, diagnosis, disposition, provider + designation, printing user, relationship / main patient, previous room date, temporary category notes) for the hospital print templates; OPD room mandatory (`opdRoom` config); only the room form that matches the login location (emergency / OPD); print options filtered by visit kind (shortcut key `i` = admission form) and by role (shortcut key `r` = reprint, "System Developer" only). |
| Registration header + count | `dcb99b7b6`, `503dccd25` | e-Appointment link (only when `eAppointmentEnable`), hospital name from `localStorage.hospitalName`, reload on "New Patient" when a `healthId` is in localStorage, print options removed from the edit page header, per-user registration count on the new patient page. |
| Bed management | `8653a2b9a` | Ward/room header and bed layout CSS (scrolling, full width), guard for a ward with no ward details. |
| Tests | `16926172a` | Two specs given the mocks the new dependencies need. |
| Build | `1cad994c4` | Optional Dart Sass compile, see section 5. |

Differences from the fork made on purpose while porting (same intent, safer code):

- ES6 template strings / arrow functions rewritten as ES5 (the 1.1.0 build minifies with uglify-js 2, and the
  project eslint config is ES5).
- `$cookies.get("bahmni.user.location")` + `JSON.parse` replaced by `$bahmniCookieStore.get(...)`, null-safe.
- "System Developer" check: the fork downloaded up to 500 full user records; now one call
  `GET /ws/rest/v1/user/{currentUserUuid}?v=custom:(uuid,roles:(name))`.
- Printing no longer replaces `$scope.observations` (the list the visit form saves from); a separate filtered
  list is passed to the print template as `observations`, with the same properties as before.
- `registrationCardPrinter.print(templateUrl, patient, obs, encounterDateTime, location, observations)`:
  1.1.0's `location` argument is kept, the fork's `observations` is now the 6th argument. Templates receive both.
- Ticket print options: when the `opdRoom` config key is absent they are always shown (upstream behaviour);
  when it is present they appear only after a room of the right kind is saved (fork behaviour).
- e-Appointment link is an Angular `ng-href` instead of an inline `<script>` in the header template.
- Typo `'CONSULTATION_TAB_KEY '` (trailing space, shows the raw key) fixed; debug comment `<!-- {{patient}} -->` dropped.

## 3. What was left out, and why

| Fork change | Reason |
|---|---|
| `patientsListController.js` (+400 lines in the fork history) | Net change against the 0.92 base is formatting, an unused `$http` injection and a commented-out block. No behaviour to port; 1.1.0 file kept. |
| Reports page (`reports/views/reports.html`) | Net change is the date filter `'yyyy-MM-dd'` → `'YYYY-MM-DD'`, which is not a valid AngularJS format and only disables the min/max limits. The time-input commits cancel each other out. 1.1.0 file kept. |
| Appointments | The fork has no change under `appointments/`. The "eAppointment" work is the registration header link (ported). |
| `editPatientController.js` (+190 lines): edit form locked for everyone except "System Developer", reprint button on the edit page, forced page reloads (`localStorage.refresh`), `location.reload()` after save | Patient edit is blocked in the target system; the code calls undefined names (`$state`, `isHref`), loads 500 users, and relies on reload hacks. Not ported; with it go the `patient.access` `ng-disabled` attributes in `patientcommon.html`, `age.html`, `dob.html`, the reprint button in `patientAction.html`, `REGISTRATION_LABEL_REPRINT`, and the `localStorage.refresh` clean-up lines. |
| Hard-coded "Phone Number" field and `phoneNumberRequired` in `patientcommon.html` / `patientCommonController.js`, age max 115 | Patient create/edit is blocked in the target system; `patientcommon.html` had 6 conflicts, mostly re-indentation. 1.1.0 file kept. |
| `visit.html` inline `<style>` (`.box-container` overflow, `.Select-menu-outer` shifted up 70px) | Positioning hack for the old form-controls dropdown; cannot be judged without a browser. Check the room dropdown by hand (section 7). |
| Header user name `<span ng-bind="providerName">` and `providerFacility` row | Nothing in the fork's source sets these scope values; porting it would blank the user name. Upstream `currentUser.username` kept. |
| `photo.html` hard-coded title | 1.1.0 translates the title; kept upstream. |
| `formControls.js` `formUuid` param | Already present in 1.1.0. |
| `bower.json` `hustle` dependency, fork `package-lock.json` | 1.1.0 has no bower.json (yarn); `hustle` is not referenced by the app code. |
| `searchPatientController.js` | Only formatting plus the `refresh` clean-up line. |
| `ward.html` | Re-indentation only. |

## 4. Hospital-module and other non-standard calls, and how each is guarded

`silentError: true` (new, `ui/app/common/util/httpErrorInterceptor.js:39`) makes the global interceptor skip the
red error banner for that request; each call also has a `.catch`, so a missing module cannot block a save,
a navigation or a print.

| Call | Where | Runs only when | On failure |
|---|---|---|---|
| `POST /openmrs/module/queuemanagement/generate.form` | `registration/controllers/visitController.js:328` (called from `generateQueueForSavedRoom`, line 334, after the visit is saved) | config `queueManagement.willUse === true` (line 335) and a saved "Opd Consultation Room" obs with complex data | silent; visit already saved |
| `GET /openmrs/module/queuemanagement/getToken.form` | `registration/directives/printOptions.js:99` | `queueManagement.willUse === true` (line 96) | silent; ticket prints without a serial |
| `GET /openmrs/module/queuemanagement/getToken.form` | `clinical/consultation/controllers/consultationController.js:160` | `queueManagement.willUse === true` (line 154); the fork crashed here when the key was missing | silent; navigation continues |
| `PUT /openmrs/module/queuemanagement/updateQueue.form` | `consultationController.js:146` | same as above, and a room id returned by getToken | silent |
| `GET /openmrs/module/bahmnicustomutil/countRegistrationByUser/{uuid}.form` | `registration/controllers/createPatientController.js:26` | **new** config key `showRegistrationCount` truthy (line 21). The fork called it always; there was no existing key to gate on. | silent; the counter line is hidden |
| Link `/openmrs/module/dghs/e-appointments.form` | `registration/controllers/navigationController.js:11` + `views/header.html` | config `eAppointmentEnable` truthy (link is not rendered otherwise) | it is a link, not a call |
| Redirect `https://<host>:6061/prescription/{patientUuid}` | `consultationController.js:40` | button rendered only when `singlePagePrescription` truthy | external app; user click only |
| Redirect `https://<host>:6060/deathCertificate/{patientUuid}` | `conceptSetPageController.js:199` | button rendered only when `customDeathCertificate` truthy | external app; user click only |
| `GET /ws/rest/v1/bahmnicore/sql?q=bahmni.sqlGet.providerDesignation2` (hospital SQL global property) | `printOptions.js` `loadDispositionProvider` | on ticket print | silent; designation blank |
| Standard REST lookups for the ticket (obs, visit, diagnosis, user, patientprofile) and the role check | `printOptions.js`, `visitController.js:39` | on ticket print / visit page load | silent |

Config keys read by this branch that upstream does not know: `queueManagement`, `opdRoom`, `eAppointmentEnable`,
`singlePagePrescription`, `customDeathCertificate`, `designationAndMinistryShow`, `showRegistrationCount` (new).
`afterSavePrint` is no longer read (it was only used by the edit-page reprint that was left out).
With none of them set, no hospital-module request is made.

## 5. Build that worked on this machine

Machine: macOS (arm64), no Compass, no Ruby gems installed, no Docker used.
Node **v18.19.0** (`/usr/local/bin/node`, already installed; upstream CI uses 14, `.nvmrc` says 10.11.0), yarn 1.22.22.
Node 24 (`/opt/homebrew/bin/node`) was not tried.

```
export PATH=/usr/local/bin:$PATH            # Node 18.19.0 first on the path

cd micro-frontends
yarn install --frozen-lockfile
yarn build                                  # writes ui/app/micro-frontends-dist

cd ../ui
yarn install --frozen-lockfile
USE_DART_SASS=1 npx grunt bundle uglify-and-rename preprocess:web
cd dist && zip -qr ../../../uhc-screens-1.1.0.zip .
```

Compass replacement (commit `1cad994c4`): `grunt bundle` runs upstream's `compass:dist` unless `USE_DART_SASS`
is set, in which case the new `dartsass` task compiles the eight entry stylesheets with the `sass` package
(1.63.6, already installed by `micro-frontends`; no extra download). `ui/scripts/dart-sass-compass-shim/_compass.scss`
is an empty stand-in for `@import "compass"` (no Compass mixin is used — an undefined mixin would fail the build),
and Compass's `image-url()` is provided as a custom function. Seven SCSS files had `@media screen and(` changed to
`and (` because Dart Sass rejects the missing space. Not compared byte-for-byte with Compass output.

`grunt web` / `grunt default` also run the unit tests with Firefox, which is not installed here; the tests were run
separately with Chrome (below) and `preprocess:web` was run directly.

## 6. Checks that were run

- `grunt eslint` (part of `bundle`): passes.
- `node --check` on every changed JS file: passes.
- Unit tests, whole suite, headless Chrome:
  `CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npx karma start test/config/karma.conf.js --browsers ChromeHeadless --single-run`
  → **2345 passed, 2 failed, 2 skipped**. The same 2 fail on untouched tag 1.1.0 on this machine
  (`DateUtil formatDateWithoutTime…`, `surgicalAppointmentService … custom representation`; both depend on the
  local date/timezone). No new tests were written for the ported behaviour.
- Built bundle: `queuemanagement/generate.form`, `getToken.form`, `updateQueue.form` and `bahmnicustomutil` are present
  in `registration.min.*.js` / `clinical.min.*.js` together with their `isQueueManagementEnabled()` /
  `showRegistrationCount` conditions and `silentError`.
- The built `home`, `registration` and `clinical` pages were opened from a static file server with no backend:
  the scripts load and AngularJS starts; everything after that fails for lack of a server, as expected.
  **No screen was exercised against an OpenMRS/Bahmni backend.**

## 7. Still to check by hand in a browser (nothing below was observed)

1. Login page: header text, footer, logo from config, no Bahmni link.
2. Home dashboard: module icons resolve (config points at `images/module_icon/...`), location switcher is hidden — confirm that hiding it is wanted in the target system.
3. Clinical dashboard header: "Template" button appears only with `singlePagePrescription` and opens port 6061; "Consultation" button label; "Certificate" button opens the visit page.
4. Consultation page: "Certificate" button sits correctly beside Save in the 1.1.0 header (layout changed upstream); observation template list hides "Room To Assign…"; death certificate button.
5. Patient profile: designation / ministry rows with `designationAndMinistryShow`.
6. With `queueManagement` absent or `willUse: false`: network tab shows no `/module/queuemanagement/` request on visit save, ticket print, or Certificate click.
7. With `queueManagement.willUse: true` and the module absent: the same actions still complete and no red error banner appears.
8. With the module present (hospital server): token is generated after visit save, serial prints on the ticket, token is updated from the Certificate button. Note the token call starts after save; if `afterVisitSaveForwardUrl` navigates away at once the request may be cut off (same as in the fork).
9. Registration visit page: room mandatory message with `opdRoom.isMandatory`; emergency vs OPD room form by login location; room dropdown not clipped (the fork's inline style was not ported); print options appear after the room is saved; `i` option only for Paid/Free/IPD Admission; `r` option only for "System Developer".
10. Printed ticket / admission form with the hospital templates (`registrationCardLayout/*.html`): `observations.room`, `.serial`, `.providerName`, `.providerDesignation`, `.dispositionSet`, `.dispositionNote`, relationship fields. `observations.activeDrug` is read by a template but was never set by the fork's screens code either.
11. Registration header: e-Appointment logo and hospital name position in the 1.1.0 flex header; print buttons no longer on the edit page.
12. New patient page: counter line hidden by default; shown and filled with `showRegistrationCount: true` on a server that has `bahmnicustomutil`.
13. Bed management: ward/room header and bed grid scroll and width.
14. Any stylesheet difference between the Dart Sass build and a Compass build (spot-check home, registration, clinical, print pages).
