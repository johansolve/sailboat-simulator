// Camera director for the tour: short takes that rest, sweep with a soft start and stop, and rest again
import boatData from '#boat/boat.js';
import { DEG } from './physics.js';

const rand = (a, b) => a + Math.random() * (b - a);
const sign = () => Math.random() < .5 ? -1 : 1;
const SIZE = boatData.view.distance / 21;      // distances below suit a 33 foot boat
const TAKES = ['orbit', 'helm', 'far', 'orbit', 'helm', 'high'];

export class Tour {
    constructor(cam) {
        this.cam = cam;
        this.moves = [];
        this.index = 0;
    }

    // first take carries on from where the drone is
    start() {
        this.index = 0;
        this.cam.zoom = 1;
        this.queue(this.orbit());
    }

    // the viewer took hold of the camera: stay there for a while
    hold() {
        this.queue([[6]]);
    }

    // a move is [seconds, changes]
    queue(moves) {
        this.moves = moves;
        this.move = null;
    }

    orbit() {
        const s = sign();
        return [[3], [6.5, { az: s * rand(170, 240) * DEG, el: rand(.02, .07) }], [1.2], [3.5, { az: -s * rand(90, 135) * DEG, el: -rand(.01, .05) }], [rand(6, 9)]];
    }

    // sets the camera for the next take
    cut(side) {
        const c = this.cam, take = TAKES[++this.index % TAKES.length], s = sign();
        c.view = take === 'helm' ? 'helm' : 'drone';
        Object.assign(c, { pos: null, side: null, yaw: 0, tilt: 0, az: s * rand(25, 155) * DEG, el: rand(.08, .15), dist: rand(20, 26) * SIZE * c.zoom });
        if (take === 'helm') {
            this.queue([[3], [2.5, { yaw: side * 1.15 }], [.8], [3.5, { yaw: -side * 1.95, tilt: .1 }], [.6], [2.2, { yaw: side * .8, tilt: -.1 }], [rand(6, 9)]]);
        } else if (take === 'far') {
            c.dist = rand(55, 80) * SIZE * c.zoom;
            this.queue([[2.5], [8, { az: s * rand(70, 130) * DEG, dist: rand(21, 26) * SIZE * c.zoom - c.dist }], [1.5], [4, { az: -s * rand(60, 100) * DEG }], [rand(5, 7)]]);
        } else if (take === 'high') {
            this.queue([[2.5], [6.5, { az: s * rand(80, 140) * DEG, el: rand(.8, 1), dist: 5 * SIZE * c.zoom }], [3], [5.5, { az: s * rand(50, 90) * DEG, el: -rand(.65, .75), dist: -5 * SIZE * c.zoom }], [rand(4, 6)]]);
        } else {
            this.queue(this.orbit());
        }
    }

    // still: finish the move but start nothing new; returns true when it is time to cut
    step(dt, still) {
        if (!this.move) {
            if (!this.moves.length) { return !still; }
            if (still) { return false; }
            const [time, by = {}] = this.moves.shift();
            this.move = { time, by, t: 0, e: 0 };
        }
        const m = this.move;
        m.t = Math.min(m.t + dt, m.time);
        const x = m.t / m.time, e = x * x * (3 - 2 * x);
        for (const k in m.by) { this.cam[k] += m.by[k] * (e - m.e); }
        m.e = e;
        if (x === 1) { this.move = null; }
        return false;
    }
}
