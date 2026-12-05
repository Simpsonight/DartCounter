# Online-Runde über Broadcast – Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Online-Match für den Freundeskreis: Host spielt lokal und sendet den Stand per Supabase Realtime Broadcast, Gäste spiegeln und senden Absichten; Match landet bei allen in der lokalen History.

**Architecture:** Host-authoritativer Zustand über einen Realtime-Channel; kein Backend-Zustand. Transport in `composables/useRoomChannel.ts`, Rollenlogik in `stores/online.ts`, gemeinsame Oberfläche `components/game/GameScreen.vue`.

**Tech Stack:** Nuxt 3.21, Pinia 2, `@supabase/supabase-js` (Realtime Broadcast + Presence), Vitest, playwright-core.

**Spec:** `docs/superpowers/specs/2026-12-01-online-multiplayer-design.md`

## Global Constraints

- Keine neuen Abhängigkeiten außer `@supabase/supabase-js`. Keine Tabellen, kein Auth.
- Core bleibt pur; `Game.online` wird vom Reducer nur durchkopiert.
- Ohne `NUXT_PUBLIC_SUPABASE_URL`/`_KEY` bleibt alles außer `/online*` unverändert; Lint, Typecheck, Tests, Build, `npm run smoke` grün.
- Composables/Stores importieren `ref`/`computed` und andere Composables explizit (Testbarkeit).
- Texte der Online-Seiten auf Deutsch (wie Bot-Texte), bestehende englische Texte unverändert.

## Review Focus

1. Gast tippt drei Darts schneller als das Echo kommt → Zug muss trotzdem nach dem dritten Dart abgeschickt werden (lokales Pending).
2. Host lädt die Spielseite neu → Gäste bekommen innerhalb weniger Sekunden wieder `state`, ohne selbst neu zu laden.
3. Fremder Gast sendet `dart` während er nicht dran ist → Host ignoriert, kein Toast, kein Zustandswechsel.
4. `state` mit `completed` kommt doppelt (Reconnect) → Match nur einmal in `matches`.
5. Online-Match mit Bot: Bot läuft nur auf dem Host, Gast sieht „Bot wirft…“ und die Darts des Bots auf der Karte.

---

### Task 1: `GameScreen` extrahieren

**Files:** Create `components/game/GameScreen.vue`; Modify `pages/game/[id].vue`, `core/game/display.ts`, `stores/game.ts`; Test `tests/unit/core/display.spec.ts`.

**Produces:** `lastTurnsInLeg(game: Game): Map<string, Turn>` in display.ts (Store nutzt es). `GameScreen` Props `{ game: Game; pendingDarts: Dart[]; canDelete: boolean; inputMode: 'numpad' | 'bot' | 'waiting' | 'locked'; waitingText?: string; title: string }`, Emits `dart(Dart)`, `submit`, `delete`, `exit`; Slots `banner` (über den Karten), `waiting-actions` (unter dem Wartetext). Checkout-Hinweise liest die Komponente aus dem Settings-Store. Auto-Scroll zur aktiven Karte wandert mit.

- [ ] Test `lastTurnsInLeg` (nur Turns des aktuellen Sets/Legs, letzter Turn pro Spieler) → RED → implementieren, Store-Computed darauf umstellen → GREEN.
- [ ] `GameScreen.vue` mit dem Active-Template aus der Seite; Seite rendert `<GameGameScreen>` mit `inputMode` = `isCurrentPlayerBot ? 'bot' : 'numpad'`.
- [ ] `npm run typecheck && npm test && npm run build && npm run smoke` → 8/8.
- [ ] Commit `refactor(ui): extract GameScreen from the game page`.

### Task 2: Kleine pure Bausteine

**Files:** Create `utils/roomCode.ts`, `utils/match.ts`, `tests/unit/utils/roomCode.spec.ts`, `tests/unit/utils/match.spec.ts`; Modify `core/game/types.ts`, `core/game/reducer.ts`, `stores/game.ts`, `types/bot.ts`, `types/settings.ts`, `pages/game/new.vue`; Test `tests/unit/core/reducer.spec.ts`.

**Produces:**
- `ROOM_CODE_ALPHABET`, `ROOM_CODE_LENGTH = 6`, `generateRoomCode(rng = Math.random): string`, `normalizeRoomCode(input: string): string` (trim, Großbuchstaben, Leerzeichen/Bindestriche weg), `isValidRoomCode(code: string): boolean`.
- `buildMatch(game: Game): Match` (verschoben, unverändert).
- `OnlineInfo { code: string; hostPlayerId: string }`, `Game.online?`, `CreateGameInput.online?`; `createGame` übernimmt es, `applyTurnToState`/`replay`/Undo erhalten es.
- `createBotPlayer(difficulty: BotDifficulty): Player` in `types/bot.ts` (Logik aus `new.vue` `addBotPlayer`).
- `AppSettings.onlinePlayerId?: string`.
- `useGameStore().createGame(mode, players, settings, online?)`.

- [ ] Tests: Code hat 6 Zeichen aus dem Alphabet; `normalizeRoomCode(' ab-c d12 ')` → `'ABCD12'`; `isValidRoomCode` lehnt `0`/`O`-Verwechsler nur bei fremden Zeichen ab (`'ABCD10'` false); Reducer: `createGame({online})` setzt `game.online`, nach `applyTurn` und `undoLastTurn` noch vorhanden; `buildMatch` liefert `legsWon`, `finalSetScore`.
- [ ] RED → implementieren → GREEN, `npm test`, `npm run typecheck`, `npm run lint`.
- [ ] Commit `feat(core): online info on Game, room codes, buildMatch util, createBotPlayer`.

### Task 3: Supabase-Client und Channel-Wrapper

**Files:** Create `composables/useSupabase.ts`, `composables/useRoomChannel.ts`, `tests/unit/composables/useRoomChannel.spec.ts`, `.env.example`; Modify `nuxt.config.ts`, `package.json`.

**Produces:**
```ts
export const useSupabase: () => { isConfigured: boolean; getClient: () => SupabaseClient }
export type ChannelStatus = 'idle' | 'connecting' | 'connected' | 'error'
export interface PresenceMeta { playerId: string; name: string; avatar?: string; role: 'host' | 'guest' }
export interface RoomChannel {
  status: Ref<ChannelStatus>; presence: Ref<PresenceMeta[]>
  join(meta: PresenceMeta): Promise<void>; leave(): Promise<void>
  send(event: string, payload: unknown): Promise<void>
  on(event: string, handler: (payload: unknown) => void): void
  onConnected(handler: () => void): void
}
export type ChannelClient = Pick<SupabaseClient, 'channel' | 'removeChannel'>
export function createRoomChannel(client: ChannelClient, code: string): RoomChannel
```
Channel-Name `room:${code}`, `config: { broadcast: { self: false }, presence: { key: meta.playerId } }`. `subscribe`-Callback: `SUBSCRIBED` → `connected`, Presence erneut `track`, `onConnected`-Handler; `TIMED_OUT`/`CHANNEL_ERROR` → `error`; `CLOSED` → `idle`. Presence aus `presenceState()` flach gemacht (erster Eintrag pro Key).

- [ ] Test mit gefaktem Client (Objekt mit `channel()` das ein Fake-Channel mit `on/subscribe/track/send/presenceState/unsubscribe` liefert): Status-Übergänge, Presence-Liste, `on('intent')` empfängt Payload von `broadcast`, `onConnected` feuert bei jedem `SUBSCRIBED`, `leave` ruft `removeChannel`.
- [ ] RED → implementieren → GREEN. `npm install @supabase/supabase-js`. `runtimeConfig.public.supabaseUrl = ''`, `supabaseKey = ''`. `.env.example` mit den zwei Variablen.
- [ ] Commit `feat(online): supabase client and room channel wrapper`.

### Task 4: Online-Store, Host-Seite

**Files:** Create `stores/online.ts`, `tests/unit/stores/online.spec.ts`.

**Produces:**
```ts
export type RoomPhase = 'lobby' | 'active' | 'completed' | 'abandoned'
export interface RoomConfig { mode: GameMode; settings: GameSettings; bots: BotDifficulty[] }
export interface RoomState { phase: RoomPhase; config: RoomConfig; game: Game | null; pendingDarts: Dart[] }
export type Intent = { from: string; type: 'dart'; dart: Dart } | { from: string; type: 'submit' } | { from: string; type: 'undo' }
// Store: role, code, phase, config, presence, status, isConfigured, me, lastRemoteOutcome
// Host: createRoom(me: Player): Promise<string /*code*/>, rehost(code: string, me: Player): Promise<void>,
//       updateConfig(patch: Partial<RoomConfig>), start(): Promise<Game>, abandon(): Promise<void>
```
Channel-Factory über `createRoomChannel(useSupabase().getClient(), code)`; im Test per `vi.mock('~/composables/useRoomChannel')` ersetzt. Host-Handler: `intent` → Berechtigung wie Spec §5 → `gameStore.addDart/submitTurn/removeLastPendingDart/undoLastTurn`; `submit`-Outcome nach `lastRemoteOutcome`. `sync` → `broadcastState()`. `bind()` setzt `watch([currentGame, pendingDarts], broadcastState, { deep: true })` und setzt `phase = 'completed'` wenn `currentGame.status === 'completed'`. `start()` baut Spieler: Host, Gäste (Presence-Reihenfolge), `createBotPlayer` je Bot; ruft `gameStore.createGame(mode, players, settings, { code, hostPlayerId })`.

- [ ] Tests: `createRoom` tritt mit `role: 'host'` bei und sendet `state` mit `phase: 'lobby'`; `updateConfig` sendet `state`; `start` erzeugt Spiel mit Host zuerst und Bots hinten, `game.online.code` gesetzt, `phase: 'active'`; `intent dart` vom aktuellen Werfer landet in `pendingDarts`, von einem anderen nicht; `intent submit` liefert `lastRemoteOutcome`; `intent undo` vom Werfer des letzten Zugs nimmt den Zug zurück, von einem anderen nicht; `sync` löst `state` aus; Spielende setzt `phase: 'completed'`.
- [ ] RED → implementieren → GREEN, `npm run lint`, `npm run typecheck`.
- [ ] Commit `feat(online): host side of the online store`.

### Task 5: Online-Store, Gast-Seite

**Files:** Modify `stores/online.ts`, `tests/unit/stores/online.spec.ts`.

**Produces:** `join(code: string, me: Player): Promise<void>`, `leave(): Promise<void>`, `sendDart(dart)`, `sendSubmit()`, `sendUndo()`; State `mirrorGame: Ref<Game | null>`, `guestPending: Ref<Dart[]>`, `hostPresent: ComputedRef<boolean>`, `lastMirrorOutcome: Ref<TurnOutcome | null>` (Delta: neuer letzter Turn gegenüber vorherigem `state` → Outcome über `applyTurn` des alten Spiels nachgerechnet, nur wenn genau ein Turn dazukam), `savedMatchId`.

- [ ] Tests: `join` tritt mit `role: 'guest'` bei und sendet `sync` bei `onConnected`; `state` setzt `phase`, `config`, `mirrorGame`, `guestPending` (Pending vom Host überschreibt lokales); `sendDart` hängt lokal an und sendet `intent`; `state completed` schreibt genau einen Eintrag in `matches`, auch bei zweitem `state`; `state abandoned` setzt Phase; `lastMirrorOutcome` nur bei genau einem neuen Turn.
- [ ] RED → implementieren → GREEN.
- [ ] Commit `feat(online): guest side of the online store`.

### Task 6: Seiten

**Files:** Create `components/online/PlayerPicker.vue`, `pages/online/index.vue`, `pages/online/join/[code].vue`, `pages/online/[code].vue`; Modify `pages/index.vue`, `pages/game/[id].vue`.

- `PlayerPicker`: Liste lokaler Spieler (Players-Store), Vorauswahl `settings.onlinePlayerId`, Inline-Anlegen über das bestehende Formular aus `new.vue` (gleiche Felder), `v-model:player`.
- `/online`: Hinweis wenn `!isConfigured`; Picker; „Raum erstellen“ → `createRoom` → `/online/{code}`; Code-Eingabe (`normalizeRoomCode`) → `/online/join/{code}`.
- `/online/join/[code]`: Picker, „Beitreten“ → `join` → `/online/{code}`.
- `/online/[code]`: ohne Rolle → Redirect zu `/online/join/{code}`. Lobby: Code groß, Teilen (`navigator.share`, sonst Clipboard), Spielerliste aus Presence, Host-Konfiguration (Modus, Double In/Out, Best of Sets/Legs, Bots), „Spiel starten“ (Host, ≥ 2 Spieler) → `start()` → `/game/{id}`. Gast ohne Host-Presence: „Host nicht erreichbar“. Phase `active` (Gast): `GameScreen` mit `mirrorGame`, `inputMode` = ich dran → `numpad`, Bot → `bot`, sonst `waiting`; `status !== 'connected'` → `locked`; Toasts aus `lastMirrorOutcome` (gleiche Logik wie `announceOutcome`, in `composables/useOutcomeAnnouncer.ts` gezogen). `completed` → `CompletedScreen`. `abandoned` → Toast, Startseite.
- Startseite: Button „Online spielen“ → `/online`.
- Spielseite (Host): bei `currentGame.online` → `role === 'host' ? bind() : rehost(code, me)`; Banner mit Verbindungsstatus im Slot; entfernter Mensch am Zug → `waiting` plus Button „Für {name} eintragen“ (schaltet auf `numpad`); `lastRemoteOutcome` → announce; Abbruch → `abandon()`.

- [ ] Umsetzen, `npm run typecheck && npm run lint && npm run build && npm run smoke` (8/8).
- [ ] Commit `feat(online): lobby, join and guest game pages`.

### Task 7: Online-Smoke-Test

**Files:** Create `scripts/smoke-online.mjs`; Modify `package.json` (`smoke:online`), `.gitignore` falls nötig.

Läuft nur mit gesetzten ENV-Variablen (sonst Hinweis und Exit 0). Zwei Browser-Kontexte (Host, Gast) gegen den Build: Host erstellt Spieler „Host“ und Raum; Gast öffnet `/online/join/{code}`, erstellt „Gast“, tritt bei; Host sieht zwei Spieler und startet 301 Best of 1; Gast wirft 3 Darts → Host-Karte zeigt sie; Host wirft; Gast tippt Delete während Host dran ist → nichts passiert; Gast lädt neu → gleicher Stand; Match zu Ende; beide `/history` zeigen den Eintrag.

- [ ] Umsetzen, `npm run build && npm run smoke:online` grün.
- [ ] Commit `test(online): two-browser smoke test`.

### Task 8: Doku und Abschluss

- [ ] README-Abschnitt „Online-Modus einrichten“, CLAUDE.md (Online-Architektur, `smoke:online`), `tasks/todo.md` Review, `tasks/lessons.md`.
- [ ] Commit `docs: online mode`. Danach Final Review und `finishing-a-development-branch`.
