# GMCA in the browser (Supabase + GitHub Pages)

Files at the repo root: `index.html`, `gmca.js`, `supabase-setup.sql`. Models live in `public/assets/models/`.

1. Supabase > SQL Editor: paste `supabase-setup.sql` and Run.
2. Supabase > Authentication > Sign In / Providers > Email: turn OFF "Confirm email".
3. GitHub repo > Settings > Pages > Deploy from a branch > `main` / `(root)` > Save.
4. Play at https://gibbymonster.github.io/combatassault/

Accounts, career stats and levels are saved in Supabase. Multiplayer uses Supabase Realtime (everyone shares one arena). Three bots keep it playable solo.
