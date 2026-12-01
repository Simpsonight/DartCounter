# Core Refactor and Online Prep Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move all dart game rules into a pure `core/game/` module with replay-based undo, make the Pinia store a thin adapter that returns a `TurnOutcome`, fix every bug listed in the spec, and bring dependencies, typecheck, lint and CI to a clean state.

**Architecture:** `core/game/` holds types, validation, reducer and display helpers with no Vue/Nuxt imports. `stores/game.ts` owns `currentGame` and `pendingDarts`, calls the reducer, persists via one `toPlain()` serializer, and archives matches in one IndexedDB transaction. `ScoreEntry` becomes a controlled component; the game page reacts to `TurnOutcome` instead of deriving results.

**Tech Stack:** Nuxt 3.21, Vue 3.5, Pinia 2, TypeScript 5.9, Vitest 5, @nuxt/eslint, IndexedDB.

**Spec:** `docs/superpowers/specs/2026-11-30-core-refactor-and-online-prep-design.md`

## Global Constraints

- `core/game/**` imports only relative files and `~/utils/constants`. No `vue`, `pinia`, `#imports`, Nuxt auto-imports, `Date.now()`, `Math.random()`, `crypto`.
- All timestamps on `Game`, `Turn`, `Match`, `MatchSummary` are `number` (epoch ms). `Player.createdAt/updatedAt` stay `Date`.
- `GameSettings.sets` and `GameSettings.legs` are required numbers, normalized to `1` in `createGame`. Win threshold is `Math.ceil(n / 2)`.
- Average = `pointsScored / dartCount * 3`, bust darts count as darts with 0 points.
- Checkout attempt: `scoreBeforeTurn <= 170`, player `hasStarted`, and not (`doubleOut && isImpossibleCheckout(scoreBeforeTurn)`). Busts count as attempts.
- Leg N (1-based, global over sets) starts at player `(startingPlayerIndex + N - 1) % players.length`. After a non-checkout turn, next player is `(indexOf(turn.playerId) + 1) % players.length`.
- Undo only while `status === 'active'`. `undoLastDart` on a bot turn behaves like `undoLastTurn` with `pendingDarts: []`.
- `loadGame` always replays from `turns`. `pendingDarts` are never persisted.
- No Nuxt 4, Pinia 4, Tailwind 4, Supabase in this plan. Lint scope: `core composables stores utils tests`.
- Each task ends with `npm run test`, `npm run typecheck` and (where UI changes) `npm run build` green, then a commit. Commit messages end with the attribution lines from the session reminder.

## Review Focus

1. A 2-player Best-of-3-legs game where the second leg is won and then undone twice must return to the exact pre-checkout state including the opponent's score (Task 3 test `undo across leg boundary restores opponent score`).
2. Double-in player hits D20 then busts in the same turn: score unchanged, `hasStarted` stays false (Task 2 test `double-in then bust keeps hasStarted false`).
3. Bot throwing while the user presses Exit: no `recordTurn` after unmount, no resurrected game in IndexedDB (Task 8 manual check plus `cancel()` unit test in Task 8).
4. Reloading mid-leg-2 of a game saved by the old app version (Date objects, no `startingPlayerIndex`, no `pointsScored`) must load and continue (Task 6 test `loadGame normalizes legacy record`).
5. Solo training game checkout must not produce `-Infinity` in the toast (Task 8 test on `setsWonByOthers`).

---

### Task 1: Dependencies, scripts, typecheck, lint, CI

**Files:**
- Modify: `package.json`, `tsconfig.json`, `vitest.config.ts`, `nuxt.config.ts`, `composables/useMatchHistory.ts:11,27`, `components/game/ScoreEntry.vue:21`
- Create: `eslint.config.mjs`, `.github/workflows/ci.yml`

**Interfaces:**
- Produces: scripts `test` (`vitest run`), `test:watch`, `typecheck` (`nuxt typecheck`), `lint` (`eslint core composables stores utils tests`), `test:coverage`.

- [ ] **Step 1: Update in-range deps and remove dead ones**

Run: `npm update && npm uninstall @headlessui/vue @vue/test-utils uuid @types/uuid`
Then in `package.json` set `"vue": "^3.5.0"`, `"nuxt": "^3.21.0"`.

- [ ] **Step 2: Replace uuid with `crypto.randomUUID()`**

In `stores/game.ts` and `stores/players.ts` remove the `uuid` import, replace `uuidv4()` with `crypto.randomUUID()`. Remove `"types": ["@types/uuid"]` from `tsconfig.json`.

- [ ] **Step 3: Install tooling**

Run: `npm install -D vitest@^5 @vitest/coverage-v8@^5 @types/node vue-tsc @nuxt/eslint eslint`
Add `@nuxt/eslint` to `modules` in `nuxt.config.ts`. Create `eslint.config.mjs`:
```js
import withNuxt from './.nuxt/eslint.config.mjs'
export default withNuxt()
```
Run `npx nuxt prepare` so `.nuxt/eslint.config.mjs` exists.

- [ ] **Step 4: Scripts**

In `package.json`:
```json
"test": "vitest run",
"test:watch": "vitest",
"test:coverage": "vitest run --coverage",
"typecheck": "nuxt typecheck",
"lint": "eslint core composables stores utils tests"
```
(`core` does not exist yet; eslint tolerates a missing dir only with `--no-error-on-unmatched-pattern`, add that flag.)

- [ ] **Step 5: Fix existing type errors**

- `composables/useMatchHistory.ts`: `getAll<Match>('matches')` → `getAll('matches')`, `get<Match>('matches', id)` → `get('matches', id)`.
- `components/game/ScoreEntry.vue:21`: pass `:pending-score="pendingScore ?? undefined"` to Numpad.

- [ ] **Step 6: Verify**

Run: `npm run typecheck && npm run lint && npm run test && npm run build`
Expected: all exit 0, 157 tests pass. Fix any lint errors in `composables stores utils tests` (expect `any` and unused-var findings; fix them, do not disable rules).

- [ ] **Step 7: CI**

Create `.github/workflows/ci.yml`: on push and pull_request, `actions/checkout@v4`, `actions/setup-node@v4` with `node-version: 22` and `cache: npm`, then `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -m "chore: update deps, remove unused packages, add typecheck/lint/CI"
```

---

### Task 2: `core/game/types.ts` and `core/game/validation.ts`

**Files:**
- Create: `core/game/types.ts`, `core/game/validation.ts`, `core/game/index.ts`, `utils/time.ts`
- Modify: `types/game.ts`, `types/score.ts`, `types/match.ts`, `composables/useScoreValidation.ts`
- Test: `tests/unit/core/validation.spec.ts`, `tests/unit/utils/time.spec.ts`

**Interfaces:**
- Produces (`core/game/types.ts`):
```ts
export type GameMode = '301' | '501' | '701'
export type GameStatus = 'setup' | 'active' | 'paused' | 'completed'
export interface GameSettings { doubleIn: boolean; doubleOut: boolean; sets: number; legs: number }
export interface Dart { score: number; multiplier: 1 | 2 | 3; totalValue: number; segment: string }
export interface Turn { id: string; gameId: string; playerId: string; turnNumber: number; setNumber: number; legNumber: number; darts: Dart[]; scoreBeforeTurn: number; scoreAfterTurn: number; totalScore: number; isBust: boolean; isCheckout: boolean; timestamp: number }
export interface GamePlayer { playerId: string; playerName: string; playerAvatar?: string; remainingScore: number; turnCount: number; dartCount: number; pointsScored: number; averageScore: number; checkoutAttempts: number; successfulCheckouts: number; hasStarted: boolean; isBot?: boolean; botDifficulty?: BotDifficulty }
export interface Game { id: string; mode: GameMode; status: GameStatus; players: GamePlayer[]; currentPlayerIndex: number; startingPlayerIndex: number; turns: Turn[]; settings: GameSettings; startedAt: number; completedAt?: number; winnerId?: string; currentSet: number; currentLeg: number; setsWon: Record<string, number>; legsWon: Record<string, number> }
export interface PlayerInit { playerId: string; playerName: string; playerAvatar?: string; isBot?: boolean; botDifficulty?: BotDifficulty }
export interface GameContext { now: number; id: () => string }
export interface TurnOutcome { turn: Turn; isBust: boolean; isCheckout: boolean; legWon: boolean; setWon: boolean; matchWon: boolean; legNumber: number; setNumber: number; setScore?: { winner: number; best: number } }
export interface ScoreEntryResult { darts: Dart[]; totalScore: number; isValid: boolean; isBust: boolean; isCheckout: boolean; errorMessage?: string }
```
- Produces (`core/game/validation.ts`): pure functions with the same names and signatures as today's `useScoreValidation` return members: `isImpossibleCheckout`, `isValidDartScore`, `calculateDartValue`, `getDartSegment`, `isBust`, `isValidCheckout`, `canStart`, `validateScoreEntry`, `getMaxPossibleRemaining`. `BotDifficulty` is imported from `~/types/bot` (type-only).
- Produces (`utils/time.ts`): `export const toEpochMs = (v: Date | string | number | undefined | null): number` (undefined/null/invalid → `0`).

- [ ] **Step 1: Write failing tests**

`tests/unit/utils/time.spec.ts`:
```ts
import { toEpochMs } from '~/utils/time'
it('passes numbers through', () => expect(toEpochMs(1700000000000)).toBe(1700000000000))
it('converts Date and ISO string', () => {
  const d = new Date('2026-01-01T00:00:00Z')
  expect(toEpochMs(d)).toBe(d.getTime())
  expect(toEpochMs(d.toISOString())).toBe(d.getTime())
})
it('returns 0 for undefined, null, garbage', () => { expect(toEpochMs(undefined)).toBe(0); expect(toEpochMs(null)).toBe(0); expect(toEpochMs('nope')).toBe(0) })
```
`tests/unit/core/validation.spec.ts` (helper `const d = (score: number, m: 1|2|3): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })`):
```ts
const dblIn = { doubleIn: true, doubleOut: true, sets: 1, legs: 1 }
it('double-in then bust keeps turn void', () => {
  const r = validateScoreEntry([d(20,2), d(20,3), d(20,3)], 100, dblIn, false) // 40 + 60 + 60 = 160 > 100
  expect(r.isBust).toBe(true); expect(r.totalScore).toBe(0)
})
it('double-in then checkout in same turn is a checkout', () => {
  const r = validateScoreEntry([d(20,2), d(20,1), d(20,2)], 100, dblIn, false) // 40 + 20 + 40 = 100
  expect(r.isCheckout).toBe(true); expect(r.isBust).toBe(false); expect(r.totalScore).toBe(100)
})
it('double-in: only darts from first double count', () => {
  const r = validateScoreEntry([d(20,1), d(16,2), d(20,1)], 501, dblIn, false)
  expect(r.totalScore).toBe(52)
})
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run tests/unit/core tests/unit/utils`
Expected: FAIL (modules not found).

- [ ] **Step 3: Create `core/game/types.ts`, `utils/time.ts`, move validation**

Move the body of `composables/useScoreValidation.ts` into `core/game/validation.ts` as top-level exported functions. In the double-in branch, after computing `totalScore` from `dartsAfterDouble`, compute `remainingAfter = remaining - totalScore` and apply the same bust/checkout rules as the normal branch (reuse the normal-branch code by extracting a local `finish(darts, totalScore, remaining, settings): ScoreEntryResult`). `composables/useScoreValidation.ts` becomes:
```ts
import * as v from '~/core/game/validation'
export const useScoreValidation = () => v
```
`types/game.ts`, `types/score.ts` become `export type { ... } from '~/core/game/types'` (keep `CheckoutSuggestion`, `CheckoutCombination` in `types/score.ts`; rename old `ScoreEntry` interface consumers to `ScoreEntryResult`, grep for `ScoreEntry` type imports). `types/match.ts`: `startedAt: number`, `completedAt: number`, add `legsWon?: Record<string, number>`; `MatchSummary.completedAt: number`. `core/game/index.ts` re-exports types and validation.

- [ ] **Step 4: Run all tests and typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS. Typecheck will flag `stores/game.ts` (Date vs number, missing `pointsScored`/`startingPlayerIndex`); patch the store minimally (`Date.now()`, `pointsScored: 0`, `startingPlayerIndex: 0`, `completedAt = Date.now()`, `duration = completedAt - startedAt`) so it compiles. Behavior changes land in Task 6.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "refactor: introduce core/game types and pure validation, epoch-ms timestamps"
```

---

### Task 3: `core/game/reducer.ts`

**Files:**
- Create: `core/game/reducer.ts`
- Modify: `core/game/index.ts`
- Test: `tests/unit/core/reducer.spec.ts`

**Interfaces:**
- Consumes: Task 2 types and validation, `GAME_MODES`, `MAX_CHECKOUT` from `~/utils/constants`.
- Produces:
```ts
export interface CreateGameInput { id: string; mode: GameMode; settings: Partial<GameSettings> & { doubleIn: boolean; doubleOut: boolean }; players: PlayerInit[]; startedAt: number; startingPlayerIndex?: number }
export function createGame(input: CreateGameInput): Game
export function initialState(game: Game): Game          // same id/mode/settings/players(reset)/startingPlayerIndex, turns: [], status 'active'
export function applyTurnToState(game: Game, turn: Turn): Game   // pure, returns new object
export function replay(game: Game, turns: Turn[] = game.turns): Game
export function applyTurn(game: Game, darts: Dart[], ctx: GameContext): { game: Game; outcome: TurnOutcome }
export function undoLastTurn(game: Game): Game
export function undoLastDart(game: Game): { game: Game; pendingDarts: Dart[] }
export function legsWonFromTurns(turns: Turn[]): Record<string, number>
```
- `applyTurn` throws `Error(result.errorMessage)` when `validateScoreEntry(...).isValid === false`; throws `Error('Game is not active')` when `status !== 'active'`.
- `undoLastTurn`/`undoLastDart` return the input unchanged when `status !== 'active'` or `turns.length === 0`.

- [ ] **Step 1: Write failing tests**

`tests/unit/core/reducer.spec.ts` with helpers:
```ts
const d = (score: number, m: 1|2|3 = 1): Dart => ({ score, multiplier: m, totalValue: score * m, segment: '' })
const ctx = (): GameContext => { let n = 0; return { now: 1_000, id: () => `t${++n}` } }
const mk = (over: Partial<CreateGameInput> = {}) => createGame({ id: 'g1', mode: '501', settings: { doubleIn: false, doubleOut: true }, players: [{ playerId: 'a', playerName: 'A' }, { playerId: 'b', playerName: 'B' }], startedAt: 0, ...over })
const play = (g: Game, seq: Dart[][], c = ctx()) => seq.reduce((acc, darts) => applyTurn(acc, darts, c).game, g)
const T20x3 = [d(20,3), d(20,3), d(20,3)]
```
Tests (names and assertions):
- `createGame normalizes settings and seeds players`: `settings.sets === 1`, `legs === 1`, `players[0].remainingScore === 501`, `pointsScored === 0`, `hasStarted === true`, `startingPlayerIndex === 0`, `currentPlayerIndex === 0`.
- `createGame double-in sets hasStarted false`.
- `applyTurn scores and advances player`: after `T20x3` by a → `players[0].remainingScore === 321`, `dartCount === 3`, `pointsScored === 180`, `averageScore === 180`, `currentPlayerIndex === 1`, `outcome.isBust === false`, `turns.length === 1`.
- `bust counts darts with zero points`: a at 20 throws `[d(20,3)]` → `remainingScore === 20`, `dartCount === 1`, `turnCount === 1`, `pointsScored === 0`, `outcome.isBust === true`.
- `average is 3-dart over whole match`: `T20x3` then bust `[d(20,3)]` at some point: `averageScore` equals `pointsScored / dartCount * 3`.
- `checkout wins leg, resets scores, rotates starter`: game `legs: 3`; bring a to 40 via `play`, then `[d(20,2)]`: `outcome.isCheckout && outcome.legWon && !outcome.setWon`, `legsWon.a === 1`, `currentLeg === 2`, every `remainingScore === 501`, `currentPlayerIndex === 1` (leg 2 starts with b).
- `third leg starts with player a again`: after two legs won → `currentPlayerIndex === 0`.
- `set won resets legs and reports setScore`: `sets: 3, legs: 1`: one checkout → `outcome.setWon`, `setsWon.a === 1`, `legsWon.a === 0`, `currentSet === 2`, `outcome.setScore` equals `{ winner: 1, best: 3 }`.
- `match won sets status completed and winnerId`: default settings → `outcome.matchWon`, `game.status === 'completed'`, `winnerId === 'a'`, `completedAt === 1000`.
- `applyTurn on completed game throws`.
- `checkout attempt counting`: a at 170 busts with `[d(20,3), d(20,3), d(25,1)]`... simpler: a at 100 throws `[d(20,1)]` (no finish) → `checkoutAttempts === 1`; a at 169 with doubleOut throws `[d(20,1)]` → `checkoutAttempts` unchanged; a at 200 → unchanged.
- `double-in player without start does not count attempts and hasStarted flips on first double`: `doubleIn: true`, mode `'301'`, a throws `[d(20,1), d(20,1), d(20,1)]` → bust, `hasStarted === false`, `checkoutAttempts === 0`; then `[d(20,2)]` → `hasStarted === true`, `remainingScore === 261`.
- `undoLastTurn restores previous state exactly`: for every prefix of a scripted 2-player sequence `expect(undoLastTurn(applyTurn(s, darts, c).game)).toEqual(s)`.
- `undo across leg boundary restores opponent score`: legs 3; b has thrown `T20x3` once (321), a checks out leg 1; `undoLastTurn` → `players[1].remainingScore === 321`, `legsWon.a === 0`, `currentLeg === 1`, `currentPlayerIndex === 0`.
- `undo across set boundary restores legsWon`: sets 3, legs 3; after set win undo → `setsWon.a === 0`, `legsWon.a === 1`, `currentSet === 1`.
- `undoLastDart returns remaining darts as pending and removes the turn`: a throws `[d(20,3), d(19,3), d(5,1)]`; `undoLastDart` → `pendingDarts` deep-equals `[d(20,3), d(19,3)]`, `game.turns.length === 0`, `players[0].remainingScore === 501`, `currentPlayerIndex === 0`.
- `undoLastDart on single-dart turn returns empty pending`.
- `undoLastDart on bot turn drops whole turn`: players `[a, { playerId: 'bot', playerName: 'Bot', isBot: true, botDifficulty: 'easy' }]`; a throws, bot throws 3 darts; `undoLastDart` → `pendingDarts` is `[]`, `turns.length === 1`.
- `undo on completed game is a no-op`.
- `replay reproduces state and survives JSON round trip`: `const g = play(mk({ settings: {..., legs: 3} }), script)`; `expect(replay(JSON.parse(JSON.stringify(g)))).toEqual(g)`.
- `legsWonFromTurns counts checkouts per player`.

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run tests/unit/core/reducer.spec.ts`
Expected: FAIL, `reducer` module not found.

- [ ] **Step 3: Implement `core/game/reducer.ts`**

Approach notes the signatures do not determine:
- `applyTurnToState` clones with `structuredClone(game)`, then: find player by `turn.playerId`; `turnCount++`, `dartCount += turn.darts.length`; if not bust: `remainingScore = turn.scoreAfterTurn`, `pointsScored += turn.totalScore`, `hasStarted = true`; attempt counting per Global Constraints using `hasStarted` **before** the turn; `averageScore = dartCount ? pointsScored / dartCount * 3 : 0`; push turn; if checkout → leg/set/match progression (reset `remainingScore` to `GAME_MODES[mode]` and `hasStarted = !settings.doubleIn` for all players on new leg/set; `legsWon` zeroed on new set); next player: on checkout `legsCompleted = turns.filter(t => t.isCheckout).length`, `currentPlayerIndex = (startingPlayerIndex + legsCompleted) % n`; else `(idx + 1) % n`; on match won `status = 'completed'`, `completedAt = turn.timestamp`, `winnerId`.
- `applyTurn` builds the `Turn` (`turnNumber` = count of this player's turns in the current set+leg + 1) from `validateScoreEntry(darts, player.remainingScore, settings, player.hasStarted)` and derives `outcome` by comparing `before` and `after` (`legWon = turn.isCheckout`, `setWon = after.setsWon[pid] > before.setsWon[pid] || matchWon`, `matchWon = after.status === 'completed'`, `legNumber = before.currentLeg`, `setNumber = before.currentSet`, `setScore` when `setWon`: `{ winner: after.setsWon[pid], best: settings.sets }`).
- `undoLastDart`: if last turn's player `isBot` → `{ game: undoLastTurn(game), pendingDarts: [] }`; else `{ game: undoLastTurn(game), pendingDarts: last.darts.slice(0, -1) }`.

- [ ] **Step 4: Run tests**

Run: `npx vitest run tests/unit/core/reducer.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add core tests/unit/core && git commit -m "feat(core): pure game reducer with replay-based undo"
```

---

### Task 4: `core/game/display.ts`

**Files:**
- Create: `core/game/display.ts`
- Modify: `composables/useDisplayScore.ts` (becomes re-export), `core/game/index.ts`
- Test: `tests/unit/core/display.spec.ts`

**Interfaces:**
- Produces:
```ts
export function provisionalScore(remaining: number, darts: Dart[], settings: GameSettings, hasStarted: boolean): number
export function isTurnComplete(remaining: number, darts: Dart[], settings: GameSettings, hasStarted: boolean): boolean
```
- `isTurnComplete` is true when `darts.length >= 3`, or `validateScoreEntry(darts, remaining, settings, hasStarted)` reports `isBust` or `isCheckout`. Exception: in double-in mode before a double is hit, fewer than 3 darts is never complete.
- `composables/useDisplayScore.ts`: `export const useDisplayScore = () => ({ calculateProvisionalScore: provisionalScore })`.

- [ ] **Step 1: Write failing tests**

```ts
const std = { doubleIn: false, doubleOut: true, sets: 1, legs: 1 }
it('provisional subtracts darts', () => expect(provisionalScore(501, [d(20,3)], std, true)).toBe(441))
it('provisional ignores darts before first double in double-in', () => expect(provisionalScore(501, [d(20,1), d(20,2)], { ...std, doubleIn: true }, false)).toBe(461))
it('provisional never below 0', () => expect(provisionalScore(10, [d(20,1)], std, true)).toBe(0))
it('turn complete after 3 darts', () => expect(isTurnComplete(501, [d(1),d(1),d(1)], std, true)).toBe(true))
it('turn complete on bust', () => expect(isTurnComplete(10, [d(20,1)], std, true)).toBe(true))
it('turn complete on checkout', () => expect(isTurnComplete(40, [d(20,2)], std, true)).toBe(true))
it('turn not complete on 1 dart normal', () => expect(isTurnComplete(501, [d(20,1)], std, true)).toBe(false))
it('double-in: two singles not complete', () => expect(isTurnComplete(501, [d(20,1), d(20,1)], { ...std, doubleIn: true }, false)).toBe(false))
```

- [ ] **Step 2: Run, expect failure.** `npx vitest run tests/unit/core/display.spec.ts`

- [ ] **Step 3: Implement**, moving the body of `useDisplayScore.calculateProvisionalScore` into `provisionalScore`.

- [ ] **Step 4: Run** `npm test` → PASS. **Commit:** `feat(core): display helpers provisionalScore and isTurnComplete`

---

### Task 5: IndexedDB hardening

**Files:**
- Modify: `composables/useIndexedDB.ts`

**Interfaces:**
- Produces, added to the returned object:
```ts
archiveMatch(match: Match, gameId: string): Promise<void>   // one readwrite tx over ['matches','activeGames']: put(match), delete(gameId); resolves on tx.oncomplete, rejects on tx.onerror/onabort with tx.error
```
- `openDB()` caches the pending promise (second caller awaits the same open). On `db.onversionchange` the connection is closed and `dbInstance`/cached promise reset. `request.onblocked` rejects with `Error('IndexedDB upgrade blocked by another tab')`.
- Existing `put`/`add`/`remove`/`get`/`getAll` unchanged in signature; they must resolve on `transaction.oncomplete` for write operations (not on `request.onsuccess`).

- [ ] **Step 1: Implement** the above in `composables/useIndexedDB.ts`. Replace `any` in `DBSchema.settings.value` with `unknown`, and `getAllByIndex(value: any)` with `IDBValidKey | IDBKeyRange`.

- [ ] **Step 2: Verify** `npm run typecheck && npm run lint && npm run build` → exit 0. (No DOM in Vitest; this task has no unit test. Manual check happens in Task 10.)

- [ ] **Step 3: Commit:** `fix(db): atomic match archive, open promise cache, versionchange handling`

---

### Task 6: Store as thin adapter

**Files:**
- Modify: `stores/game.ts` (rewrite), `types/match.ts` (if `legsWon` not yet added)
- Test: `tests/unit/stores/game.spec.ts`

**Interfaces:**
- Consumes: Task 3 reducer, Task 5 `archiveMatch`, `toEpochMs`.
- Produces (store `useGameStore`):
```ts
currentGame: Ref<Game | null>; pendingDarts: Ref<Dart[]>; loading: Ref<boolean>; error: Ref<string | null>; isSubmitting: Ref<boolean>
currentPlayer: ComputedRef<GamePlayer | null>; isGameActive; isCurrentPlayerBot; winner; canUndo: ComputedRef<boolean>   // active && (pendingDarts.length > 0 || turns.length > 0)
createGame(mode: GameMode, players: Player[], settings: GameSettings): Promise<Game>
loadGame(id: string): Promise<Game | undefined>
addDart(dart: Dart): void                 // ignored when pendingDarts.length >= 3 or !isGameActive
removeLastPendingDart(): void
submitTurn(): Promise<TurnOutcome | null> // null when no pending darts, not active, or isSubmitting
undoLastTurn(): Promise<void>
undoLastDart(): Promise<void>             // pending first, otherwise reducer.undoLastDart → pendingDarts
abandonGame(): Promise<void>
```
- Persistence: `const toPlain = <T>(v: T): T => JSON.parse(JSON.stringify(v))`; every write is `put('activeGames', toPlain(game))`. On `outcome.matchWon`: build `Match` (`legsWon: legsWonFromTurns(game.turns)`, `duration = completedAt - startedAt`, `syncedToSupabase: false`) and call `archiveMatch(toPlain(match), game.id)`.
- `loadGame` normalizes: `startedAt = toEpochMs(raw.startedAt)`, `completedAt` likewise, `turns[].timestamp` likewise, `startingPlayerIndex ??= 0`, `settings.sets ??= 1`, `legs ??= 1`, `players[].pointsScored ??= 0`; then `currentGame.value = replay(normalized)`, `pendingDarts.value = []`.
- `recordTurn` is removed. The reducer is given `toPlain(currentGame.value)` so it never sees a Vue proxy.
- Vitest: stores use Nuxt auto-imports (`ref`, `computed`, `useIndexedDB`). For the test, add `vitest.config.ts` → `test.setupFiles: ['tests/setup.ts']` where `tests/setup.ts` does `vi.stubGlobal('ref', ref)` etc. from `vue`, and `vi.mock('~/composables/useIndexedDB', ...)` with an in-memory fake (`put/get/add/remove/getAll/archiveMatch` over a `Map` per store). Also `vi.stubGlobal('useIndexedDB', fake)` because the store calls it unqualified.

- [ ] **Step 1: Write failing tests** (`setActivePinia(createPinia())` in `beforeEach`):

- `submitTurn applies pending darts and returns outcome`: create game (2 players from `Player` fixtures), `addDart` ×3 T20, `await submitTurn()` → `outcome.isBust === false`, `pendingDarts` empty, fake `activeGames` has the game with `turns.length === 1`.
- `submitTurn is ignored while submitting`: call twice without awaiting first → second resolves `null`, fake store has exactly 1 turn.
- `undoLastDart pops pending first`.
- `undoLastDart on committed turn yields pending darts`: after submit of 3 darts → `pendingDarts.length === 2`, `currentGame.turns.length === 0`.
- `match won archives in one call`: default settings, drive a to checkout via `addDart`/`submitTurn` → fake `matches` has 1 entry with `legsWon.a === 1`, `activeGames` empty, `outcome.matchWon === true`.
- `loadGame normalizes legacy record`: seed fake `activeGames` with an object using `startedAt: new Date(0)`, no `startingPlayerIndex`, players without `pointsScored`, two turns with `timestamp: new Date()`; `await loadGame(id)` → `currentGame.startedAt === 0`, `startingPlayerIndex === 0`, `players[0].pointsScored` is a number, `turns[0].timestamp` is a number.
- `canUndo false when completed`.

- [ ] **Step 2: Run, expect failure.** `npx vitest run tests/unit/stores/game.spec.ts`

- [ ] **Step 3: Rewrite `stores/game.ts`** per Interfaces. Keep `GAME_MODES` import, `createGame` maps `Player[]` to `PlayerInit[]` using `player.isBot ?? isBotPlayerId(player.id)` and `player.botDifficulty ?? getBotDifficultyFromId(player.id)`.

- [ ] **Step 4: Run** `npm test && npm run typecheck`. Typecheck will now fail in `pages/game/[id].vue` (`recordTurn`, `undoLastDart(dart, playerId)`) — acceptable until Task 8; run `npx vitest run` green and commit with `--no-verify` not needed (no hooks).

- [ ] **Step 5: Commit:** `refactor(store): game store as thin adapter over core reducer`

---

### Task 7: Controlled `ScoreEntry`, display helpers in components

**Files:**
- Modify: `components/game/ScoreEntry.vue`, `components/game/PlayerCard.vue`, `components/game/CheckoutSuggestions.vue` (only if it computes provisional score)

**Interfaces:**
- `ScoreEntry` props: `darts: Dart[]`, `remainingScore: number`, `canDelete?: boolean`, `gameSettings: GameSettings`, `hasStarted?: boolean`. Emits: `dart: [dart: Dart]`, `submit: []`, `delete: []`. No `defineExpose`, no internal `currentDarts`.
- Auto-submit: after emitting `dart`, if `isTurnComplete(remainingScore, [...darts, dart], gameSettings, hasStarted)` then `timer = setTimeout(() => emit('submit'), 300)`. `timer` is a single ref, cleared in the `delete` handler and `onUnmounted`.
- Warnings (`bustWarning`, `warningMessage`) computed from `validateScoreEntry(props.darts, ...)` instead of inline rules; keep today's texts.
- `PlayerCard` uses `provisionalScore` from `~/core/game` (the `useDisplayScore` re-export also works; prefer the core import).

- [ ] **Step 1: Rewrite `ScoreEntry.vue` script** per Interfaces; template unchanged except `currentDarts` → `props.darts`.
- [ ] **Step 2: Update `PlayerCard.vue`** import.
- [ ] **Step 3: Verify** `npm run build` → exit 0 (typecheck of the page still red until Task 8).
- [ ] **Step 4: Commit:** `refactor(ui): controlled ScoreEntry driven by core isTurnComplete`

---

### Task 8: Game page, bot player, new-game page

**Files:**
- Modify: `pages/game/[id].vue`, `composables/useBotPlayer.ts`, `composables/useBotDartGenerator.ts`, `pages/game/new.vue`
- Test: `tests/unit/composables/useBotPlayer.spec.ts`, `tests/unit/core/setsWonByOthers.spec.ts` (helper lives in `core/game/display.ts`)

**Interfaces:**
- `core/game/display.ts` gains `export function setsWonByOthers(setsWon: Record<string, number>, playerId: string): number` → `Math.max(0, ...others)`.
- `useBotDartGenerator`: `generateBotTurn(remaining, difficulty, settings, hasStarted, rng: () => number = Math.random)`; `getThinkingDelay(difficulty, rng = Math.random)`. Thread `rng` through internal helpers (replace every `Math.random()`).
- `useBotPlayer`:
```ts
executeBotTurn(opts: { remainingScore: number; difficulty: BotDifficulty; settings: GameSettings; hasStarted: boolean; onDartThrown?: (dart: Dart, index: number) => void; onTurnComplete?: (darts: Dart[]) => void | Promise<void>; rng?: () => number; dartDelayMs?: number }): Promise<Dart[]>
cancel(): void
isExecuting: Readonly<Ref<boolean>>
```
  A module-level-free generation counter inside the composable: `cancel()` increments it; the loop checks `gen !== myGen` after every `await` and returns `[]` without calling `onTurnComplete`. `onTurnComplete` is awaited inside the `try`. Remove `isBotPlayer`/`getBotDifficultyFromPlayerId` (use `~/types/bot`).
- Page `pages/game/[id].vue`:
  - remove `currentDarts`, `dartHistory`, `lastDartsPerPlayer`, `scoreEntryRef`, `handleDartThrown` bookkeeping; use `pendingDarts` from the store.
  - `lastDartsFor(playerId)`: computed map from `game.turns` filtered to `currentSet/currentLeg`, last turn per player; active player with pending darts shows `pendingDarts`.
  - `handleDart(dart) → gameStore.addDart(dart)`; `handleSubmit → const outcome = await gameStore.submitTurn()`; `handleDeleteLast → gameStore.undoLastDart()`.
  - `onOutcome(outcome)`: bust → `sound.playBust()` + existing bust toast; `matchWon` → `playWinMatch` + match toast using `setsWonByOthers`; `setWon` → `playCheckout` + "SET WON" toast with `outcome.setNumber`; `legWon` → `playCheckout` + leg toast with `outcome.legNumber` (single-leg game: "CHECKOUT!"); else 180/140/100 sounds as today.
  - Bot trigger: a single `watch` on `[currentPlayerIndex, isGameActive, turns.length]` → `runBotTurnIfNeeded()`; `onMounted` only calls `loadGame` then `runBotTurnIfNeeded()`. `runBotTurnIfNeeded` returns early when `isBotExecuting`. Bot callbacks: `onDartThrown → gameStore.addDart`, `onTurnComplete → handleSubmit()`.
  - `onBeforeUnmount(() => cancel())`; `handleAbandonGame` calls `cancel()` first. The `setTimeout(navigateTo)` for missing game is stored and cleared on unmount.
  - `canDelete` = `gameStore.canUndo`.
- `pages/game/new.vue`: replace `startsWith('bot-')` with `isBotPlayerId`, remove the two `console.log`, replace `alert` with `useToast().error(message, 'Failed to create game')`, `handleCreatePlayer` error → toast.

- [ ] **Step 1: Write failing tests**

`tests/unit/composables/useBotPlayer.spec.ts` (stub `ref`/`readonly` globals via `tests/setup.ts`, `vi.useFakeTimers()`):
- `cancel stops a running turn without onTurnComplete`: start `executeBotTurn({ ..., rng: () => 0.5, dartDelayMs: 0 })`, `cancel()` before advancing timers, `await vi.runAllTimersAsync()` → `onTurnComplete` not called, `isExecuting.value === false`.
- `onTurnComplete is awaited before isExecuting resets`: `onTurnComplete` returns a promise resolved manually; assert `isExecuting.value === true` until resolved.
- `generateBotTurn is deterministic for a fixed rng`: two calls with `rng: () => 0.42` produce equal arrays.
`tests/unit/core/setsWonByOthers.spec.ts`: `setsWonByOthers({ a: 2 }, 'a') === 0`, `setsWonByOthers({ a: 2, b: 1 }, 'a') === 1`.

- [ ] **Step 2: Run, expect failure.**
- [ ] **Step 3: Implement** per Interfaces (generator, bot player, display helper, page, new.vue).
- [ ] **Step 4: Verify** `npm test && npm run typecheck && npm run lint && npm run build` → all exit 0. This is the first point where typecheck must be fully green again.
- [ ] **Step 5: Commit:** `refactor(game): outcome-driven game page, cancellable bot turns, pending darts in store`

---

### Task 9: Statistics fixes with real-code tests

**Files:**
- Create: `core/game/stats.ts`
- Modify: `composables/useStatistics.ts`, `tests/unit/composables/useStatistics.spec.ts`

**Interfaces:**
- Produces (`core/game/stats.ts`):
```ts
export function threeDartAverage(turns: Turn[], playerId: string): number      // all darts incl. bust, 0 if none
export function firstNineAverage(turns: Turn[], playerId: string): number      // first 3 turns ordered by (setNumber, legNumber, turnNumber), incl. bust
export function countHighScores(turns: Turn[], playerId: string): { oneEighties: number; oneFourtyPlus: number; oneHundredPlus: number }
export function analyzeCheckouts(turns: Turn[], playerId: string): { total: number; averageCheckout: number; highest: number; byRange: Record<'2-40' | '41-80' | '81-120' | '121-170', number> }   // keep today's byRange keys if they differ
```
- `useStatistics` imports these; its `averageCheckout` uses `analyzeCheckouts(...).averageCheckout`; legs stats use `match.legsWon ?? legsWonFromTurns(match.turns)`, `legsPlayed = sum of all players' legsWon`.

- [ ] **Step 1: Rewrite `tests/unit/composables/useStatistics.spec.ts`** to import from `~/core/game/stats` (delete the local copies). Add: `threeDartAverage counts bust darts`: turns `[180 with 3 darts, bust with 1 dart]` → `180 / 4 * 3 === 135`; `firstNineAverage orders by set/leg/turn`: craft turns from leg 2 appearing before leg 1 in the array, assert leg-1 turns are used; `analyzeCheckouts averageCheckout is mean of checkout totals`.
- [ ] **Step 2: Run, expect failure.** `npx vitest run tests/unit/composables/useStatistics.spec.ts`
- [ ] **Step 3: Implement `core/game/stats.ts`**, wire into `useStatistics.ts`, keep public API of `useStatistics` unchanged.
- [ ] **Step 4: Run** `npm test && npm run typecheck` → PASS. **Commit:** `fix(stats): correct averages, checkout average, leg stats; tests hit real code`

---

### Task 10: Cleanup, docs, verification

**Files:**
- Delete: `services/`
- Modify: `CLAUDE.md` (architecture: `core/game/` is the rule source, store is adapter; commands incl. `typecheck`, `lint`), `.gitignore` (remove the `docs/MULTIPLAYER_CONCEPT.md` line so the concept is versioned), `tasks/todo.md`

- [ ] **Step 1: Delete `services/`**, grep for imports (expect none).
- [ ] **Step 2: Update `CLAUDE.md`** sections Commands, Architecture, Data Flow (`Pages → Store → core/game reducer → useIndexedDB`), Testing (`tests/unit/core`, `tests/setup.ts`).
- [ ] **Step 3: Full verification**

Run: `npm run lint && npm run typecheck && npm test && npm run build && npx nuxt preview &` then manual smoke test in the browser (document results in `tasks/todo.md` review section):
1. 2 players, 501, Best of 3 legs: play to a checkout, confirm "LEG WON" toast and starter switches to player 2.
2. Undo (delete) right after the checkout: both scores restored, leg counter back to 1.
3. Win leg 2 as the other player → leg 3 starts with player 1.
4. Best of 3 sets, 1 leg: first checkout shows "SET WON" toast.
5. Bot game: press Exit while bot is throwing → no error, home screen, no active game on reload.
6. Reload mid-game → game continues, pending darts empty.
7. Training (1 player) checkout → toast without `-Infinity`.

- [ ] **Step 4: Commit:** `chore: remove service stubs, update docs`

- [ ] **Step 5: Final review** — dispatch a fresh reviewer over `git diff main...HEAD` (or the whole branch) per superpowers:requesting-code-review, fix findings, re-run verification.
