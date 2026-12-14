# Household

An isometric life simulation that runs in the browser. A family lives in a furnished house: they get hungry, bored, tired and lonely, and each of them decides what to do about it. You watch, and you are also the Voice in their heads: you can make them do anything and tell them anything, true or not.

**Play it: https://tomasjelinek.github.io/rl/**

The whole game runs in your own browser tab. Everyone who opens the link gets their own household, and saves stay in that browser.

## How to play

- **Watch.** The household runs on its own from Monday 06:00.
- **Click.** Click a person to pick them, then right-click a thing to send them to it.
- **Speak.** Press Enter to speak to them as the Voice.
- Hold X to peek at the floor below. The buttons at the top pause the game and change its speed.

## Run it locally

Needs Node 24.

```
npm install
npm run dev
```

Then open http://localhost:5173.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | runs the tests |
| `npm run build` | type-checks and builds the game into `dist/` |
| `npm run balance -- --days 7 --seed 1` | runs a week with no graphics and prints a report on how the family fared |
| `npm run console -- --days 1 --seed 7` | runs a day with no graphics and prints what happens |

Every push to `main` builds the game and publishes it to the link above.

## Documents

- [docs/design.md](docs/design.md): the game design
- [docs/implementation.md](docs/implementation.md): how it is built, step by step
