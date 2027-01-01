# Dart Counter

A professional dart scoring Progressive Web App for 301, 501, and 701 games. Built with Nuxt 3, Vue 3, and TypeScript. Works fully offline and can be installed on iOS and Android.

## Features

- **Game Modes** — 301, 501, 701 with sets and legs
- **Double-In / Double-Out** — Configurable rules per game
- **Checkout Suggestions** — Precomputed suggestions for scores 2–170
- **Bot Opponents** — Three difficulty levels (Beginner, Intermediate, Pro) with realistic throw simulation
- **Online Rounds** — Share a code or link, friends join from their own phones; the host's device runs the game and broadcasts the live state (optional, see below)
- **Camera Scoring (beta)** — A phone on a tripod next to the board detects the darts; pulling them submits the turn (local games, see below)
- **Player Management** — Create and manage player profiles with persistent statistics
- **Statistics** — 3-dart average, first 9 average, checkout percentage, high score tracking (180s, 140+, 100+), performance trends
- **Training Mode** — Solo sessions tracked separately from competitive matches
- **Match History** — Full history with filters by game mode, player, and time period
- **Sound & Haptics** — Audio feedback via Web Audio API and iOS haptic feedback
- **PWA** — Installable, offline-capable, auto-updating

## Tech Stack

- [Nuxt 3](https://nuxt.com/) / [Vue 3](https://vuejs.org/) (Composition API)
- [TypeScript](https://www.typescriptlang.org/) (strict mode)
- [Pinia](https://pinia.vuejs.org/) for state management
- [Tailwind CSS](https://tailwindcss.com/) for styling
- [Vite PWA](https://vite-pwa-org.netlify.app/) with Workbox for offline support
- IndexedDB for local data persistence
- [Vitest](https://vitest.dev/) for testing

## Getting Started

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Production build
npm run build

# Static site generation
npm run generate

# Preview production build
npm run preview
```

## Online mode (optional)

Online rounds need a realtime channel between the phones. The app uses [Supabase Realtime](https://supabase.com/docs/guides/realtime) for that and nothing else: no tables, no SQL, no login. Without the configuration the online pages show a hint and everything else works as before.

1. Create a free Supabase project (any region, any password; the database is not used).
2. In the project go to **Settings → API** and copy the **Project URL** and the **anon public** key.
3. Locally: copy `.env.example` to `.env` and fill in both values. On Vercel: add the same two variables under **Settings → Environment Variables** and redeploy.

```bash
NUXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NUXT_PUBLIC_SUPABASE_KEY=eyJ...
```

How it works: the host's phone plays the match with the normal local game engine and broadcasts the full game state over a channel named after the room code. Guests mirror that state and send their darts as intents; the host validates them (only the player on throw may enter). Finished matches are stored in every participant's local history. If the host's phone goes offline, guests wait until it is back; the host can reload the game page and continue (darts a guest had entered but not yet submitted at that moment are dropped, like a local reload). The channel is a public Realtime channel, so public channels must be allowed in the Supabase project (default).

## Camera scoring (beta)

In a local game, tap **📷 Kamera**. The phone's rear camera looks at the board from a tripod; every detected dart is entered and announced, and pulling the darts submits the turn. It is an input aid with corrections, not tournament-grade autoscoring: one camera and classic image processing, no trained model.

Setup:

- Put the tripod to the side of the board (or to the side and below), **30–50° off the board's axis, 0.7–1.0 m away**, the whole board in the picture. A frontal view does not work: the dart hides its own tip.
- Calibrate once per session: drag the four points onto the outer double wire between 20|1, 6|10, 3|19 and 11|14 until the grid sits on the wires. The traffic light shows whether angle and resolution are good enough; on red the mode does not start.
- The board has to be empty and the picture quiet for a second before the first dart.
- Uncertain darts (close to a wire, tip hidden) are marked; one tap switches to the neighbouring field, a tap on the dart plus the numpad sets any field. "Zug abschicken" submits by hand.
- Needs HTTPS (or localhost) for camera access. Everything runs on the device.

How good the detection is on a real board has not been measured yet. The capture page `/vision-lab` (not linked, open it by hand) records labelled frames on the phone; `npm run vision:eval -- <export.zip>` replays the pipeline over them and prints the go/no-go table of the spec (`docs/superpowers/specs/2027-01-01-camera-scoring-design.md`).

## Testing

```bash
# Run all tests
npm run test

# Run a single test file
npx vitest run tests/unit/core/reducer.spec.ts

# Browser smoke test against the production build (headless Chrome)
npm run build && npm run smoke

# Two-browser online smoke test (host + guest), needs the Supabase variables in .env
npm run build && npm run smoke:online

# Camera scoring end to end: Chrome gets a synthetic clip as its camera (writes ~95 MB to .smoke-shots/, takes about 1.5 minutes)
npm run build && npm run smoke:camera

# Evaluate recordings from /vision-lab
npm run vision:eval -- path/to/vision-lab-export.zip --details
```

## License

This project is licensed under the [MIT License](LICENSE).
