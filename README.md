# SKATE-3

## Run it in GitHub Codespaces

This branch adds a small Node.js server so the game page can run from a Codespace.

1. Open this repository and switch to the `codespaces-multiplayer` branch.
2. Click **Code → Codespaces → Create codespace on codespaces-multiplayer**.
3. In the Codespaces terminal, run:

   ```bash
   npm start
   ```

4. Open the **Ports** tab. Port **3000** should appear. Click its forwarded address to open the game.
5. To let your friend connect, change port 3000's visibility from **Private** to **Public**, then send your friend the forwarded URL. Keep the Codespace running while you play.

## Play together

Both players should open the same forwarded Codespaces URL. In the game, open **Start → Online**, host a session, and share the session code with your friend. Your friend chooses the join-by-code option.

## What the server does

The browser game already has its own multiplayer session protocol. This Node server serves `main.html` and forwards the game's `/net` WebSocket traffic to the existing relay at `skate.aaddpp.lol`. It forwards text and binary messages unchanged; it does not store them or implement a new matchmaking system.

The game engine and its data are still loaded from the URLs referenced by the original page. This repository does not contain Skate 3 game data. Use only game data you are entitled to use.

**Upstream limitation:** the existing relay must accept WebSocket connections whose Origin is your Codespaces URL. The proxy preserves that real Origin rather than pretending to be the upstream website. If the relay rejects it, the server will log an HTTP rejection and the upstream relay owner would need to allow the Codespaces origin; this repository cannot change that remote policy.

## Run locally

Requires Node.js 22 or newer.

```bash
npm install
npm start
```

Then open http://localhost:3000.
