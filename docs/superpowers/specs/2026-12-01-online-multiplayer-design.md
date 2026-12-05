# Online-Runde (Phase B) – Design

Datum: 2026-12-05 (ersetzt den Entwurf vom 2026-12-01) · Status: freigegeben · Vorgänger: `2026-11-30-core-refactor-and-online-prep-design.md`

## 1. Absicht

Freunde spielen ein 301/501/701-Match gegeneinander, jeder an seinem Board, jeder mit seinem Handy. Ein Link reicht zum Beitreten. Das fertige Match landet bei jedem in der lokalen Statistik. Nichts davon ist öffentlich, es gibt keine Accounts.

## 2. Ziele, Nicht-Ziele

**Ziele:** Raum per Link/Code, Lobby mit Anwesenheit, Host startet; dieselbe Spieloberfläche wie lokal; der Werfer gibt seine Darts auf seinem Gerät ein, alle sehen sie live; Undo durch den Werfer; Bots; Reload des Gasts und des Hosts überlebt das Match; Match lokal in der History bei allen; lokales Spiel und Build/CI/Smoke bleiben ohne Online-Konfiguration unverändert.

**Nicht-Ziele (v1):** Login, Datenbank, serverseitige Validierung, Host-Wechsel, Chat, Rangliste, Benachrichtigungen. Zuschauen nach dem Start ist erlaubt, weil der Spiegel ohnehin existiert.

## 3. Ansätze

- **Event-Log in Supabase (Tabellen, RLS, Anonymous Auth).** Lückenlos und host-unabhängig, aber Schema, Policies, Konfliktbehandlung und Auth für einen Freundeskreis. Verworfen (zu groß, Entscheidung Simon 2026-12-05).
- **Direkte WebRTC-Verbindung (PeerJS, ohne Account).** Null Konfiguration, aber zwischen Mobilfunknetzen ohne TURN-Server unzuverlässig. Die Mitspieler sind meist an verschiedenen Orten. Verworfen.
- **Gewählt: Host als Quelle der Wahrheit, Spielstand per Broadcast.** Der Host spielt mit dem bestehenden lokalen Game-Store und sendet nach jeder Änderung den ganzen Stand über einen Supabase-Realtime-Channel (öffentlicher Channel, nur anon key). Gäste spiegeln und schicken Absichten. Kein SQL, keine RLS, kein Sign-in. Der Dienst steckt in genau einer Datei (`composables/useRoomChannel.ts`).

## 4. Rahmen

Nuxt 3.21 / Pinia 2, Vercel statisch, Supabase Free (256 KB pro Nachricht, 100 Nachrichten/s pro Channel; ein Match mit 300 Zügen liegt unter 100 KB, wir senden eine Nachricht pro Dart). Konfiguration über `NUXT_PUBLIC_SUPABASE_URL` und `NUXT_PUBLIC_SUPABASE_KEY`; fehlen sie, zeigt `/online` „Online-Modus ist nicht konfiguriert“.

## 5. Modell

**Identität.** Beim Beitreten wählt man einen seiner lokalen Spieler („Wer bist du?“), gemerkt als `onlinePlayerId` in den Settings. Dessen `Player.id` (UUID) ist die `playerId` im Spiel. Das Match wird deshalb bei jedem 1:1 gespeichert, ohne ID-Umschreibung. Gegner stehen mit ihrer UUID und ihrem Namen in der History.

**Raum.** Channel `room:{CODE}`, Code 6 Zeichen aus `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, Link `/online/join/{CODE}`. Presence pro Teilnehmer: `{ playerId, name, avatar?, role: 'host' | 'guest' }`, Presence-Key = `playerId` (Reload ersetzt den Eintrag). Kein Host in der Presence → „Host nicht erreichbar“.

**Nachrichten.**
- `state` (Host → alle, nach jeder Änderung und auf `sync`): `{ phase: 'lobby' | 'active' | 'completed' | 'abandoned', config: { mode, settings, bots: BotDifficulty[] }, game: Game | null, pendingDarts: Dart[] }`.
- `intent` (Gast → Host): `{ from: playerId, type: 'dart', dart } | { from, type: 'submit' } | { from, type: 'undo' }`. Host wendet `dart`/`submit` nur an, wenn `from` der aktuelle Werfer ist. `undo`: gibt es Pending Darts und `from` ist der Werfer → letzten Pending Dart entfernen; sonst, wenn `from` den letzten Zug geworfen hat → wie der lokale Delete-Button (`undoLastDart`): Zug zurücknehmen, die ersten Darts bleiben als Pending stehen, nur der letzte wird neu eingegeben. Host und Gast haben dafür im Wartezustand den Button „Letzten Dart korrigieren“.
- `sync` (Gast → Host) nach jedem `SUBSCRIBED`.

**Lobby.** Host konfiguriert Modus, Double In/Out, Sets, Legs, Bots (0–3) und startet ab 2 Spielern (Menschen aus der Presence, Host zuerst, plus Bots) über `gameStore.createGame(..., { code, hostPlayerId })`. `Game.online` ist ein optionales, vom Core unangetastetes Feld, damit der Host nach einem Reload den Raum wiederfindet.

**Spiel.** Host: bestehende Spielseite. Ist ein entfernter Mensch am Zug, zeigt sie „Anna wirft…“ und einen Button „Für Anna eintragen“, der das Numpad freigibt (Host ist authoritativ, kein Konflikt möglich). Bots laufen wie bisher auf dem Host. Gast: `GameScreen` mit dem gespiegelten Spiel; ist er am Zug, Numpad mit lokalem Pending (sofortiges Feedback), jeder Dart geht als Absicht zum Host, der `state` überschreibt das lokale Pending mit der Wahrheit. Sonst „Anna wirft…“ mit deren Pending Darts auf der Karte. Verbindung weg → gesperrtes Numpad mit Hinweis.

**Ende.** `phase: completed` → Gast zeigt `CompletedScreen` und schreibt `buildMatch(game)` einmal in `matches` (idempotent über `game.id`). Host archiviert wie bisher. Host-Abbruch → `phase: abandoned`, Gäste zur Startseite mit Hinweis. Gast weg → Spiel läuft weiter.

**Reload.** Gast: `/online/{CODE}` ohne Rolle leitet zur Spielerwahl mit Code, danach `sync`. Host: `/game/{id}` findet `game.online`, tritt dem Channel als Host wieder bei und sendet `state`. Lobby-Reload des Hosts verwirft den Raum (akzeptiert).

**Outcomes.** Toasts/Sounds auf dem Host aus den Rückgaben des Stores (eigene Züge, Bots, entfernte Absichten). Auf dem Gast aus dem Delta zweier aufeinanderfolgender `state`-Nachrichten (neuer Zug angehängt → letzter Turn ist das Outcome); beim ersten `state` nach Verbinden keine Toasts.

## 6. Code

- `core/game/types.ts`: `OnlineInfo { code: string; hostPlayerId: string }`, `Game.online?: OnlineInfo`, `CreateGameInput.online?`. `core/game/display.ts`: `lastTurnsInLeg(game): Map<string, Turn>` (aus dem Store gezogen).
- `utils/roomCode.ts`, `utils/match.ts` (`buildMatch` aus dem Store), `types/bot.ts`: `createBotPlayer(difficulty): Player` (aus `pages/game/new.vue` gezogen).
- `composables/useSupabase.ts`: `isConfigured`, `getClient()` (Singleton, `@supabase/supabase-js`, ohne Auth-Persistenz). `nuxt.config.ts`: `runtimeConfig.public.supabaseUrl/supabaseKey`.
- `composables/useRoomChannel.ts`: `createRoomChannel(client, code): RoomChannel` mit `status`, `presence`, `join(meta)`, `leave()`, `send(event, payload)`, `on(event, handler)`, `onConnected(handler)`.
- `stores/online.ts`: Rolle, Code, Phase, Config, Presence, Spiegel, Gast-Pending, Status, `lastRemoteOutcome`; Host-Aktionen `createRoom`, `rehost`, `updateConfig`, `setBots`, `start`, `abandon`; Gast-Aktionen `join`, `sendDart`, `sendSubmit`, `sendUndo`, `leave`.
- `components/game/GameScreen.vue` (extrahiert), `components/online/PlayerPicker.vue`, `pages/online/index.vue`, `pages/online/join/[code].vue`, `pages/online/[code].vue`, Button auf der Startseite, Erweiterungen in `pages/game/[id].vue`.
- `scripts/smoke-online.mjs` (`npm run smoke:online`, nur mit ENV), `.env.example`, README-Abschnitt, CLAUDE.md.

## 7. Entscheidungen des Autors

1. Kein Nuxt-Plugin, der Supabase-Client ist ein Modul-Singleton im Composable.
2. Kein manuelles Resubscribe: supabase-js verbindet Socket und Channel selbst neu; der Wrapper spiegelt nur den Status und ruft bei jedem `SUBSCRIBED` die `onConnected`-Handler (Presence erneut tracken, `sync` senden).
3. Gast-Pending ist optimistisch und wird vom nächsten `state` überschrieben. Ohne das würde die Zug-Vollständigkeit im `ScoreEntry` bei schnellen Taps falsch berechnet.
4. Deep-Watch auf `currentGame` und `pendingDarts` für den Broadcast; die Objekte sind klein genug.
5. Spielerreihenfolge: Host zuerst, dann Gäste in Presence-Reihenfolge, dann Bots. Leg 1 beginnt der Host.
