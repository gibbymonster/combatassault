# GMCA - Gibby Major's Combat Assault

Multiplayer browser third-person shooter (Fortnite / COD / Rainbow Six style) built with Three.js, Node.js and WebSockets.

## Run it
```
npm install
npm start        # http://localhost:3000
```
Open the page in two browser windows, register two accounts, and fight. Set `PORT` / `DB_PATH` env vars to change the port or database location.

## What's in it
- **Accounts:** register/login (bcrypt-hashed passwords, 30-day session tokens) stored in SQLite (`gmca.db`).
- **Saved progress:** career kills, deaths, XP and level are saved on every kill. `GET /api/leaderboard` returns the top 10.
- **Multiplayer:** the server is authoritative (movement, hit detection, damage, respawns) at 30 ticks/sec.
- **Gameplay:** WASD + Shift run, mouse aim, Rifle and Pistol, headshots (2x), cover to hide behind, 3 second respawn, scoreboard on Tab.
- **Assets (all CC0 / public domain, by Quaternius):** the animated mannequin character (Universal Animation Library: idle, walk, sprint and death clips) and the AR-1 rifle and Pistol-3 models (Modular Sci-Fi Guns). Files are in `public/assets/models/`, license notices in `public/assets/licenses/`. They were taken from the CC0 bundle in https://github.com/artan0/blueblack, and originals are at https://quaternius.com. Each player gets their own color tint.
- **Weapons:** Rifle (fast, accurate) and Pistol (slower, hard-hitting). Guns are held at chest height rather than in the character's hands.

## Next steps
Client-side prediction, jumping, reloading and ammo, more maps and weapons (swap in low-poly CC0 packs such as Kenney.nl or Quaternius), match rounds and teams, HTTPS/wss when hosting publicly.
