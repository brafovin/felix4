# 🚗 City Drive

Ein kleines Fahrspiel im Browser: Fahr mit (mehr oder weniger) realistischen Autos
durch eine Stadt, sammle **Coins**, weiche **Hindernissen** aus und erreiche das
**Ziel**. Mit deinen Coins kaufst du in der **Garage** bessere und schnellere Autos.

## Spielen

Einfach `index.html` im Browser öffnen – keine Installation, kein Build nötig.

Oder lokal über einen kleinen Webserver:

```bash
python3 -m http.server 8000
# dann http://localhost:8000 öffnen
```

## Steuerung

| Taste | Aktion |
|-------|--------|
| `W` / `↑` | Gas geben |
| `S` / `↓` | Bremsen / Rückwärts |
| `A` `D` / `←` `→` | Lenken |
| `Leertaste` | Handbremse (Drift) |
| `G` | Garage öffnen / schließen |

Auf dem Handy gibt es Touch-Buttons.

## Features

- **Fahrphysik** mit Beschleunigung, Reibung, Grip und Drift (Handbremse)
- **Stadt** mit Straßenraster, Gebäuden (Kollision) und Parks
- **Coins** einsammeln (+5), Hindernisse (Pylonen & Barrieren) bremsen dich aus
- **Ziel** erreichen für Bonus (+50) – danach erscheint ein neues Ziel
- **Garage** mit 6 Autos: Käfer, Stadt-Kombi, Hot Hatch, Muscle Car, Sportwagen, Supersportler
- **Minimap** zeigt Auto, Coins und Ziel
- **Speicherstand** (Coins & gekaufte Autos) wird lokal im Browser gespeichert

## Dateien

- `index.html` – Aufbau & HUD
- `style.css` – Optik
- `game.js` – Spiellogik, Physik, Rendering, Garage
