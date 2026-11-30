# Phase A: Core-Refactor, Bugfixes, Online-Vorbereitung

Spec: `docs/superpowers/specs/2026-11-30-core-refactor-and-online-prep-design.md`
Plan: `docs/superpowers/plans/2026-11-30-core-refactor-and-online-prep.md`

- [x] Task 1: Dependencies, Scripts, Typecheck, Lint, CI
- [x] Task 2: `core/game/types.ts`, `core/game/validation.ts`, `utils/time.ts`
- [x] Task 3: `core/game/reducer.ts` mit Replay-Undo
- [x] Task 4: `core/game/display.ts`
- [x] Task 5: IndexedDB-Härtung (atomares Archiv, Promise-Cache, versionchange)
- [x] Task 6: Store als dünner Adapter
- [x] Task 7: Controlled `ScoreEntry`
- [x] Task 8: Game-Page, Bot-Abbruch, new.vue
- [x] Task 9: Statistik-Fixes mit echten Tests
- [x] Task 10: Cleanup, Doku, Smoke-Test im Browser (8/8 grün, `npm run smoke`)

## Review

Stand 2026-11-30, Branch `feat/core-refactor`.

**Automatisch verifiziert:** `npm run lint`, `npm run typecheck`, `npm test` (206 Tests, 12 Dateien), `npm run build` sind grün. `npm audit`: 61 → 10 (nur noch Moderate, alle in Nuxt-internen Dev-Dependencies).

**Was sich geändert hat:** siehe Spec/Plan. Alle 15 Bugs aus der Spec-Liste sind durch Tests im Kern oder im Store abgedeckt, außer den rein manuell prüfbaren (Bot-Abbruch im Browser, Reload).

**Smoke-Test im Browser (automatisiert mit `scripts/smoke.mjs`, headless Chrome, 2026-11-30: 8/8 bestanden, keine Konsolenfehler):**
1. 2 Spieler, 501, Best of 3 Legs: Checkout → "LEG WON"-Toast, Spieler 2 beginnt Leg 2.
2. Direkt danach Delete: beide Scores zurück, Leg-Zähler wieder 1.
3. Leg 2 vom anderen Spieler gewinnen → Leg 3 beginnt mit Spieler 1.
4. Best of 3 Sets, 1 Leg: erster Checkout zeigt "SET WON".
5. Bot-Spiel: Exit während der Bot wirft → kein Fehler, Startseite, nach Reload kein aktives Spiel.
6. Reload mitten im Spiel → Spiel läuft weiter, keine Pending-Darts.
7. Training (1 Spieler) Checkout → Toast ohne `-Infinity`.
8. Mensch + Bot, Best of 3 Legs: Bot gewinnt Leg 1 → Bot beginnt Leg 2 und wirft von selbst weiter (kein Hängen bei "ist am Zug...").

**Vom Smoke-Test gefunden und behoben:** `ScoreEntry` prüfte die Zug-Vollständigkeit nach dem Emit, der Store hatte den Dart da schon synchron ins Props-Array geschoben; jeder Zug wurde nach zwei Darts abgeschickt. Fix: Dart-Liste vor dem Emit berechnen.

**Nicht gemacht (bewusst):** Nuxt 4 / Pinia 4 / Tailwind 4, Supabase (Phase B), Lint über pages/components.
