# Kamera-Scoring (Live, ein Handy am Stativ) – Design

Datum: 2027-01-01 · Status: **Freigegeben, Phase 0 + 1 umgesetzt (Messung am echten Board steht aus)** · Repo: `Simpsonight/DartCounter` (Stand `eaeb586`, v0.8.0)
Ablage im Repo: `docs/superpowers/specs/2027-01-01-camera-scoring-design.md`

## 1. Absicht

Beim Spielen am eigenen Board sollen die geworfenen Darts per Handykamera erkannt und in das laufende Spiel eingetragen werden, statt jeden Dart über das Numpad zu tippen. Zielgruppe: Simon und Freunde (Hobby), iPhone/iPad ab iOS 26.

Ehrliche Einordnung vorab: Mit **einer** Kamera und **ohne trainiertes Modell** ist das eine **Eingabehilfe mit Korrektur**, kein Autoscoring auf dem Niveau von Mehrkamera-Systemen. Ziel ist: Die meisten Darts stehen schon richtig da, falsche korrigiert man mit einem Tap, bevor man die Darts zieht.

## 2. Entscheidungen von Simon (2027-01-01)

| Frage | Entscheidung |
|---|---|
| Aufbau v1 | Live, ein Handy am Stativ |
| Erkennung | Ohne Training, klassische Bildverarbeitung (Empfehlung von Claude war: eigenes Modell trainieren) |
| Geräte | iPhone/iPad ab iOS 26 |
| Anspruch | Für mich und Freunde |
| Umfang des ersten Branches | Phase 0 + 1 zusammen, Test am fertigen Feature |
| Sichtbarkeit | Kamera-Button in jedem lokalen Spiel; Aufnahme-Seite nur per URL (`/vision-lab`) |
| Online-Host | Kein Kamera-Modus in Online-Runden |

## 3. Ziele, Nicht-Ziele, Anti-Ziele

**Ziele (v1)**
- Kamera-Modus im lokalen Spiel (inkl. Training, mehrere Spieler an einem Board, Bots).
- Einmalige Kalibrierung per 4 Taps, danach freie Platzierung innerhalb eines gemessenen Bereichs (die App sagt, ob die Position taugt).
- Jeder erkannte Dart landet als Pending Dart im Spiel; Ansage per Sprache, große Anzeige.
- Das **Ziehen der Darts** schließt den Zug ab (kein Tippen im Normalfall).
- Korrektur jedes Darts mit einem Tap (Nachbarfeld-Vorschlag) oder über das bestehende Numpad.
- Komplett on-device, offline, ohne Backend, ohne Modell-Download.
- Messbarkeit: Aufnahme-Werkzeug + Offline-Auswertung, damit Genauigkeit eine Zahl ist und keine Behauptung.

**Nicht-Ziele (v1)**
- Kamera frontal in der Wurflinie, aus der Hand, oder „jede Perspektive“ (siehe §5).
- Online-Gast mit Kamera, zweites Gerät als Anzeige, zweite Kamera.
- Automatische Board-Erkennung ohne Taps, Belichtungs-/Fokus-Sperre (gibt iOS im Browser nicht her).
- Soft-Darts, andere Spielmodi als die vorhandenen (301/501/701).

**Anti-Ziele**
- Ein falsch erkannter Score, der unbemerkt ins Spiel läuft. Lieber „unklar, bitte tippen“ als falsch.
- Kamera-Modus, der langsamer ist als das Numpad.
- Mehrere MB zusätzliche Bundle-Größe (kein OpenCV.js).

## 4. Vergleich: Apps und Systeme mit Kamera

| Lösung | Aufbau | Erkennung | Korrektur / Besonderheit |
|---|---|---|---|
| **Dartsmind** (iOS nativ) | 1 Gerät, Rückkamera, „any height and angle“, keine feste Montage; optional 2 Geräte als Dual-Kamera | Eigenes KI-Modell on-device, ab A12-Chip | Zweite Kamera ausdrücklich „für mehr Genauigkeit“ |
| **DartLens** (iOS nativ) | iPhone auf Stativ/Halter neben dem Board, einmal kalibrieren (Board wird automatisch gefunden) | On-device, keine Cloud | Erkennt das Ziehen der Darts; korrigieren/ergänzen/undo; iPad als Scoreboard |
| **Autodarts Lens** (App) | 1 Phone/Tablet, muss das ganze Board sehen; Spiel läuft parallel im Browser auf großem Screen | k. A. | Keine Genauigkeitsangabe; Fehlerkennungen werden geprüft und korrigiert |
| **SmartDart** (Android) | Handy vor dem Board, Stativ oder Regal | Beta | Sagt selbst: erkennt nicht jeden Dart, jeder Vorschlag wird geprüft |
| **DartsAI** (iOS) | Handy positionieren, Ausrichtungshilfe | KI | Manueller Modus wurde nachgerüstet |
| **Autodarts** (Hardware) | 3 Kameras am Board, PC/Pi; Autodarts X: 4 Kameras + Licht | Triangulation | Herstellerangabe 99,5 % bzw. bis 99,8 % |
| **Gran Eye** (Hardware) | 2 Seitenkameras + Hub | KI | — |
| **Target Omni / Scolia** (Hardware) | Mehrkamera-Ring | — | Herstellerangaben 99 %+ |
| **DeepDarts** (Paper 2021) | 1 Foto | YOLOv4-tiny, Keypoints (4 Kalibrierpunkte + Dartspitzen) | Zug komplett richtig: 94,7 % frontal, 84,0 % bei wechselnden Winkeln; Hauptfehler: verdeckte Darts |

**Was daraus folgt**
1. Alle Handy-Lösungen: feste Position, ganzes Board im Bild, Korrektur-UI. Das übernehmen wir.
2. Alle Handy-Lösungen nutzen ein trainiertes Modell. Klassische CV am Handy macht keiner der Verglichenen; wir sind damit abseits des erprobten Wegs (billiger Einstieg, niedrigere Decke).
3. Keine Handy-App nennt eine Genauigkeit; 99 %+ gibt es nur mit 2–4 Kameras.
4. „Ziehen beendet den Zug“ (DartLens) und „zweiter Screen“ (DartLens, Autodarts Lens) sind erprobte Muster. Ersteres ist v1, letzteres passt später auf den vorhandenen Raum-Channel.

## 5. Annahmen-Check

Status: **belegt** (Quelle), **simuliert** (eigene Monte-Carlo-Rechnung, Modellannahmen unten), **offen** (nur am echten Board klärbar → Phase 0).

| # | Annahme | Status | Ergebnis |
|---|---|---|---|
| A1 | Kamera läuft in der installierten iOS-PWA | belegt | `getUserMedia` seit iOS 13; Wake Lock in installierten PWAs seit 18.4; HTTPS nötig (Vercel ok). Erweiterte Kamera-Controls (Belichtung/Fokus/Zoom sperren) gibt es nicht. |
| A2 | WebGPU/ML-Runtime nötig | widerlegt (für diesen Ansatz) | Klassische CV braucht weder WebGPU noch WASM-Runtime. Rechenlast ist gering (§7.6). |
| A3 | „Aus jeder Perspektive“ ist machbar | **widerlegt** | Frontal verdeckt der Dart seine eigene Spitze; bei 5° ist in 35–55 % der Züge (von oben bis ~78 %) mindestens eine Spitze nicht sichtbar. Seitlich oder von unten fällt das ab ~20° auf 13–17 %, bei 45° auf 6–11 %, bei 60° auf 4–7 % (simuliert); von oben erst ab ~45°. Ein Rest bleibt bei einer Kamera immer. |
| A4 | Sehr schräg ist am besten | widerlegt | Ab 60° halbiert sich die Auflösung quer (0,7 statt 1,4 px/mm bei 1 m, 1080p). Optimum: **30–50° seitlich oder seitlich-unten**. Von oben ist schlechter, weil Darts meist mit dem Flight nach oben stecken. |
| A5 | 2–3 mm Ortungsfehler sind unkritisch | **widerlegt** | Rund 12 % der Darts pro mm liegen in Drahtnähe. Fehlerquote pro Dart bei σ = 0,5 / 1 / 1,5 / 2 / 3 mm: **2,5 / 5 / 7,5 / 10 / 15 %** (simuliert; reale Drähte lenken ab, Werte daher leicht pessimistisch). Für ≥ 95 % braucht es ≤ 1 mm. |
| A6 | 1080p reicht | simuliert | Bei 0,7–1,0 m Abstand 1,4–2 px/mm frontal, bei 45° quer 1,0–1,4 px/mm. 1 px ≈ 0,5–1 mm. Reicht knapp; näher ran ist besser als weiter weg. Ob iOS im Browser 4K liefert: offen. |
| A7 | Dart-Richtung im Bild lässt sich ohne Kamerakalibrierung vorhersagen | simuliert | Brennweite und Lage folgen aus der 4-Punkt-Homographie (quadratische Pixel, Hauptpunkt = Bildmitte, beide Bedingungen per Least Squares). Richtungsfehler p95 < 10° ab 25° Kamerawinkel, unter 15° unbrauchbar. Passt zum geforderten Winkelbereich. |
| A8 | Differenzbild findet den Dart zuverlässig | offen | Risiken: Schatten (beginnen an der Spitze), Auto-Belichtung, Board-Vibration, Person im Bild. Gegenmaßnahmen in §7.3; Beweis nur mit echten Aufnahmen. |
| A9 | Spitze lässt sich klassisch auf ~1–2 mm orten | offen | Das ist die entscheidende Zahl. Phase 0 misst sie. |
| A10 | iOS liefert stabile Frames über ein ganzes Match | offen | Prüfen: gelieferte Auflösung, Belichtungspumpen, Kamera-Stopp bei Hintergrund/Sperre, erneute Berechtigungsabfrage in der Standalone-PWA, Wärme/Akku. |
| A11 | Integration ins Spiel ist klein | belegt (Code) | Kamera ist nur eine weitere Quelle für `Dart`-Events: `gameStore.addDart`, `submitTurn`, `undoLastDart` existieren. `core/game` bleibt unberührt. |

**Erwartung aus A3 + A5:** Bei 1,5–2 mm Ortungsfehler und 3–5 % verdeckten Spitzen liegen **85–90 % der Darts richtig**, d. h. in rund 60–70 % der Züge ist nichts zu korrigieren. Das ist eine Schätzung, keine Messung.

*Modellannahmen der Simulation:* Lochkamera f ≈ 1400 px bei 1920×1080, Abstand 1,2 m; Würfe auf T20 mit σ = 15/30 mm bzw. gleichverteilt; Dart 160 mm, Barrel r = 3,4 mm, Flight als Zylinder r = 13 mm; Neigung 8° ± 8° (Flight oben), Gier ± 6°; Gauß-Fehler.

## 6. Ansätze

- **A – Eigenes Keypoint-Modell (DeepDarts-Stil), on-device.** Was alle Handy-Apps machen; höchste Decke, robust gegen Licht. Braucht Datensammlung, Labeling, Python/GPU-Training, Modell-Auslieferung über den Service Worker. Lizenzen prüfen: DeepDarts-Repo ohne Lizenzdatei, Ultralytics-YOLO meines Wissens AGPL-3.0 (vor Nutzung prüfen), das Repo hier ist MIT. *Empfehlung von Claude, nicht gewählt.*
- **B – Klassische CV: feste Kamera, Differenzbild, Homographie. Gewählt (Simon).** Kein Training, keine Runtime, reine TS-Funktionen, gut testbar. Niedrigere Decke, empfindlich gegen Schatten und Belichtungswechsel, frontal unmöglich. Passt zu „Live am Stativ“, weil genau dort Differenzbilder funktionieren.
- **C – Cloud-Vision-API.** Verworfen: Backend, Kosten pro Aufnahme, Latenz, kein Offline, Genauigkeit unbelegt.

**Ausweg, falls B nicht reicht:** Das Aufnahme-Werkzeug aus Phase 0 erzeugt gelabelte Bildpaare. Damit lässt sich später nur der Schritt „Spitze orten“ durch ein kleines Modell ersetzen (`locateTip` ist die Nahtstelle), der Rest bleibt.

## 7. Design

### 7.1 Ablauf aus Spielersicht

```
Spiel starten ──► „Kamera“ antippen ──► Kamera-Erlaubnis
   │
   ▼
Kalibrieren: Livebild, 4 Punkte auf den äußeren Doppeldraht ziehen
(20|1, 6|10, 3|19, 11|14), Lupe beim Ziehen, Board-Gitter als Overlay
   │          Ampel: Winkel 38° ✓ · Auflösung 1,3 px/mm ✓ · Board ganz im Bild ✓
   ▼
Spielen:   Dart 1 ─► „Triple Zwanzig“ (Ansage)   ┌────────────────────────┐
           Dart 2 ─► „Fünf“                      │  ANNA        321       │
           Dart 3 ─► „Zwanzig“ (unsicher)        │  T20   5   20?→T20     │
   │                                             │  [Numpad] [Kalibrieren]│
   ▼                                             └────────────────────────┘
Zum Board gehen, ggf. Chip antippen (Nachbarfeld oder Numpad), Darts ziehen
   │
   ▼
Ziehen erkannt ─► Zug wird abgeschickt ─► nächster Spieler
```

### 7.2 Aufstellung (wird gemessen, nicht vorgeschrieben)

Empfehlung: Stativ seitlich oder seitlich-unten, 30–50° zur Board-Achse, 0,7–1,0 m Abstand, Board füllt mindestens 70 % der kurzen Bildseite. Das Stativ steht damit außerhalb der Wurflinie; Abpraller können es trotzdem treffen.

Nach der Kalibrierung berechnet die App aus der Homographie Kamerawinkel und px/mm und zeigt eine Ampel:
- grün: 25–55° und ≥ 1,0 px/mm auf der schlechteren Achse
- gelb: 20–25° oder 55–60° oder 0,8–1,0 px/mm (spielbar, mehr Korrekturen)
- rot: sonst, oder Board nicht vollständig im Bild → Kamera-Modus startet nicht

Das ist die Antwort auf „jede Perspektive“: frei im grünen Bereich, und die App sagt, wenn man ihn verlässt.

### 7.3 Erkennungs-Pipeline

1. **Kalibrierung.** 4 Bildpunkte ↔ Board-Koordinaten (Radius 170 mm bei 9°, 99°, 189°, 279° im Uhrzeigersinn ab 12 Uhr) → Homographie `H` (DLT). Aus `H`: Brennweite, Kameralage, Winkel, px/mm.
2. **Bewegungswächter** (~8 fps, Board-Ausschnitt auf ~320 px verkleinert, Graustufen): mittlere Änderung zum Vorframe. Zustände: `idle → motion → settling → evaluate`. „Ruhig“ = 4 Frames unter Schwelle (~0,5 s; fängt Board-Vibration ab).
3. **Differenzbild** in voller Auflösung zwischen aktuellem ruhigen Frame und Referenz (= letzter ruhiger Frame). Vorher Helligkeitsabgleich (Median-Verhältnis im Board-Bereich, gegen Auto-Belichtung), leichter Blur, Schwelle relativ zum gemessenen Rauschen, Öffnen/Schließen, Zusammenhangskomponenten.
4. **Schatten dämpfen.** Pixel, die nur dunkler sind, aber das Farbverhältnis behalten, zählen nicht für die Achsbestimmung.
5. **Klassifizieren.**
   - Änderung über großen Teil des Board-Bereichs → Hand/Person → nach Beruhigung gegen die **Leer-Referenz** prüfen: Board leer ⇒ `takeout`.
   - Längliche Komponente (Elongation ≥ 3, Länge im erwarteten Bereich, Hauptachse innerhalb ± 40° der vorhergesagten Dart-Richtung an dieser Stelle) ⇒ Dart-Kandidat. Teilstücke auf einer Linie (Barrel + Flight) werden zusammengefasst.
   - Sonst ⇒ `unclear`.
6. **Spitze orten (`locateTip`).** Linie durch die Komponente (PCA), entlang der Achse **entgegen** der vorhergesagten Dart-Richtung bis zum letzten Vordergrundpixel im 2–3 px breiten Korridor, Subpixel über den Helligkeitsverlauf.
7. **Score.** Spitze über `H⁻¹` in Board-mm → Feld. Zusätzlich Abstand zum nächsten Draht und das Feld jenseits davon.
8. **Konfidenz.** Abzüge für: Drahtnähe (< 3 mm), Spitzenende stößt an die Maske eines älteren Darts (Verdeckung), viel Schatten, schwache Form, Komponente am Bildrand.
9. **Referenzen.** Nach jedem Ereignis wird der ruhige Frame neue Referenz. Leer-Referenz bei Kalibrierung und nach jedem `takeout`.
10. **Verrutschen.** Bei jedem ruhigen Frame die 4 Kalibrier-Patches wiederfinden (± 8 px). Kleine Verschiebung → `H` nachführen; groß oder kein Treffer → `moved` → neu kalibrieren.

### 7.4 Regeln im Spiel

| Ereignis | Verhalten |
|---|---|
| `dart` | `addDart` (bestehende Sperren greifen: max. 3, nichts nach Bust/Checkout). Ansage des Feldes. Unsichere Darts sind markiert und zeigen das Nachbarfeld als 1-Tap-Alternative. |
| `takeout`, Zug vollständig (3 Darts, Bust oder Checkout) und kein unsicherer Dart bei Bust/Checkout | `submitTurn`, Outcome-Ansage wie bisher. |
| `takeout`, Checkout/Bust hängt an einem unsicheren Dart | Kein Auto-Submit, ausdrückliche Bestätigung (ein Match-Ende lässt sich nicht zurücknehmen). |
| `takeout`, weniger als 3 Darts und Zug nicht vollständig | Kein Auto-Submit. Dialog: „Nur n Darts erkannt“ → „Rest als Miss abschicken“ oder „Korrigieren“. |
| `takeout`, 0 Darts | Nur Referenz erneuern. |
| `unclear` | Hinweis + Ton: „Dart nicht erkannt, bitte eintragen“. Numpad trägt den nächsten Dart ein. |
| Zwei Darts in einem Differenzbild | Beide eintragen; ist die Reihenfolge regelrelevant (Checkout, Bust, Double-In), als `unclear` behandeln. |
| Dart fällt vor dem Ziehen heraus | `unclear` (der Spieler entscheidet). |
| Bot am Zug | Erkennung pausiert, danach Referenz erneuern. |
| Nach dem Abschicken falsch | Bestehender Weg „Letzten Dart korrigieren“ (`undoLastDart`). |
| App im Hintergrund / Sperre | Kamera neu starten, Kalibrierung behalten, Referenz erneuern. |

Der 300-ms-Auto-Submit aus `ScoreEntry` gilt im Kamera-Modus nicht: abgeschickt wird beim Ziehen oder per Button.

### 7.5 Code

Neue reine Logik, ohne Vue/DOM (gleiche Regel wie `core/game`):

```
core/vision/
  types.ts        BoardCalibration, DetectedDart, VisionEvent, GrayImage
  board.ts        board geometry in mm; scoreAt(pt) -> { dart, wireDistanceMm, neighbour }
  homography.ts   solve (4-pt DLT), apply, invert; poseFromHomography -> { f, angleDeg, pxPerMm, shaftDirectionAt }
  image.ts        crop, downscale, blur, gain match, absdiff, threshold, morphology, components, pca
  detect.ts       classifyChange, locateTip, detectDarts(ref, cur, calib) -> DetectedDart[] | 'takeout' | 'unclear'
  tracker.ts      state machine over frames -> VisionEvent (no timers inside; frames carry timestamps)
```

```ts
export interface DetectedDart {
  dart: Dart                 // core/game type, built via calculateDartValue/getDartSegment
  boardMm: { x: number; y: number }
  confidence: number         // 0..1
  alternative?: Dart         // field across the nearest wire
  reasons: Array<'near-wire' | 'occluded' | 'shadow' | 'weak-shape'>
}
export type VisionEvent =
  | { type: 'dart'; detected: DetectedDart }
  | { type: 'takeout' }
  | { type: 'unclear' }
  | { type: 'moved' }
```

Anbindung:
- `composables/useCamera.ts` – Stream (`facingMode: environment`, ideal 1920×1080, 4K probieren), Wake Lock, `visibilitychange`, Frame-Abgriff per `requestVideoFrameCallback` + Canvas.
- `workers/vision.worker.ts` + `composables/useDartVision.ts` – Tracker im Worker, Events als Callback.
- `components/camera/CalibrationView.vue`, `components/camera/CameraPanel.vue` (unterer Bereich: Livebild klein, Dart-Chips, Numpad-Fallback, Status).
- `components/game/GameScreen.vue` – `GameInputMode` um `'camera'` erweitern.
- `pages/game/[id].vue` – Umschalter, Events auf `addDart` / `submitTurn` verdrahten.
- `stores/game.ts` – `replacePendingDart(index, dart)`, `fillWithMisses()`.
- `types/settings.ts` – `speakDarts`, zuletzt genutzte Kalibrierung.
- `composables/useSpeech.ts` – `speechSynthesis`, nach erster Nutzergeste entsperrt; Ton-Fallback über `useSound`.
- Keine neue Laufzeit-Abhängigkeit. Dev: PNG-Decoder für Fixtures.

### 7.6 Rechenlast

Wächter: 320 px Graustufen bei 8 fps. Auswertung nur bei Ereignissen, auf einem Ausschnitt von ~1–1,5 MP mit einer Handvoll linearer Durchläufe. Erwartet deutlich unter 100 ms pro Ereignis in reinem TS (zu messen, A10). Anzeige des Ergebnisses ~0,7–1 s nach dem Einschlag, dominiert von der Beruhigungszeit.

## 8. Phasen

**Phase 0 – Messen (Go/No-Go). Noch kein Spiel-UI.**
- `core/vision` mit Unit-Tests (Geometrie, Homographie, Bildoperationen auf synthetischen Bildern).
- Aufnahme-Seite (nur Dev/versteckt): Kalibrieren, bei jedem ruhigen Frame Bildpaar + Kalibrierung speichern, Wahrheit per Numpad labeln, exportieren.
- `npm run vision:eval`: läuft die Pipeline über die Aufnahmen, gibt aus: Dart erkannt, Feld richtig, Fehler in mm, Nachbarfeld-Fehler, Takeout-Erkennung, Fehlalarme.
- Datensatz: mind. 300 Darts an Simons Board, zwei Lichtsituationen (mit/ohne Ringlicht), zwei Positionen im grünen Bereich, dazu die A10-Prüfungen am Gerät.

| Kriterium | Go | Wunsch |
|---|---|---|
| Dart-Ereignis erkannt | ≥ 95 % | ≥ 98 % |
| Feld richtig (erkannte Darts) | ≥ 85 % | ≥ 92 % |
| Falsches Feld **ohne** Unsicher-Markierung | ≤ 5 % | ≤ 2 % |
| Ziehen erkannt | ≥ 98 % | — |
| Fehlalarme (Dart ohne Wurf) | ≤ 1 pro 50 Züge | — |

Verfehlt → Entscheidung mit Simon: Bedingungen einschränken (Ringlicht Pflicht), `locateTip` durch kleines Modell ersetzen (Daten liegen dann vor), oder stoppen.

**Phase 1 – Kamera-Modus im lokalen Spiel.** Kalibrier-UI mit Ampel, `CameraPanel`, Regeln aus §7.4, Ansagen, Korrektur. Smoke-Test um den Numpad-Fallback im Kamera-Modus erweitern.

**Phase 2 – Robustheit.** Verrutsch-Nachführung, Kalibrierpunkte automatisch einrasten, End-to-End-Smoke mit Chromes Fake-Kamera und aufgezeichnetem Clip.

**Später.** Online-Gast mit Kamera (`online.sendDart`), zweites Gerät als Anzeige über den Raum-Channel, Foto-Modus, Modell statt Heuristik.

## 9. Risiken

| Risiko | Wirkung | Umgang |
|---|---|---|
| Schatten ohne Ringlicht | Spitze falsch geortet | Schatten-Dämpfung; Phase 0 misst beide Lichtsituationen; notfalls Ringlicht empfehlen |
| Auto-Belichtung nicht sperrbar | Differenzbild rauscht | Helligkeitsabgleich, kurze Referenzabstände |
| Verdeckte Spitze | 3–5 % der Darts prinzipiell nicht ortbar | Als unsicher markieren statt raten |
| Enge Gruppen (z. B. drei in der T20) | Mehr Verdeckung, Masken überlappen | Dito; trifft bessere Spieler stärker |
| Stativ wird angestoßen | Alle Scores verschoben | Verrutsch-Erkennung (Phase 1: nur melden, Phase 2: nachführen) |
| iOS stoppt Kamera / fragt Erlaubnis neu | Unterbrechung | Stream in einer Seite halten, bei Rückkehr neu starten |
| Genauigkeit unter Go | Feature lohnt nicht | Phase 0 vor allem anderen; Ausweg Modell |

## 10. Dem Umsetzer überlassen

Konkrete Schwellenwerte (werden in Phase 0 an den Aufnahmen eingestellt), Worker-Protokoll, Ablage der Kalibrierung (Settings-Store oder eigener IndexedDB-Store), Dateiformat der Aufnahmen, Aussehen der Chips und der Ampel, Wortlaut der Ansagen.

## 11. Quellen

- DeepDarts (McNally et al., 2021): https://arxiv.org/abs/2105.09880 · Code: https://github.com/wmcnally/deep-darts
- Dartsmind: https://apps.apple.com/app/id1018594473
- DartLens: https://apps.apple.com/app/id6824874099
- Autodarts Lens / Autodarts X FAQ: https://winmau.com/pages/autodarts-x-faqs
- SmartDart: https://play.google.com/store/apps/details?id=app.smartdart
- DartsAI: https://apps.apple.com/app/id6746346359
- Gran Eye: https://www.gran-darts.com/graneye
- Autoscoring-Systeme im Vergleich: https://www.dartshopper.com/blog/how-does-an-auto-scoring-system-work/
- iOS-PWA-Kompatibilität: https://firt.dev/notes/pwa-ios/
- WebGPU in allen großen Browsern: https://web.dev/blog/webgpu-supported-major-browsers

## 12. Umsetzungsstand (2027-01-01, Branch `feat/camera-scoring`)

Phase 0 und 1 sind gebaut. Was vom Entwurf abweicht oder unter §10 entschieden wurde:

- **Kalibrierung** liegt im Settings-Store (`cameraCalibration`, als Anteile der Bildgröße) und dient beim nächsten Mal als Startposition der vier Punkte. Jede Sitzung wird neu bestätigt.
- **Leer-Referenz** wird nicht beim Tippen auf „Übernehmen“ genommen, sondern vom ersten Frame, nachdem das Bild eine Sekunde ruhig war (das Tippen lässt das Stativ wackeln).
- **Bewegungswächter** zählt geänderte Pixel statt der mittleren Änderung: ein Dart ändert nur rund 1 % des Ausschnitts, das geht im Mittelwert unter.
- **Kein morphologisches Öffnen**: es würde die 2–3 px breite Spitze entfernen. Kleine Störungen fallen über die Mindestfläche heraus.
- **Spitze**: Die Spitze liegt oft unter der Schwelle. `locateTip` folgt der Achse deshalb mit niedrigerer Schwelle weiter (Hysterese) und setzt das Ende auf den Halbwert des Verlaufs. Die Formprüfung (Elongation) nutzt die spitzenseitige Hälfte, weil der Flight ein breiter Fleck ist.
- **`VisionEvent.unclear`** trägt einen Grund: `shape` (nicht erkannt, bitte eintragen) oder `removed` (ein Dart fehlt, nur Hinweis).
- **Herausgefallener Dart / Ziehen**: „verschwunden“ wird gegen die Leer-Referenz und gegen die Masken der bekannten Darts geprüft. Ziehen = Board gleicht der Leer-Referenz oder alle bekannten Darts sind weg.
- **Verrutschen** (Phase 1): Verschiebung der vier Kalibrier-Patches ≥ 3 px → `moved`. Bleibt eine ruhige Szene 8 s unlesbar und die Patches sind nicht zu finden, ebenfalls `moved`. Nachführen ist Phase 2.
- **Livebild**: Das kleine Video steht im Banner über den Spielerkarten und bleibt eingehängt, solange der Modus an ist (von dort werden die Frames gelesen, auch während ein Bot wirft).
- **Aufnahmen**: eigene IndexedDB `DartVisionLab`, Export als unkomprimiertes ZIP (`session.json` + `frames/NNNN.png`, jeweils der Board-Ausschnitt). `npm run vision:eval -- <zip|ordner> [--details] [--set option=wert]`.
- **Frame-Abgriff**: fester Takt per Timer statt `requestVideoFrameCallback` (der setzte im Test bei stehendem Bild sekundenlang aus, und ein stehendes Bild ist genau das, worauf gewartet wird). Die Pause wächst mit der Lesedauer, höchstens ein Viertel der Zeit geht auf dem Hauptthread dafür drauf. Der nächste Frame geht erst an den Worker, wenn der letzte beantwortet ist (`ack`/`result`), damit sich nichts staut.
- **Rechenlast** (§7.6): In Node rund 10–30 ms pro Ereignis bei einem Ausschnitt von 0,33 MP. Im Browser ist der erste Lauf einer Sitzung um ein Vielfaches langsamer (JIT); der Worker läuft sich deshalb beim Start mit synthetischen Frames warm, solange steht „Kamera startet“. Im Headless-Chrome auf dem ausgelasteten Entwicklungsrechner dauerte das 17–26 s, danach 85–900 ms pro Auswertung. Das ist weit über der Annahme „deutlich unter 100 ms“; wie es am iPhone aussieht, ist nicht gemessen (A10). Die Aufnahme-Seite zeigt die Zeiten am Gerät.
- **Zusätzlich zur Spec**: `npm run smoke:camera` spielt Chrome einen synthetischen Clip als Kamera vor (leeres Board, drei Darts, leeres Board) und prüft den ganzen Weg Kamera → Worker → Spiel. Der Clip ist gerendert, nicht aufgezeichnet; der Test belegt die Verdrahtung, nicht die Genauigkeit.

**Offen bleibt alles, was in §5 „offen“ ist** (A8, A9, A10): Die Schwellenwerte in `DetectOptions`/`TrackerOptions` sind Schätzwerte. Die Unit-Tests laufen auf gerenderten Bildern ohne echte Schatten, Unschärfe oder Belichtungspumpen; die dort erreichten < 1 mm sagen nichts über das echte Board. Die Go/No-Go-Messung mit mindestens 300 Darts steht aus.
