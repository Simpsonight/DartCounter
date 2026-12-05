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
