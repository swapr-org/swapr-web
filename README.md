# swapr-web

The single-page web app for swapr, a barter marketplace where users trade their own items for nearby items instead of paying money. It is built with React, Vite and TypeScript and hosted on Cloudflare Pages.

## Requirements

- Node 24 (pinned in `.nvmrc` and in `engines` in `package.json`). With nvm, run `nvm use`.
- npm, using the committed `package-lock.json`.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the Vite dev server on http://localhost:5173 |
| `npm run lint` | Runs ESLint and fails on any warning |
| `npm run typecheck` | Runs the TypeScript compiler without output |
| `npm test` | Runs the Vitest unit tests once |
| `npm run build` | Builds the production bundle into `dist` |
| `npm run preview` | Serves the built `dist` locally |

## Local setup

1. Run `npm install`.
2. Copy `public/config.example.json` to `public/config.json`. The copy is gitignored.
3. In `public/config.json`, replace the placeholders with the QA Supabase project URL and anon key.
4. Run `npm run dev` and open http://localhost:5173.

The build never ships `public/config.json`. It is removed from `dist` after every build, and CI writes the real one at deploy time.

## Runtime config

The app loads `/config.json` from its own origin before it renders anything. The bundle holds no environment values and no defaults, so one build runs in every environment. If the file is missing, is not valid JSON, lacks a key, has an empty key or has an unknown `environment`, the app shows a "Configuration error" screen.

| Key | Purpose |
|---|---|
| `environment` | `local`, `qa` or `prod`. The header shows it as a badge except in `prod`. |
| `supabaseUrl` | The Supabase project URL for sign-in in that environment |
| `supabaseAnonKey` | The Supabase anon key for that environment. It is public, but still comes from config. |
| `userServiceUrl` | The base URL of `user-service` in that environment (`http://localhost:8081` locally) |
| `listingServiceUrl` | The base URL of `listing-service` in that environment (`http://localhost:8082` locally) |
| `chatServiceUrl` | The base URL of `chat-service` in that environment (`http://localhost:8084` locally) |
| `feedServiceUrl` | The base URL of `feed-service` in that environment (`http://localhost:8085` locally) |
| `tradeServiceUrl` | The base URL of `trade-service` in that environment (`http://localhost:8083` locally) |

Code reads the loaded config with the `useConfig` hook from `src/config.tsx`.

## Sign-in and profile

Sign-in uses Supabase Auth through `@supabase/supabase-js`, created from `supabaseUrl` and `supabaseAnonKey`. The client keeps the session in localStorage and refreshes the access token itself, so a user stays signed in across reloads. Every call to `user-service`, `listing-service`, `chat-service`, `feed-service` and `trade-service` sends `Authorization: Bearer <access token>`, and a 401 signs the user out.

| Path | Who | Notes |
|---|---|---|
| `/sign-in`, `/sign-up`, `/forgot-password` | Signed-out visitors | A signed-in user is sent to `/`. |
| `/reset-password` | Anyone with a reset link | Outside both guards, so the session the emailed link creates stays. Shows an expired message when the link is bad or used. |
| `/profile` | Signed-in users | Reachable with an incomplete profile. |
| `/browse` | Signed-in users with a complete profile | Listings within the profile's radius of its city, nearest first, with a category filter kept in `?category=`. |
| `/listings` | Signed-in users with a complete profile | "My listings": the user's own listings in every status, with edit and withdraw for available ones. |
| `/listings/new` | Signed-in users with a complete profile | "List an item". Photos are redrawn in the browser as JPEG, at most 2048 px on the longest side, and uploaded straight to the photo bucket. |
| `/listings/:id/edit` | Signed-in users with a complete profile | "Edit listing", for the user's own available listings. |
| `/listings/:id` | Signed-in users with a complete profile | One listing with its photos and its owner's public profile, and "Make an offer" and "Message owner" on other people's listings. |
| `/listings/:id/offer` | Signed-in users with a complete profile | "Make an offer": 1 to 5 of the user's available items for the listing, with up to 4 more of the owner's items. |
| `/offers`, `/offers/received` | Signed-in users with a complete profile | "My offers": the offers the user sent and received, with their status. A pending sent offer can be withdrawn. They do not poll. |
| `/inbox` | Signed-in users with a complete profile | "Inbox": the user's conversations, most recent activity first. It does not poll. |
| `/inbox/:id` | Signed-in users with a complete profile | One conversation. It asks for new messages 3 seconds after the previous request settles, and pauses while the tab is hidden. |
| `/` | Signed-in users with a complete profile | "Home": the personalised feed from `feed-service`, within the profile's radius of its city. It loads more as the user scrolls, and "Not interested" dismisses an item, with Undo for the latest one. |
| Any other path | Signed-in users with a complete profile | Unknown paths show "Page not found". |

A signed-out visitor on any other path is sent to `/sign-in`. After signing in, the app goes to `/`. Signing up goes to `/` too when Supabase returns a session; when it needs email confirmation (no session), the page says a confirmation link was sent and offers "Resend email". Passwords need at least 6 characters. "Forgot password?" emails a link to `/reset-password`, where the user sets a new password and is signed in. A profile is complete once it has a display name and a city; until then every path except `/profile` sends the user to `/profile`. There they type at least 2 letters of their city, pick it from the matches, set a search radius from 1 to 100 km and save. The first save goes to Home; later saves show "Saved".

### Settings the app relies on

- **Supabase**, in each project, under Authentication → Sign In / Providers: **Allow new users to sign up** is on. **Confirm email** is on in prod, so sign-up there shows a "confirmation link sent" message, and off in QA, so sign-up signs the user in at once. Sign-in never asks for confirmation.
- **Supabase**, in each project, under Authentication → URL Configuration → Redirect URLs: `http://localhost:5173/**`, `https://swapr-web-qa.pages.dev/**` and `https://swapr-web-prod.pages.dev/**`, so confirmation and password-reset links can return to the app.
- **`user-service`**, **`listing-service`**, **`chat-service`**, **`feed-service`** and **`trade-service`**: each one's `CORS_ALLOWED_ORIGINS` includes the app's origin in each environment: `http://localhost:5173` locally, and the `swapr-web-qa.pages.dev` and `swapr-web-prod.pages.dev` URLs in QA and prod.
- **S3**: each photo bucket's CORS rules allow `PUT` with the headers `Content-Type` and `If-None-Match` from the app origins that use it: `http://localhost:5173` and `https://swapr-web-qa.pages.dev` for the QA bucket, `https://swapr-web-prod.pages.dev` for the prod bucket.

## Pipeline

The `pipeline` workflow in `.github/workflows/pipeline.yml` has three jobs:

- `verify` runs on every push to any branch: `npm ci`, lint, type check, unit tests and the production build. It uploads `dist` as an artifact kept for 7 days.
- `deploy-qa` runs after `verify` on a push to `main`, in GitHub Environment `qa`. It writes `config.json` into the artifact from the Environment's variables, deploys it to the Pages project `swapr-web-qa`, and then fails unless `https://swapr-web-qa.pages.dev/config.json` reports `environment` `qa` and the Environment's `SUPABASE_URL` and a non-empty `listingServiceUrl` equal to its `LISTING_SERVICE_URL`, `chatServiceUrl` equal to its `CHAT_SERVICE_URL`, `feedServiceUrl` equal to its `FEED_SERVICE_URL` and `tradeServiceUrl` equal to its `TRADE_SERVICE_URL`. QA deploys run one at a time and are never cancelled.
- `deploy-prod` runs after `deploy-qa`, in GitHub Environment `prod`, and waits for a required reviewer to approve it. It deploys the same artifact to `swapr-web-prod` the same way, never rebuilding. A newer run cancels an older one still waiting or running.

Static hosting files in `public` are published at the root of the build: `_redirects` sends every path to `index.html` so deep links and reloads work, and `_headers` serves `/config.json` with `Cache-Control: no-cache`.

## One-time setup

1. In Cloudflare, create two Pages projects using direct upload (not git integration), named `swapr-web-qa` and `swapr-web-prod`, each with production branch `main`.
2. Create a Cloudflare API token with the permission Account → Cloudflare Pages → Edit, and note the account ID.
3. In this GitHub repo, create the Environments `qa` and `prod`. In each, add:
   - secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`;
   - variables `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `USER_SERVICE_URL`, `LISTING_SERVICE_URL`, `CHAT_SERVICE_URL`, `FEED_SERVICE_URL` and `TRADE_SERVICE_URL` with that environment's values. `USER_SERVICE_URL`, `LISTING_SERVICE_URL`, `CHAT_SERVICE_URL`, `FEED_SERVICE_URL` and `TRADE_SERVICE_URL` are the Render URLs of `user-service`, `listing-service`, `chat-service`, `feed-service` and `trade-service` for that environment. These are variables, not secrets, because they end up public in `config.json`.
4. On `prod`, add yourself as a required reviewer.
5. After the first green run, open both `*.pages.dev` URLs and check the layout at phone and desktop widths. QA should show the "qa" badge, and prod should show no badge.
