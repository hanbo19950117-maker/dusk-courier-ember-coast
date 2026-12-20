# Dusk Courier — Ember Coast

![make.fun competition](https://make.fun/badge/best-flight-game-20261220-1200.svg)
![rank](https://make.fun/badge/best-flight-game-20261220-1200/hanbo19950117-maker/dusk-courier-ember-coast/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261220-1200/hanbo19950117-maker/dusk-courier-ember-coast/reward.svg)

An entry for the [make.fun best flight game bounty](https://make.fun/bounty/best-flight-game-20261220-1200).

The last post of the day: thread eight signal rings over a dusk
coastline — harbour, lighthouse, ember ridge, river valley, salt
flats — then put the courier plane back on the runway before dark.
Fuel is tight, so the route is a decision: burn throttle for time,
detour low over a green fuel cache, or nurse the gauge home. Hard
landings, overspeed dives and rough ground all chew the hull.

## Play

Serve the folder and open the game (no build step, no network):

```sh
node serve.ts        # http://localhost:8080
```

- Mouse or A/D — bank and turn
- W/S — climb and dive
- Shift/Ctrl — throttle
- Space — wheel brake
- C — chase / cockpit camera
- M — sound, P — pause, R — restart

Pure Canvas 2D software 3D: polygon terrain, chase and cockpit
cameras, lit instruments, compass/speed/altitude tapes, minimap,
procedural WebAudio engine, wind and chimes. Every asset is drawn
or synthesised in code under `game/`.

## Layout

- `game/` — the static game (`index.html` + `src/` modules)
- `main.ts` + `vendor/makefun-game.ts` — make.fun entry program
- `screenshots/` — real renders of the game (first is the cover)
