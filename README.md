# Push-Up Club

A multiplayer take on Ray Lewis' Deck of Cards workout. Everyone in a room gets the same card at the same time. You have 30 seconds to do the reps and tap **DONE**, and whatever time is left is your rest. Miss the clock and you lose a heart. Last one standing wins.

- **Cards:** number cards are face value; J, Q, K and A are 10; a joker is 15 + the next card.
- **Hearts and the Stands:** run out of hearts and you're Tapped Out. You keep repping from the Stands with no penalty, but you can't win. Players who join mid-game start in the Stands.
- **Overtime:** if everyone still in taps out on the same card, they all come back with 1 heart.
- **Spins:** the fastest player each card wins a spin:
  - **Boosts** help you.
  - **Pranks** and **Cramps** slow down a friend.
  - **Patches** last the whole game.
  - Players with fewer hearts get better odds. The Stands get Cheer and Heckle spins.
- **Water Break:** every half deck there's a 2-minute break with the Club Shop, where you spend Gains on Patches.
- **Unlimited:** a solo climb from the park to deep space, where 1 rep = 1 unit up. Your best height is saved.
- **The Club (accounts):** lifetime reps, a weekly goal of 500 push-ups that keeps your streak alive, critter cosmetics, pins and leaderboards.
- **Crews:** each Crew pools its push-ups against a goal of 1,000 per member per week. Hitting it, plus your own 500, unlocks that week's Crew reward.
- **Honor system:** DONE stays locked for about 0.6s per push-up (0.8s per sit-up), and everyone sees everyone's times.

## Deploy (free, about 5 minutes)

It runs on Cloudflare's free plan. Each room is a Durable Object, and accounts are stored in a SQLite-backed Durable Object, so there's no database to set up.

1. Make a free account at https://dash.cloudflare.com/sign-up.
2. Install Node.js 20 or newer. Then, in this folder:
   ```bash
   npm install
   npx wrangler login        # opens a browser to authorize
   npm run deploy            # builds the site and deploys it
   ```
   The first time, Wrangler asks you to choose a `workers.dev` subdomain. Your site will be at `https://supa-husser.<your-subdomain>.workers.dev` (the first part comes from `"name"` in `wrangler.jsonc`).
3. (Optional) Set an admin key so you can reset friends' passwords:
   ```bash
   npx wrangler secret put ADMIN_KEY
   ```
   Then, to reset a password:
   ```bash
   curl -X POST https://push-up-club.<sub>.workers.dev/api/admin/reset \
     -H "x-admin-key: YOUR_KEY" -H "content-type: application/json" \
     -d '{"username":"jake","password":"newpass123"}'
   ```

Redeploying (`npm run deploy`) ends any games in progress, so deploy when nobody is playing.

## Local development

```bash
npm install
echo "TIME_SCALE=0.35" > .dev.vars   # optional: speeds up the clock for testing
npm run dev                          # http://127.0.0.1:8787
npm test                             # bot players run through party, Overtime, Water Break, climb and account checks (use TIME_SCALE=0.1)
npm run typecheck
```

## Code map

| Path | What |
| --- | --- |
| `src/shared/rules.ts` | Card values, timing, room codes, weekly reset (Mondays, Central time), climb zones |
| `src/shared/items.ts` | Boosts, Pranks, Cramps, Stands items, Patches, spin odds |
| `src/shared/cosmetics.ts` | Critters, colors, headwear, nameplates, streak and Crew rewards, pins |
| `src/worker/room.ts` | Room Durable Object: deck, server clock, hearts, spins, items, shop |
| `src/worker/club.ts` | Club Durable Object (SQLite): accounts, goals, streaks, Crews, leaderboards |
| `src/worker/index.ts` | API and WebSocket router |
| `src/client/` | Preact app: screens, pixel sprites (`sprites.ts`), backgrounds (`bg.tsx`), sound (`sound.ts`), styles |

Tuning knobs (card time, break length, goals, prices) live in `src/shared/rules.ts` and `src/shared/items.ts`.

All art is original pixel art drawn in code, the sounds are synthesized in the browser, and the fonts are Pixelify Sans and Silkscreen (SIL Open Font License).
