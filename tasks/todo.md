# Kamera-Scoring (Phase 0 + 1)

Spec: `docs/superpowers/specs/2027-01-01-camera-scoring-design.md` · Branch `feat/camera-scoring`

Entscheidungen von Simon (2027-01-01): Phase 0 + 1 in einem Branch, Kamera-Button für alle sichtbar
(Aufnahme-Seite nur per URL `/vision-lab`), nur lokale Spiele (kein Online-Host).

- [x] `core/vision`: types, board, homography, image, detect, tracker, turn (Regeln §7.4)
- [x] Unit-Tests auf synthetischen Bildern (`tests/unit/vision/`)
- [x] Store: `replacePendingDart`, `fillWithMisses`; Settings: `speakDarts`, `cameraCalibration`
- [x] `useCamera`, `useDartVision` + `workers/vision.worker.ts`, `useSpeech`, `useCameraScoring`
- [x] `CalibrationView` (4 Punkte, Lupe, Gitter, Ampel), `CameraPanel` (Chips, Numpad-Fallback, Dialoge)
- [x] `GameScreen` Modus `camera`, Umschalter in `pages/game/[id].vue`
- [x] Aufnahme-Seite `/vision-lab` + `npm run vision:eval`
- [x] Smoke-Test: Numpad-Fallback im Kamera-Modus (Chrome-Fake-Kamera)
- [x] Doku (Spec ablegen, CLAUDE.md, Changelog), Gates: lint, typecheck, test, build, smoke

## Review (2027-01-01)

**Gebaut:** Phase 0 + 1 der Spec auf `feat/camera-scoring`, nichts committet. `core/vision` (rein), Worker, Kalibrier-Ansicht mit Ampel, `CameraPanel`, Regeln §7.4, Ansage, Korrektur, Aufnahme-Seite `/vision-lab`, `npm run vision:eval`, `npm run smoke:camera`. Version 0.9.0.

**Geprüft:** lint, typecheck, 330 Unit-Tests, build, `npm run smoke` (10/10, Schritt 10 = Kamera-Modus), `npm run smoke:camera` (zuletzt 3 von 3; davor ein Lauf von fünf an einer zu knappen Wartezeit im Skript gescheitert, die jetzt 15 s statt 5 s beträgt).

**Unabhängiges Code-Review:** 10 Befunde, alle behoben (u. a. Dart während offenem Dialog, Rebase mit veralteter Belegung, Takeout bei eng steckenden Darts, „Abbrechen“ nach „Kalibrieren“, Kamera bleibt nach Verlassen an, Kamera aus bei vollständigem Zug). Für die Tracker-Befunde gibt es neue Tests, für zwei UI-Befunde neue Smoke-Schritte. Ohne eigenen Test: Dialog-Sperre, Kamera-Neustart-Fehler, stop() während der Berechtigungsabfrage, ID-/Speicherfehler der Aufnahme-Seite.

**Nicht geprüft (hier nicht prüfbar):**
- Genauigkeit am echten Board. Alle Vision-Tests laufen auf gerenderten Bildern; die Schwellenwerte sind Schätzwerte. Go/No-Go erst nach der Messung mit `/vision-lab` (mind. 300 Darts, zwei Lichtsituationen, zwei Positionen).
- iPhone/iPad: Kamera in der installierten PWA, Wake Lock, Rückkehr aus dem Hintergrund, Sprachausgabe, Rechenzeit. Im Headless-Chrome brauchte der Warmlauf des Workers 17–26 s und eine Auswertung danach 85–900 ms.
