# Design: Spiel-Kern refactoren, Bugs fixen, Online-Vorbereitung

Datum: 2026-11-30
Status: Entwurf zur Freigabe
Scope: Phase A (dieses Dokument). Phase B (Supabase Online-Multiplayer) wird nach Abschluss von Phase A separat geplant, die hier getroffenen Entscheidungen sind dafür verbindlich.

## 1. Intent

DartCounter soll in einer geschlossenen Testgruppe schnell einen Online-Modus bekommen. Vorher müssen die bestätigten Logik-Bugs weg und die Spielregeln müssen an genau einer Stelle liegen, damit Client (und später Server/Edge Function) dieselbe Engine ausführen. Alles andere bleibt so, wie es ist.

## 2. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- Alle im Audit bestätigten und als plausibel markierten Logik-Bugs sind behoben (Liste in Abschnitt 6).
- Die gesamte Regel- und Fortschrittslogik liegt in einem puren Modul `core/game/` ohne Vue- oder Nuxt-Abhängigkeit, mit expliziten Imports.
- Undo ist korrekt über Leg- und Set-Grenzen hinweg.
- Der Store liefert ein Ergebnis-Objekt, die UI leitet nichts mehr selbst ab.
- Daten sind JSON-fähig (keine `Date`-Objekte in Game/Turn/Match).
- Der Kern ist durch Tests abgedeckt, die den echten Code importieren.
- Dependencies sind aktuell im Minor-Bereich, tote Pakete sind raus, Typecheck läuft grün, eine minimale CI existiert.

**Nicht-Ziele (Phase A)**
- Kein Supabase, keine Auth, kein Netzwerkcode.
- Keine Migration auf Nuxt 4, Pinia 4, Tailwind 4.
- Kein Redesign der UI. Komponenten werden nur dort angefasst, wo sie Spiellogik enthalten.
- Kein Anti-Cheat, keine Server-Autorität. Bei einer Scoring-App kann kein Server prüfen, ob jemand ehrlich tippt.

**Anti-Ziele**
- Neue Abstraktionsschichten, Event-Sourcing-Framework, generische Repository-Pattern. Es gibt genau eine Reducer-Datei, einen dünnen Store und eine Serialisierungsfunktion.
- Verhalten des lokalen Spiels sichtbar ändern, außer wo es ein Bug war.

## 3. Constraints

- KISS ist Vorgabe. Jeder Schritt muss einzeln auslieferbar sein.
- Hosting bleibt statisch (Vercel). Kein eigener Server.
- Node 22, Nuxt 3.21.x, Vitest 5 (Major-Upgrade nötig wegen Security-Findings, nur Dev-Dependency).
- Bestehende IndexedDB-Daten der Tester müssen weiter lesbar sein (Normalisierung beim Laden, kein Datenverlust).

## 4. Betrachtete Ansätze

| Ansatz | Trade-off | Entscheidung |
|---|---|---|
| A. Nur Bugs fixen, dann direkt Supabase | Schnellster Start. Regeln bleiben 5-fach dupliziert, Undo bleibt Delta-basiert, jeder Bug taucht online doppelt auf. | verworfen |
| B. Schlanker purer Kern mit Replay-Undo, Store als Adapter, dann Supabase Event-Log | 2 bis 3 Tage Vorarbeit. Behebt alle Bugs in einem Zug, Kern ist später serverseitig wiederverwendbar. | **gewählt** |
| C. Komplette Modernisierung (Nuxt 4, Pinia 4, volle Auth mit RLS) | Mehr Risiko als Nutzen für eine Testgruppe. | verworfen |

Identität für Phase B: Supabase Anonymous Auth (automatische Identität pro Gerät, kein Login-Screen, Name aus lokalem Spielerprofil). Später aufrüstbar auf Magic Link durch Verknüpfung des bestehenden anonymen Users. Vom Auftraggeber bestätigt.

## 5. Architektur Phase A

### 5.1 Pures Kern-Modul `core/game/`

Dateien:
- `core/game/types.ts`: `Game`, `GamePlayer`, `GameSettings`, `Turn`, `Dart`, `TurnOutcome`. Die bisherigen Dateien `types/game.ts` und `types/score.ts` re-exportieren von hier, damit bestehende Imports weiter funktionieren.
- `core/game/validation.ts`: Inhalt des heutigen `useScoreValidation` als pure Funktionen (`isBust`, `isValidCheckout`, `validateScoreEntry`, `isImpossibleCheckout`, `calculateDartValue`, `getDartSegment`). `composables/useScoreValidation.ts` wird ein Re-Export, Tests bleiben unverändert.
- `core/game/reducer.ts`: die einzige Stelle, die Spielzustand verändert.
- `core/game/display.ts`: `provisionalScore(...)` und `isTurnComplete(...)` (ersetzt `useDisplayScore` und die Auto-Submit-Regeln in `ScoreEntry`).
- `core/game/index.ts`: Barrel.

Regeln für das Modul: keine Vue-, Nuxt- oder Browser-API. Imports nur relativ oder aus `~/utils/constants`. Kein `Date.now()`, kein `Math.random()`, keine ID-Erzeugung im Modul. Alles, was Zeit, Zufall oder IDs braucht, bekommt sie als Parameter (`ctx: { now: number, id: () => string }`).

### 5.2 Reducer-API

```ts
createGame(input: { id, mode, settings, players: PlayerInit[], startedAt, startingPlayerIndex? }): Game
applyTurn(game: Game, darts: Dart[], ctx: { now: number, id: () => string }): { game: Game, outcome: TurnOutcome }
undoLastTurn(game: Game): Game
undoLastDart(game: Game): { game: Game, pendingDarts: Dart[] }
replay(initial: Game, turns: Turn[]): Game
```

- `applyTurn` validiert über `validation.ts`, erzeugt den `Turn`, wendet ihn mit der internen Funktion `applyTurnToState(game, turn)` an und berechnet `outcome`.
- `replay` ist `turns.reduce(applyTurnToState, initial)`. `initial` wird aus `game` abgeleitet (gleiche ID, Settings, Spieler mit Startwerten, `turns: []`).
- `undoLastTurn(game)` = `replay(initial(game), game.turns.slice(0, -1))`. Damit sind Leg, Set, Scores aller Spieler, `hasStarted`, Zähler und `currentPlayerIndex` automatisch korrekt.
- `undoLastDart(game)`: letzten Turn entfernen (wie `undoLastTurn`), die verbleibenden Darts dieses Turns (`darts.slice(0, -1)`) als `pendingDarts` zurückgeben. Sie sind damit kein gebuchter Turn mehr, sondern wieder "in Eingabe". Das beseitigt die Doppelbuchung des heutigen Codes.
- Abgeleitete Felder (`remainingScore`, `turnCount`, `dartCount`, `averageScore`, `checkoutAttempts`, `successfulCheckouts`, `legsWon`, `setsWon`, `currentLeg`, `currentSet`, `currentPlayerIndex`, `hasStarted`, `status`, `winnerId`, `completedAt`) bleiben als Felder auf `Game`, damit die UI nicht umgebaut werden muss. Sie werden aber ausschließlich durch `applyTurnToState` geschrieben.
- Der Reducer arbeitet immutable (`structuredClone` oder Spread des Eingabe-Objekts, dann Mutation der Kopie). Das ist einfacher zu testen und erlaubt dem Store `currentGame.value = result.game`.

`TurnOutcome`:
```ts
{
  turn: Turn
  isBust: boolean
  isCheckout: boolean
  legWon: boolean
  setWon: boolean
  matchWon: boolean
  legNumber: number          // Leg, das gerade abgeschlossen wurde (falls legWon)
  setNumber: number
  setScore?: { winner: number, best: number }  // nur bei setWon/matchWon
}
```

### 5.3 Regel-Entscheidungen (verbindlich)

- **Average** (`GamePlayer.averageScore`) ist der 3-Dart-Average über das gesamte Match: `gescorte Punkte / geworfene Darts * 3`. Bust-Darts zählen mit 0 Punkten und werden als Darts gezählt. `dartCount` wird auch bei Bust erhöht. Begründung: PDC-Standard, konsistent über Legs.
- **Checkout-Versuch**: Ein Turn zählt als Versuch, wenn `scoreBeforeTurn <= 170` und kein unmögliches Finish (169, 168, 166, 165, 163, 162, 159). Bust-Turns zählen als Versuch. Per-Dart-Genauigkeit ist Nicht-Ziel.
- **Leg-Starter rotiert**: Leg Nummer N (global über alle Sets gezählt) beginnt bei Spieler `(startingPlayerIndex + N - 1) % players.length`. `startingPlayerIndex` ist ein neues Feld auf `Game`, Default 0.
- **Best-of**: `sets` und `legs` sind Pflichtfelder, werden in `createGame` normalisiert (Default 1). Gewinn bei `ceil(n / 2)`. Das `|| 1` verschwindet aus UI und Store.
- **Double-In**: Im Double-In-Zweig werden nach dem ersten Double auch Bust und Checkout geprüft (heute hartkodiert false).
- **Match-Abschluss**: `Match.finalScore` pro Spieler ist der Reststand im letzten Leg (wie heute). Zusätzlich bekommt `Match` `legsWon: Record<playerId, number>` (gesamt über alle Sets), damit Leg-Statistiken berechenbar sind.
- **Zeit**: `Game.startedAt`, `Game.completedAt`, `Turn.timestamp`, `Match.startedAt`, `Match.completedAt` sind `number` (epoch ms). Beim Laden aus IndexedDB normalisiert `toEpochMs(Date | string | number)`. `Player.createdAt/updatedAt` bleiben `Date` (lokal, nicht Teil des Spiels).
- **Bot-Erkennung**: Im Spiel ausschließlich über `GamePlayer.isBot` und `botDifficulty`. Das ID-Präfix `bot-` bleibt als Erzeugungsschema, wird aber nur noch in `types/bot.ts` ausgewertet. Die Duplikate in `useBotPlayer` und `pages/game/new.vue` werden durch `isBotPlayerId` ersetzt.

### 5.4 Store `stores/game.ts` als dünner Adapter

State: `currentGame`, `pendingDarts: Dart[]` (die Darts der laufenden Eingabe, wandern aus Page und ScoreEntry hierher), `loading`, `error`, `isSubmitting`.

Aktionen:
- `createGame(mode, players, settings)`: ruft `core.createGame` mit `ctx`, persistiert.
- `loadGame(id)`: liest, normalisiert (`toEpochMs`), setzt `pendingDarts = []`.
- `addDart(dart)`, `removeLastPendingDart()`.
- `submitTurn(): Promise<TurnOutcome | null>`: nutzt `pendingDarts`, ruft `core.applyTurn`. Bei `matchWon` wird archiviert. Setzt `pendingDarts = []`. Während `isSubmitting` werden weitere Aufrufe ignoriert.
- `undoLastTurn()`, `undoLastDart()`: wenn `pendingDarts` nicht leer ist, entfernt `undoLastDart` nur den letzten pending Dart. Sonst ruft es den Reducer und übernimmt `pendingDarts` aus dem Ergebnis.
- `abandonGame()`.

Persistenz: eine Funktion `serializeGame(game)` (einmal `toRaw`, dann `structuredClone`) ersetzt die vier Spread-Kopien. Archivierung `archiveMatch(match, gameId)` schreibt Match (`put`) und löscht das aktive Spiel in **einer** IndexedDB-Transaktion über beide Stores. Dafür bekommt `useIndexedDB` eine kleine Funktion `transaction(stores, mode, fn)`, sowie `onversionchange` (schließt die Verbindung) und einen Promise-Cache in `openDB`. Keine DB-Versionserhöhung in Phase A.

### 5.5 UI-Anpassungen

- `ScoreEntry.vue` wird controlled: Prop `darts` (= `pendingDarts`), Events `dart`, `submit`, `delete`. Kein interner Dart-State, kein `defineExpose`. Auto-Submit entscheidet `core.isTurnComplete(darts, remaining, settings, hasStarted)`; ein einziger Timer, der bei `delete` und `onUnmounted` gelöscht wird. Warnhinweise (Bust, Double-In, unmögliches Finish) nutzen `validation.ts`.
- `pages/game/[id].vue`: `dartHistory`, `currentDarts`, `lastDartsPerPlayer` und `scoreEntryRef` entfallen. "Letzte Darts pro Spieler" ist ein `computed` aus `game.turns` (letzter Turn je Spieler im aktuellen Leg). Sound und Toast reagieren auf `TurnOutcome`. `getSetsWonByOthers` wird mit `Math.max(0, ...)` abgesichert. Kein doppelter `onMounted`.
- `PlayerCard.vue` und `CheckoutSuggestions` beziehen den provisorischen Score aus `core/display.ts`.
- Bot: `useBotPlayer.executeBotTurn` bekommt einen Abbruch-Mechanismus (Generationszähler, der bei `cancel()` erhöht wird, pro Dart geprüft), `onTurnComplete` wird `await`et, `rng` ist injizierbar (Default `Math.random`). Die Page ruft `cancel()` in `onBeforeUnmount` und vor `abandonGame`. Bot-Darts laufen über `store.addDart` und `store.submitTurn`, denselben Pfad wie menschliche Eingaben.
- `pages/game/new.vue`: `alert` und `console.log` raus, Fehler über `useToast`. `startsWith('bot-')` durch `isBotPlayerId` ersetzt.

### 5.6 Statistik

`composables/useStatistics.ts`: Die Rechenfunktionen (`calculateThreeDartAverage`, `calculateFirstNineAverage`, `countHighScores`, `analyzeCheckouts`) werden als pure, exportierte Funktionen aus dem Composable herausgezogen (gleiche Datei oder `core/game/stats.ts`), damit die Tests den echten Code importieren. Fixes: Bust-Darts zählen im Average, `averageCheckout` nutzt `analyzeCheckouts`, First-Nine sortiert nach `(setNumber, legNumber, turnNumber)`, Leg-Statistik liest `Match.legsWon`.

### 5.7 Dependencies, Tooling, CI

- `npm update` (Nuxt 3.21.x, Vue 3.5.46, Devtools-Fix). Vitest 2 → 5 plus `@vitest/coverage-v8` (Coverage ist heute konfiguriert, aber das Paket fehlt).
- Entfernen: `@headlessui/vue`, `@vue/test-utils`, `uuid`, `@types/uuid`. IDs über `crypto.randomUUID()`. `vue: "latest"` wird auf `^3.5.0` gesetzt, `nuxt` auf `^3.21.0`.
- Ergänzen: `@types/node`, `@nuxt/eslint` (Flat Config, Defaults, kein Prettier).
- Scripts: `test` → `vitest run`, `test:watch`, `typecheck` → `nuxt typecheck`, `lint`. Die bestehenden Typecheck-Fehler (`useMatchHistory` Generics, `ScoreEntry` null-Typ, `@types/node`) werden behoben. `typescript.typeCheck` bleibt im Dev-Server aus, CI führt `typecheck` aus.
- CI: `.github/workflows/ci.yml` mit install, lint, typecheck, test, build auf Node 22.
- `services/` (Supabase/Sync-Stubs) wird gelöscht. Phase B legt die echte Implementierung an.
- Bleibt wie es ist, nur dokumentiert: `user-scalable=no` (bewusst für die Spiel-Eingabe), `@vercel/analytics`, PWA-Konfiguration.

## 6. Bug-Liste, die Phase A schließt

| # | Bug | Behoben durch |
|---|---|---|
| 1 | Undo nach Leg-/Set-Gewinn lässt Gegner-Scores, `legsWon`, `setsWon`, `currentLeg/Set` stehen | Replay-Undo (5.2) |
| 2 | Match mit `add` gespeichert, Undo nach Spielende → `ConstraintError` | `put` + eine Transaktion (5.4) |
| 3 | Average ab Leg 2 falsch | 3-Dart-Average als Projektion (5.3) |
| 4 | `undoLastDart`: toter Code, falsche Zähler, Doppelbuchung der Rest-Darts | `undoLastDart` liefert `pendingDarts` (5.2) |
| 5 | "SET WON" wird nie angezeigt, Page leitet Leg/Set selbst ab | `TurnOutcome` (5.2, 5.5) |
| 6 | Bot-Turn läuft nach Seitenwechsel weiter, `onTurnComplete` nicht awaited | Abbruch + await (5.5) |
| 7 | Kein Submit-Lock, Timer-Race im Auto-Submit | `isSubmitting`, ein Timer, controlled ScoreEntry (5.4, 5.5) |
| 8 | Leg-Starter rotiert nicht | `startingPlayerIndex` (5.3) |
| 9 | Double-In ohne Bust-/Checkout-Prüfung | validation.ts (5.3) |
| 10 | Checkout-Quote zählt Busts nicht und unmögliche Finishes als Versuch | Regel 5.3 |
| 11 | Bust-Darts fehlen im 3-Dart-Average, `averageCheckout` falsch, Leg-Statistik 0 %, First-Nine mischt Legs | 5.6 |
| 12 | `getSetsWonByOthers` liefert `-Infinity` im Training | 5.5 |
| 13 | `hasStarted` wird bei Undo nie zurückgesetzt | Replay-Undo |
| 14 | Tests prüfen Kopien statt Produktionscode | 5.6, neue Reducer-Tests |
| 15 | Typecheck rot, Coverage-Provider fehlt, `alert()` im Spielstart | 5.7, 5.5 |

## 7. Tests (Gate für "fertig")

- `tests/unit/core/reducer.spec.ts`: table-driven für `applyTurn` (normal, Bust, Checkout, Double-In, Double-Out, Leg-Wechsel, Set-Wechsel, Match-Ende, Starter-Rotation); `undoLastTurn` über Leg- und Set-Grenze; `undoLastDart` inkl. `pendingDarts`; Eigenschaft `undo(apply(s, darts)) == s` für eine Reihe von Spielverläufen; JSON-Roundtrip (`JSON.parse(JSON.stringify(game))` ergibt gleiches Replay).
- `tests/unit/core/display.spec.ts`: `provisionalScore`, `isTurnComplete`.
- `tests/unit/composables/useStatistics.spec.ts`: importiert die echten Funktionen, Kopien gelöscht.
- Bestehende Tests für Validation, Checkout-Calculator, Sanitize bleiben grün.
- Manueller Smoke-Test im Browser: Spiel mit 2 Spielern, Best of 3 Legs, Checkout, Undo über den Leg-Wechsel, Bot-Spiel verlassen während Bot wirft, Reload mitten im Spiel.

## 8. Phase B (Ausblick, verbindliche Eckpunkte)

Wird nach Phase A separat als Design und Plan ausgearbeitet. Festgelegt ist:
- Supabase mit Anonymous Auth, `@nuxtjs/supabase` mit `redirect: false`.
- Tabellen `rooms` (Einladungscode, Host, Konfiguration), `room_players` (User → Sitzplatz, Bot-Flag), `game_events` (`room_id`, `seq`, `type`, `payload`, `actor`, `UNIQUE(room_id, seq)`).
- Events: `turn_submitted`, `turn_undone`, `game_abandoned`. Clients falten Events zur Turn-Liste und rufen `core.replay`. Konflikt = Unique-Verstoß → Events neu laden, Replay, Hinweis.
- Pending Darts und Presence über Realtime Broadcast, nicht in der DB.
- Online-Undo nur ganzer letzter Turn, durch den Werfer oder den Host.
- Bots steuert der Host-Client, ihre Turns sind normale Events.
- Abgeschlossene Online-Matches werden bei jedem Teilnehmer lokal in die Match-History geschrieben, damit die bestehende Statistik funktioniert.
- Einladungscode 6 Zeichen aus einem Alphabet ohne 0/O/1/I, Retry bei Kollision.

## 9. Entscheidungen aus dem Builder-Check (Festlegungen des Autors)

- **Undo nach Match-Ende gibt es nicht.** Es gibt heute keinen UI-Einstieg dafür, und es kommt keiner dazu. `canUndo` gilt nur bei `status === 'active'`. `put` plus eine Transaktion bleibt als Schutz gegen Doppel-Submit. Bug #2 ist damit über das Verhindern des Zustands gelöst, nicht über Un-Archivierung.
- **Undo in einen Bot-Turn nimmt den ganzen Bot-Turn zurück.** `undoLastDart` prüft, ob der letzte Turn von einem Bot stammt. Wenn ja, verhält es sich wie `undoLastTurn` und liefert `pendingDarts: []`. Der bestehende Bot-Trigger in der Page lässt den Bot danach neu werfen. Kein Teil-Weiterwerfen.
- **Spielerwechsel wird aus dem Turn abgeleitet, nicht aus einer Formel.** `applyTurnToState` setzt `currentPlayerIndex` auf `(index(turn.playerId) + 1) % n`. Nur der Leg-Start nutzt die Rotation aus 5.3. Dadurch bleiben alte Aktivspiele replaybar. `applyTurn` (Command-Pfad) bucht immer für den aktuellen Spieler; in Phase B wird ein Event mit falscher `playerId` beim Falten verworfen.
- **`loadGame` führt immer `replay` aus.** Der gespeicherte abgeleitete Zustand wird verworfen, nur `turns`, Settings, Spieler-Stammdaten und `startingPlayerIndex` (Default 0, falls fehlend) werden gelesen. Alte Aktivspiele werden best-effort weitergespielt; Average und Zähler können sich durch die neuen Regeln sichtbar ändern. Garantiert lesbar sind `matches` und `players`.
- **Lint in Phase A nur über neue und angefasste Verzeichnisse:** `core/`, `composables/`, `stores/`, `utils/`, `tests/`. Pages und Components werden nicht nachträglich lint-clean gemacht. Ausweitung ist ein eigener Schritt nach Phase A.
- **Checkout-Versuch-Regel präzisiert:** Die Ausnahme-Liste unmöglicher Finishes gilt nur bei `doubleOut: true`. Ein Spieler, der bei Double-In noch nicht gestartet ist, zählt keinen Versuch.
- **Double-In mit Bust im selben Turn:** Der Turn ist komplett void, `hasStarted` bleibt `false`.
- **`Match.legsWon`** wird beim Archivieren aus den Checkout-Turns pro Spieler berechnet, kein zusätzliches Feld auf `Game`.
- **`pendingDarts` werden nicht persistiert.** Bei Reload beginnt der aktuelle Spieler seine Eingabe neu.

## 10. Offen für den Umsetzenden

- Ob der Reducer `structuredClone` oder manuelles Kopieren nutzt. Kriterium: Lesbarkeit, Tests müssen in Node laufen.
- Ob `core/game/stats.ts` eine eigene Datei wird oder die Funktionen in `useStatistics.ts` exportiert werden.
- Exakte Toast-Texte. Bestehende Texte übernehmen.
- Reihenfolge innerhalb der Schritte, solange jeder Schritt einzeln grün ist (Tests, Typecheck, Build).
