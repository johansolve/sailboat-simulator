# Sailing simulator

A sailing simulator for the browser with a full 3D boat, instruments in the style of a modern cockpit display and a physics model tuned against speeds logged on a real boat. It comes with an Elan 333, and is built so that you can put your own boat in its place.

![Close-hauled with main and jib](images/upwind.jpg)

- Main with two reefs, jib, code 0 and gennaker, each with sheets, twist and telltales that respond to the trim
- Autopilot, tacks and gybes, automatic sail trim that can be turned off
- Gusts, wind shifts, waves, heel, leeway, wake and spray
- A tour where the boat sails a course by herself and picks the sails, filmed from outside and from the helm
- A sailing course for beginners, with a coach on screen
- English and Swedish, chosen from the browser language
- A phone can be the wheel and the instruments, optional

It is a static page: no server, account or network access is needed once it has loaded. Only the phone remote needs a small relay.

## Run it

You need [Node.js](https://nodejs.org) 20 or later.

```sh
npm install
npm run build
npm start
```

Then open http://127.0.0.1:8123/. The build ends up in `dist/`. Upload the files in it to any web host to publish the simulator, or open `dist/index.html` directly from disk. The browser needs WebGL 2.

## Controls

| Key | Action |
|---|---|
| ← → or A D | Steer by hand, turns the autopilot off |
| Space | Rudder amidships |
| + − | Change the autopilot course by 10° |
| T, G | Tack, gybe |
| C | Next camera: tour, drone, helm |
| I | Hide or show the panel |

Drag to look around, scroll or pinch to zoom. Click the wind speed to switch between m/s and knots. Add `?lang=en` or `?lang=sv` to the address to force a language.

The address follows the mode, so each one can be linked to: `#drone`, `#helm`, `#course` for the introduction to the sailing course and `#course-1` to `#course-5` for an exercise. Without any of them the simulator starts in the tour.

Steering, changing sails or trimming hands the boat over to you.

## Phone remote

With a relay set up, the simulator gets a button that shows a QR code. Scan it, and the phone becomes the wheel, with autopilot, sails, wind, camera and instruments. Swipe to look around, or turn the phone itself. Everything on the way can be done from the phone: start the sailing course, pick an exercise, pause, or hand over to the next phone. For a TV, open the simulator with `?phone` in the address and it shows the code right away, unless it is keeping the place for a phone. The computer is kept awake as long as a phone is connected. The panel on the big screen folds away, and comes back when the phone is disconnected. One phone at a time can steer. It keeps its place if it loses the line, but not for more than two minutes, and not if it is left untouched for ten. Disconnect, in the simulator or on the phone, lets the next one in at once. Either way there is a new code to scan. It comes up by itself when the phone disconnects, or when a phone is gone and nobody has touched the computer since it connected. If the phone disappears while steering by hand, the autopilot takes over.

![The phone as wheel and instruments, and its camera tab](images/remote.jpg)

The relay in `relay/` is a [Cloudflare Worker](https://developers.cloudflare.com/workers/) with a Durable Object and runs on the free plan. It introduces the two to each other, and carries the data only when they can not reach each other directly.

The free plan allows [100,000 requests a day](https://developers.cloudflare.com/durable-objects/platform/pricing/), shared by all visitors. Connected directly, a phone hardly uses any. Through the relay every message counts, about 13 a second while the wheel is turning, so count on two hours or more of that a day. When the quota is used up, no new phones can connect until midnight UTC, and both sides say so. Phones with a direct connection carry on, and the simulator itself is not affected.

1. In `relay/`, run `npm install`, `npx wrangler login` and `npm run deploy`. Note the address it prints.
2. Run `npx wrangler secret put ORIGINS` and enter the address of your site, like `https://www.example.com`. Several are separated by spaces. The relay turns everyone else away.
3. Write that address in a file called `relay.url` in the project folder, or set it as `RELAY`, and build again.

Without an address the button and the phone's page are left out. The button is also hidden when the relay does not answer. To try it on one computer, run `npm run dev` in `relay/` and build with `RELAY=http://127.0.0.1:8787 npm run build`.

## Sailing course

The button Sailing course swaps the instruments for a simple wind dial, the wheel, a tiller on the boat and the sheets, and a coach who says what to do next. Each step is done when it has been held for a few seconds. Show me lets the simulator do it first.

![Learning to tack, with the wind dial, the sheets and the coach](images/course.jpg)

1. The no-go zone and points of sail
2. Trimming the sails
3. Heading up and bearing away
4. Tack
5. Heaving to, optional, with a lock for the rudder

| Key | Action |
|---|---|
| ← → or A D | Wheel |
| Space | Wheel amidships |
| ↑ ↓ | Sheet in, ease out |
| Z X | Take in the port or the starboard jib sheet, which lets go the other. With Shift, ease it |
| C | Drone or helm |

A connected phone follows along and gets the wheel and the sheets as ropes to pull. Its View key brings up the camera controls. The phone also shows what the coach says, and its Exercises key has the list of exercises.

![The phone during the course, with one sheet for both sails, and with a mainsheet and two jib sheets](images/course-phone.jpg)

**Every type of boat heaves to in her own way, and some do not at all.** The exercise shows the principle. The behaviour here is set by `hoveTo` in `boat.js`, tuned to how an owner describes their Elan 333 and not measured. Try it on your own boat on a calm day with plenty of room to leeward.

## Use your own boat

Everything that belongs to a boat is in one folder:

| File | Content |
|---|---|
| `boats/elan333/boat.glb` | 3D model |
| `boats/elan333/boat.js` | Name, hull, rig, sails, moving parts, cameras and tour settings |
| `boats/elan333/icon.png` | Icon when the simulator is added to a home screen, 512 × 512 pixels |
| `boats/elan333/polar.js` | Polar to compare the speed with, optional |
| `boats/elan333/decals.js` | Battens and marks on the sails, optional |

1. Copy `boats/elan333` to `boats/myboat`.
2. Replace `boat.glb` and go through `boat.js` from the top. The comments give units and meaning. Change a section at a time and look at the result. If you delete `polar.js` or `decals.js`, remove their lines in `boat.js` too.
3. Build with `npm run build myboat`. To make it the default, also for the test tools, change `#boat/*` in `package.json` to `./boats/myboat/*`.

### The 3D model

- GLB in metres, without Draco or meshopt compression.
- **+X is forward, +Y is up, +Z is starboard.** The origin is on the centreline at the waterline, roughly amidships. This is what Blender exports with "+Y up" from a boat pointing along +X.
- Include hull, deck, keel, rudder, mast and standing rigging. **Leave out sails, boom, mainsheet and headsail sheets**, the simulator draws them.
- Name the hull shell and list it in `hull.nodes`. Its shape keeps the sea out of the cockpit and places the bow wave, so it should be the outer skin without the deck.
- Moving parts are found by the object names in `parts`: wheel, rudder, wind indicator, traveller car, furled jib, boom cover and flag. The wheel and the rudder need a point and an axis to turn around, the wind indicator its height up the mast, and the flag the ends of its staff. Parts you leave out are skipped. A tiller goes in the same list as the rudder.
- For sailcloth, add small objects named `MAT_Mainsail`, `MAT_Jib`, `MAT_Code0` and `MAT_Gennaker`. They are not shown, only their materials are used. Without them the sails are plain white.

### Rig and sails

Positions in `boat.js` use the same axes as the model: `[forward, up, starboard]`. Read them off in your 3D program. In Blender, which has Z up, the point (x, y, z) becomes `[x, z, -y]`.

Start with `rig`, `boom` and the tack, luff and widths of each sail, and check in the drone view that sails and sheets meet the boat. Then set areas and centres of effort. `code0` and `gennaker` can be removed, and disappear from the panel. A genoa goes in as `jib`, with its own name, area, widths and sheeting angles.

### Hull numbers

| Value | Where to find it |
|---|---|
| `mass`, `lwl`, `wetted`, keel and rudder area | Brochure, drawings or a measurement certificate |
| `gz` | Stability curve from the builder or certificate |
| `resistance` | Keep the curve to begin with, it is typical of a cruiser-racer of moderate weight |
| `rollInertia`, `yawInertia` | Scale with mass × length² |
| `hoveTo` | Try it on the water: speed, angle to the wind and drift when hove to. Leave it out if you do not know |

Then compare with a polar for your boat and adjust. It should be for the sails you have given her, preferably from her own log. The one in `boats/elan333` is made from speeds logged on an Elan 333 with jib, code 0 and gennaker. Which sails were up is not logged, so it is probably low for the gennaker.

```sh
npm test                    # speed, heel and rudder against polar.js
node tools/range.js 7       # every headsail over apparent wind angle, wind in m/s
node tools/man.js           # tack, bear away, gybe, sheets eased
node tools/heavy.js         # beating in a seaway from 5 to 17 m/s
```

If she is too fast everywhere, raise `resistance` or `wetted`. If she heels too much, check `gz`, the sail areas and their `z`. If she carries too much rudder, move the sails' `x` or `keel.x`.

A boat far from 10 metres may also need changes in the code: the autopilot and the automatic trim are tuned for a boat of this size. Multihulls, ketches and boats without a jib are not supported.

## Project structure

```
boats/
  elan333/        the boat: model, data, polar and sail marks, see above
  private/        ignored by git, for a boat you do not want to publish
src/
  main.js         start, input and cameras
  physics.js      forces, motion, autopilot and automatic trim, runs without a browser
  boat.js         loads the model, shapes sails and ropes
  ocean.js        wind, waves, wake and foam
  track.js        her track with the wind from the top
  arrows.js       wind arrows on the water, in the course
  sky.js          sky, light and coast
  route.js        the skipper on the tour: course, sail changes and reefing
  tour.js         camera work on the tour
  ui.js           instruments and controls
  course.js       the sailing course: exercises, coach and demonstrations
  dial.js         wind dial for the sailing course, on screen and phone
  phone.js        the simulator's side of the phone remote: QR code, commands and readings
  remote.js       the phone's side: wheel, keys and instruments
  link.js         connection between the two
  i18n.js         translations
  lang.js         small separate bundle that translates the page before app.js has loaded
relay/            Cloudflare Worker that connects a phone to the simulator
tools/
  build.js        bundles a boat and the code into dist/
  polar.js        run by npm test, this and the rest are described under Hull numbers
  range.js, man.js, heavy.js
images/           pictures for this page
index.html        the page, build.js fills in the boat's name
style.css
remote.html       the phone's page
remote.css
dist/             the finished site, created by the build and ignored by git
```

Swedish is the source language of the texts, and `src/i18n.js` holds the English ones. Run `npm run lint` before you commit.

## Disclaimer

**This is a toy, not a tool for navigation, and the sailing course does not replace practice on the water.** The physics is simplified and tuned by hand, and stability, speeds and loads are not reliable for any real boat.

The Elan 333 model is unofficial. Its shape has been recreated from photographs, brochure drawings and published main dimensions, and parts of the data are estimates. This project is not affiliated with or endorsed by Elan or the designer. Product and company names belong to their respective owners.

## License

- Code: [MIT](LICENSE)
- The boat in `boats/elan333`: [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). Suggested credit: "Elan 333 3D model" by johansolve, https://github.com/johansolve/elan333-3d-model, CC BY 4.0

Built with [three.js](https://threejs.org) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (both MIT).

![Broad reach with gennaker](images/downwind.jpg)
