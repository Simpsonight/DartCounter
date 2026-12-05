# Phase B: Online-Runde über Broadcast

Spec: `docs/superpowers/specs/2026-12-01-online-multiplayer-design.md`
Plan: `docs/superpowers/plans/2026-12-05-online-multiplayer-broadcast.md`

- [x] Task 1: `GameScreen` extrahieren, `lastTurnsInLeg`
- [x] Task 2: `Game.online`, Raumcodes, `buildMatch`, `createBotPlayer`, `onlinePlayerId`
- [x] Task 3: Supabase-Client, `useRoomChannel`
- [x] Task 4: Online-Store Host
- [x] Task 5: Online-Store Gast
- [x] Task 6: Seiten (`/online`, Lobby, Gast-Spiel, Host-Erweiterungen)
- [x] Task 7: `npm run smoke:online`
- [x] Task 8: Doku (README, CLAUDE.md), Review, PR

## Review

Stand 2026-12-05, Branch `feat/online-broadcast`.

- Gates: Lint, Typecheck, 246 Unit-Tests, Build, `npm run smoke` 9/9 (lokaler Pfad nach `GameScreen`-Extraktion unverändert, `/online` ohne Konfiguration zeigt den Hinweis).
- `npm run smoke:online` gegen Simons Supabase-Projekt: 8/8 grün, keine Konsolenfehler. Erster Lauf fand den Stale-Echo-Bug (siehe lessons), danach gefixt.
- Bewusst nicht gemacht: Host-Wechsel, Zuschauer-Einstieg per eigener Seite (ergibt sich über Join nach Start), Cleanup alter Räume (es gibt keine), serverseitige Validierung.
- Abweichung vom ersten Phase-B-Entwurf (Event-Log + RLS + Anonymous Auth): auf Simons Wunsch durch Host-authoritativen Broadcast ersetzt, siehe Spec Abschnitt 3.

### Final Review (frischer Reviewer, 2026-12-05)

Verdict: "Ready with small fixes". Umgesetzt im Fix-Pass (alle mit Test oder Smoke verifiziert):
- Important 1: Stale-Echo verkürzt Gast-Pending (bereits durch smoke:online gefunden) → Präfix-Regel mit 1,5-s-Fenster.
- Important 2: Verbindungsfehler unsichtbar → Lobby zeigt "Keine Verbindung", Toast nach createRoom/join bei `status === 'error'`.
- Minor 3: Bot-Start wartete auf den Raum-Rejoin → `scheduleBotTurn()` vor `ensureHosting()`.
- Minor 4: Intents vom Netz ungeprüft → `parseIntent`/`sanitizeDart` (Dart aus score/multiplier neu gebaut, Unbekanntes verworfen).
- Minor 5: Lobby-`state` trug das letzte lokale Spiel mit → in der Lobby `game: null`.
- Minor 6: `deriveOutcome` prüft jetzt, dass der angehängte Turn vom erwarteten Werfer stammt.
- Minor 7: Zurück-Pfeil/Navigation aus der Lobby → `onBeforeRouteLeave` schließt den Raum (Host) bzw. verlässt ihn (Gast).
- Minor 8: README-Satz zu Host-Reload (offene Gast-Darts gehen verloren) und öffentlichen Channels.

Deferred minor: Lobby ist nach Gast-Reload einen Frame sichtbar, bevor zur Join-Seite umgeleitet wird (kosmetisch).
