# FlappySOL Bot

Auto-play bot for [FlappySOL](https://www.flappysol.gg/) — a Flappy Bird-style browser game on Solana.

The bot reads live game state from the React app (bird position, pipe gaps, speed) and flaps at the right time. If React state is unavailable, it falls back to DOM element positions.

## Quick start (browser console)

1. Open [https://www.flappysol.gg/](https://www.flappysol.gg/)
2. Connect your wallet and pay the FLAPPYSOL fee if needed
3. Open DevTools → **Console**
4. Paste the contents of [`bot.js`](./bot.js) and press Enter

A small overlay confirms the bot is running. To stop:

```js
__flappySolBot.stop()
```

## Automated runner (Playwright)

```bash
npm install
npm run bot:headed
```

- `npm run bot` — headless browser
- `npm run bot:headed` — visible browser window

You still need to connect your wallet and start a paid run manually the first time; after that the bot handles flapping.

## Tuning

Edit `CONFIG` at the top of `bot.js`:

| Option | Default | Description |
|--------|---------|-------------|
| `targetGapRatio` | `0.62` | Where to aim in the gap (0.5 = center; higher = lower, safer from ceiling) |
| `topClearance` | `38` | Min pixels below top pipe before flapping again |
| `bottomClearance` | `20` | How close to bottom pipe / ground before flapping |
| `flapCooldownMs` | `105` | Min time between flaps (game limit is ~100ms) |
| `debug` | `false` | Log flap decisions to console |

## How it works

Game constants (from reverse-engineered client code):

- Bird falls **15px** every **100ms**
- Each flap moves the bird up **75px**
- Pipes scroll **7px** every **37ms**
- Collision tolerance: **25px**

The bot targets the center of the next pipe gap and flaps when the bird drifts below that line (with a simple fall prediction).

## Disclaimer

For educational / personal use. Automating scores may violate the site's terms of service. Use at your own risk.
