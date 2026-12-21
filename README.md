# Pocket Garden (working title)

> `remake` branch: the garden remake, published as a test build at `/remake/`.

A retro handheld-style falling-block puzzle game for two, playable in the phone's browser
(installable to the home screen on iPhone and Android).

- **Stack:** TypeScript + Vite, plain `<canvas>` rendering, no game engine.
- **Screen:** 160×144 internal resolution, four-shade green palette, integer-scaled.
- **Hosting:** GitHub Pages, deployed by GitHub Actions on every push to `main`.

## Develop

```bash
npm install
npm run dev      # local dev server
npm run build    # type-check + production build into dist/
```

## Two-player
The host picks a game type:
- **Versus**: clears send junk rows to your rival.
- **Team**: survive rising junk together and clear 100 lines between you;
  2+ line clears remove junk from your partner's well, 4-line clears slow their pieces.
- **Bridge**: your well and your partner's are two halves of one 20-wide well;
  a row clears only when both halves are full. The host referees clears
  (`src/bridge.ts` explains how both phones stay in sync).

Each phone runs its own game from a shared random seed; only small events
cross the network.
- Online play goes through Firebase Realtime Database with anonymous sign-in.
  Put the web config in `src/net/firebase-config.ts` and paste
  `database.rules.json` into the Firebase console (Realtime Database → Rules).
- To test without Firebase, open two tabs at `?net=local`.

## Roadmap

1. Single-player prototype (skin, controls, core game)
2. Head-to-head online play (room codes, shared piece sequence, garbage lines)
3. Polish (music, sound, title screen, personal touches)
4. Co-op
