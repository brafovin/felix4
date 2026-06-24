# 🚗 City Drive 3D

Ein **3D**-Fahrspiel im Browser (mit [Three.js](https://threejs.org/)): Fahr mit
verschiedenen Autos durch eine Stadt, sammle **Coins**, weiche **Hindernissen** und
**anderem Verkehr** aus und erreiche das **Ziel**. Mit deinen Coins kaufst du in der
**Garage** bessere und schnellere Autos. Die Kamera folgt dem Auto von hinten.

## Spielen

Three.js wird per CDN geladen, daher am besten über einen kleinen Webserver starten
(nicht per `file://`, sonst blockiert der Browser ggf. das ES-Modul):

```bash
python3 -m http.server 8000
# dann http://localhost:8000 öffnen
```

Eine Internetverbindung wird beim ersten Laden für das Three.js-CDN benötigt.

## Steuerung

| Taste | Aktion |
|-------|--------|
| `W` / `↑` | Gas geben |
| `S` / `↓` | Bremsen / Rückwärts |
| `A` `D` / `←` `→` | Lenken |
| `Leertaste` | Handbremse (Drift) |
| `G` | Garage (Autos kaufen) öffnen / schließen |
| `T` | Tuning-Shop (Upgrades) öffnen / schließen |
| `Shift` / `N` | Nitro-Boost (nach Kauf im Shop) |

Auf dem Handy gibt es Touch-Buttons.

## Features

- **Echtes 3D** mit Three.js: 3D-Gebäude, Schatten, Chase-Kamera hinter dem Auto
- **Hochwertige Grafik**: ACES-Tone-Mapping, Environment-Map-Reflexionen (Autolack/Glas),
  Verlaufshimmel, Gebäudefassaden mit beleuchteten Fenstern, Gras-/Asphalt-Texturen
- **Fahrphysik** mit Beschleunigung, Reibung, Grip und Drift (Handbremse)
- **Stadt** mit Straßenraster, Hochhäusern (Kollision) und Parks mit Bäumen
- **Anderer Verkehr**: KI-Autos fahren durch die Stadt und biegen an Kreuzungen ab
- **Coins** einsammeln (+5), Hindernisse (Pylonen & Barrieren) bremsen dich aus
- **Ziel** mit Lichtsäule erreichen für Bonus (+50) – danach erscheint ein neues Ziel
- **Garage** mit 6 Autos: Käfer, Stadt-Kombi, Hot Hatch, Muscle Car, Sportwagen, Supersportler
- **Tuning-Shop** (Taste `T`): Coins gegen Upgrades eintauschen – Motor-Tuning (Topspeed),
  Sport-Reifen (Grip), Coin-Magnet (größerer Einsammel-Radius) und Nitro-Boost (`Shift`/`N`)
- **Minimap** zeigt Auto, Coins, Verkehr und Ziel
- **Speicherstand** (Coins & gekaufte Autos) wird lokal im Browser gespeichert

## Dateien

- `index.html` – Aufbau, HUD & Three.js-Importmap
- `style.css` – Optik der Overlays/HUD
- `game3d.js` – 3D-Szene, Physik, Verkehr, Garage
