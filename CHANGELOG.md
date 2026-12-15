## 1.1.4
- Gemini-Anfragen werden bei temporären Überlastungs- und Serverfehlern automatisch bis zu dreimal versucht.
- Verständlichere Fehlermeldung, wenn Gemini trotz Wiederholungen nicht erreichbar ist.
- Trend-Suche sendet jede Suche mit einem Cache-Buster und zusätzlichen No-Cache-Headern.
- Google-Trends-bezogene Suchanfragen werden auf die letzten sieben Tage begrenzt und klar dem eingegebenen Suchbegriff zugeordnet.
- Suchergebnisse zeigen eine Bestätigung, für welchen Begriff sie neu geladen wurden.

## 1.1.3
- Gemini auf `models/gemini-3.5-flash-lite` umgestellt.
- Wechsel von `generateContent` auf die Gemini Interactions API (`/v1/interactions`).
- JSON-Ausgabe aus den `model_output`-Schritten der Interactions API auslesen und robust parsen.

# Changelog

## 1.1.1
- Synchronized the application footer and `package.json` version.
- Made the overview API-connection denominator derive from the configured API fields.
- Removed obsolete Replicate and Shotstack setup references from the documentation.
- Corrected documentation so it matches the current implementation and does not claim unsupported BigModel, FFmpeg, TTS, or subtitle functionality.

## 1.1.2
- Trend-Suche verwendet jetzt YouTube-Relevanz statt View-Count-Sortierung, damit unterschiedliche Suchbegriffe unterschiedliche Treffer liefern.
- Deutschland und deutsche Relevanz als Suchregion/-sprache gesetzt.
- Ergebnisse werden nicht serverseitig zwischengespeichert; Suchbegriff wird validiert und alte Treffer vor einer neuen Suche entfernt.
- Anbieterfehler werden getrennt behandelt, damit ein ausgefallener Trend-Anbieter die Ergebnisse des anderen nicht verwirft.
