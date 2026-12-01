# Lessons

- **2026-11-30, UI-Verdrahtung nicht per Unit-Test prüfbar:** Der `ScoreEntry`-Bug (Zug nach zwei Darts abgeschickt) kam durch 207 grüne Unit-Tests, Typecheck und Build durch und fiel erst im Browser auf. Regel: Nach Änderungen an Komponenten oder Seiten immer `npm run build && npm run smoke` laufen lassen, bevor "fertig" gemeldet wird. Für neue Spielflüsse den Smoke-Test in `scripts/smoke.mjs` erweitern.
- **Reaktive Props und synchrone Emits:** Wenn ein Child ein Event emittiert und der Parent das Array aus den Props synchron mutiert, ist `props.xyz` direkt nach `emit()` schon verändert. Abgeleitete Werte vor dem Emit berechnen.
- **Skript-Annahmen gegen die App prüfen:** Der erste Smoke-Lauf scheiterte an meiner Annahme, dass ein Ein-Dart-Zug automatisch abgeschickt wird. Vor dem Debuggen der App erst Screenshots des Fehlzustands ansehen.
