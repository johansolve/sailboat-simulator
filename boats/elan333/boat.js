// Elan 333, year 2005, L-keel, with a 24 m2 jib instead of the standard genoa.
// Lengths in metres, angles in degrees, mass in kg. Positions are [forward, up, starboard] as in boat.glb,
// with the origin amidships on the waterline. Sideways positions on fittings that exist on both sides are positive.
import decals from './decals.js';
import polar from './polar.js';

export default {
    name: 'Elan 333',

    hull: {
        nodes: ['Hull_P', 'Hull_S'],            // keeps the sea out of the boat and places the bow wave
        waterline: [4.55, -4.3],                // bow and stern ends
        footprint: [3.3, 1.15],                 // half length and half beam where the waves lift her
        lwl: 9,                                 // effective, with the wave she makes
        mass: 5900,                             // sailing trim: 4928 on a measurement certificate + crew, tanks and gear
        rollInertia: 17500,
        yawInertia: 57000,
        wetted: 24.5,
        lateral: 4.2,                           // underwater side area of the hull without fins
        // righting arm over heel
        gz: [[0, 10, 20, 30, 40, 50, 60, 75, 90, 110, 130, 180], [0, .245, .465, .61, .69, .71, .68, .53, .30, 0, -.30, 0]],
        // residuary resistance / weight over Froude number
        resistance: [[0, .10, .15, .20, .25, .30, .35, .40, .45, .50, .55, .60, .70, .90], [0, .0001, .0004, .0010, .0021, .0045, .0126, .0350, .0680, .0960, .1150, .1280, .1450, .1700]]
    },
    // slope: lift per radian, aspect: effective aspect ratio for induced drag, depth: centre below the waterline
    keel: { area: 2.15, x: .05, slope: 3.7, aspect: 4.2, depth: .85 },
    rudder: { area: .8, x: -4.15, slope: 3.5, aspect: 1.9 },
    crew: { mass: 170, arm: 1.25 },
    // hove to, tuned to how the owner of an Elan 333 with this jib describes her: 1-2 knots, 110 degrees off the bow, very quiet.
    // Not measured, and boats differ a lot here. drag: of the stalled fins, aft: how far astern of square she drifts, roll: extra damping, shelter: share of the waves the slick takes
    hoveTo: { drag: 4, aft: .35, roll: 30000, shelter: .88 },
    windage: { front: 3.6, side: 6, x: .3, z: 2.95 },   // drag areas of hull and rig, and their centre
    sailCentre: 6.5,                            // height where the wind is felt

    rig: {
        mastBase: [1.2, 1.585, 0],
        mastAxis: [-.0454, .999, 0],            // unit vector up along the mast, the rake
        stem: [4.97, 1.31, 0],                  // lower and upper end of the forestay
        forestayTop: [.7224, 13.9761, 0],
        gooseneck: [1.0452, 2.7892, 0],
        halyard: 13.55,                         // up the mast, for code 0 and gennaker
        sprit: [5.44, 1.3, 0],
        jibCar: [.25, 1.2206, 1.055],
        jibLead: [-1.9, 1.191, 1.16],
        winch: [-3.05, 1.362, 1.165],
        sheetBlock: [-3.95, 1.06, 1.34],        // code 0 and gennaker
        lazyGuide: [3.5, 1.33, 1.12],           // where their lazy sheet passes the side deck
        traveller: [-2.25, 1.05, 0],
        travel: .62                             // of the traveller car to each side
    },
    boom: { length: 4.62, radius: [.0675, .042], clew: 4.45, vang: 1.55, sheet: 3.295, max: 75 },

    // cl: max lift coefficient, ap: angle of attack for it, either fixed or over apparent wind angle
    main: {
        cl: 1.2, ap: [[35, 65, 90, 125], [15, 27, 35, 42]],
        luff: 12.28, tack: [1.31, .105],        // tack: up along the mast and aft of it
        width: [[0, .25, .5, .75, .875, 1], [4.42, 3.68, 2.78, 1.61, .92, .17]],    // from foot to head
        roach: 1.07,                            // cloth area / area from the widths above
        x: 1.1, arm: 1.7, z: 2.9,               // luff, from luff to centre of effort, foot above the water
        reefs: [0, .13, .27, 1]                 // lowered part of the luff: full, 1 reef, 2 reefs, down
    },
    // The three types behave differently and any of code0 and gennaker can be left out.
    // awa: working range, shade: apparent angle where the main starts to blanket it, shadow: how much
    // d0/d1: chord angle sheeted in and fully eased, tw0/tw1: twist likewise, x/z: centre of effort
    // jib luff: start and length along the forestay, others: tack, and head up the mast and aft of it
    headsails: {
        jib: {
            name: 'Fock', area: 24.4, cl: 1.36, ap: [[35, 60, 90], [16, 27, 34]], d0: 12, d1: 62, tw0: 12, tw1: 22, x: 2.7, z: 5.6, chord: 2, shadow: .75, shade: 128, awa: [25, 120],
            luff: [.78, 12.17], width: [[0, .25, .5, .75, 1], [3.93, 2.86, 1.95, 1.165, .07]]
        },
        code0: {
            name: 'Code 0', area: 47.4, cl: .85, ap: [[45, 65, 80, 100], [19, 30, 36, 41]], d0: 21, d1: 74, tw0: 11, tw1: 18, x: 3.4, z: 6.1, chord: 4, shadow: .75, shade: 108, awa: [45, 110],
            tack: [5.46, 2.02, 0], head: [12.62, -.25], lazy: [5.7, 1.75, 0], width: [[0, .5, .8, 1], [6.52, 4.12, 1.98, .08]]
        },
        gennaker: {
            name: 'Gennaker', area: 71.3, cl: 1, ap: 42, d0: 49, d1: 92, tw0: 13, tw1: 18, x: 3.6, z: 7.2, chord: 6.5, shadow: .6, shade: 155, awa: [90, 160],
            tack: [5.62, 2.2, 0], head: [12.266, -.55], lazy: [5.32, 1.95, 0], width: [[0, .2, .5, .75, .9, 1], [7.155, 7.21, 6.965, 5.135, 2.8, .15]]
        }
    },
    decals,                                     // battens and marks on the sails, optional

    // moving objects in boat.glb, all optional
    parts: {
        wheel: { nodes: ['Wheel_rim', 'Wheel_hub', 'Wheel_spokes', 'Wheel_king'], at: [-3.83, 1.5, 0], axis: [-1, .1, 0] },
        rudder: { nodes: ['Rudder', 'RudderStock'], at: [-3.93, .1, 0], axis: [.03, .18, 0] },
        windex: { nodes: ['Windex_arrow'], mast: 13.74, x: .08, angle: 34.377 },  // angle: from the bow as modelled
        car: { nodes: ['TravellerCar'] },
        furled: { nodes: ['Jib_furled'] },      // shown when the jib is rolled up
        cover: { nodes: ['BoomCover'] },        // shown when the main is down
        flag: { nodes: ['Ensign'], top: [-4.72, 2.35, -.66], foot: [-4.47, 1.2, -.62] }
    },

    view: {
        helm: [-4.3, 2, 1.2],                   // eye of the helmsman
        distance: 21, height: 5.6               // drone: distance, and the point it looks at
    },

    // the skipper on the tour, wind speeds in m/s
    skipper: {
        beat: [3.5, 12.5],                      // tacks to windward only in this wind
        bigSails: 8,                            // code 0 and gennaker up to this wind
        reef: [8, 12, 5],                       // first reef close-hauled, first reef from abeam and aft, more for the second
        downwind: [[4, 6, 8], [118, 138, 148]]  // apparent wind angle for best downwind VMG
    },

    polar                                       // speeds the panel compares with, optional
};
