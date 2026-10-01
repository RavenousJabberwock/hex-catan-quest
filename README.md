# Realm of the Uncharted — Hex Crawl

A single-file HTML5 game that mixes a classic hex-crawl adventure with Catan-style realm building. Explore a fog-covered world, gather resources, build a kingdom, fight monsters, and trade, ally or go to war with rival factions. It works on desktop and mobile.

**The whole game is one file: [`public/hexcrawler.html`](public/hexcrawler.html).** You don't need a server, an install, or an internet connection. Download the file and open it in any modern browser.

## Play

- **Offline:** download `public/hexcrawler.html` and double-click it.
- **Online:** open the hosted version at https://hexcrawler.lovable.app.
- **Phones:** the game detects touch screens and small displays automatically and switches to a mobile layout with a bottom panel, large buttons and map controls.

New to the game? Read the [Player Guide](docs/PLAYER_GUIDE.md).

## Features

- Procedural hex world with seasons, day/night, weather and forecasts
- 8 hero classes plus prestige classes, talents, traits, spells, crafting and equipment
- Buildings, roads, upgrades, population, upkeep and technology research
- Rival factions led by named leaders with personalities; diplomacy, treaties, trade, alliances, raids and Enclave bonuses
- Victory modes: Conquest, Prosperity, Endurance, Concord and Sandbox, each with a scored end screen
- **Map codes:** share a code so friends can play the same world
- **Daily Challenge:** the same map for everyone each day
- **Pass-and-play:** 2–4 players share one device, each with their own kingdom
- **Hall of Fame:** your best scores and lifetime achievements
- One-step **Undo**, beginner tips, larger text, colorblind-friendly colors, sound and vibration options
- Save to the browser, or download and upload save files to move a game between devices

## Repository layout

| Path | Purpose |
| --- | --- |
| `public/hexcrawler.html` | The complete game (HTML, CSS and JavaScript in one file) |
| `docs/PLAYER_GUIDE.md` | How to play |
| `CHANGELOG.md` | Version history |
| `LICENSE` | MIT license |
| `src/` | A small web wrapper that shows the game full-screen on the hosted site (not needed to play offline) |

## Developing

Edit `public/hexcrawler.html` directly. The top of the `<script>` block lists the code sections, and every section starts with a `// ── Name ──` header. Add `?debug` to the URL, or turn on **Settings → Developer tools**, to show a panel for granting resources, triggering Wonders, spawning rivals and skipping turns.

Saves are versioned (currently version 15). When you change saved data, bump `SAVE_VERSION` and keep loading older saves working.

## License

[MIT](LICENSE) © 2026 Jason Honan
