// Skipper for the tour: sails a course round all points of sail and picks the sails
import boatData from '#boat/boat.js';
import { DEG, HEADSAILS, interp, wrap } from './physics.js';

// legs as true wind angle to the next mark and length in metres at 7 m/s
const LEGS = [[0, 330], [82, 330], [152, 330], [180, 380], [-120, 330], [-60, 280]];
// too much sea or too little wind to tack: reaches and gybes only
const EASY = [[70, 330], [115, 330], [150, 330], [-150, 330], [-115, 330], [-70, 330], [-115, 330], [-150, 330], [150, 330], [115, 330]];
const { beat: [BEAT_MIN, BEAT_MAX], bigSails: BIG_SAIL_MAX, reef: [REEF_BEAT, REEF_FREE, REEF_MORE], downwind } = boatData.skipper;
const GIVE_UP = 420, DEEP = 157 * DEG;
const downwindAwa = tws => interp(tws, ...downwind) * DEG;
const MEAN_SAMPLES = 480;                       // 2 minutes at 4 Hz

export class Route {
    // act: turn(kind), pilot(mode), head(type), reef(index)
    constructor(boat, act) {
        this.boat = boat;
        this.act = act;
        this.on = false;
    }

    start(twd, tws) {
        Object.assign(this, { on: true, leg: -1, twd, tws, mode: '', wait: 0, sailWait: 0, clock: 0, easy: tws < BEAT_MIN || tws > BEAT_MAX, close: (tws < 4 ? 65 : 47) * DEG, head: this.boat.control.head, reef: null, u: Math.max(this.boat.u, 1) });
        this.settle(tws);
        this.lay();
    }

    // the user has set another wind: do not wait for the mean to catch up
    settle(tws) {
        this.set = tws;
        this.mean = tws;
        this.log = new Array(MEAN_SAMPLES).fill(tws);
        this.at = 0;
    }

    lay() {
        const k = Math.min(Math.max(this.tws / 7, .5), 1.3);
        let n = this.boat.n, e = this.boat.e;
        this.marks = (this.easy ? EASY : LEGS).map(([a, l]) => {
            const b = this.twd - a * DEG;
            n += Math.cos(b) * l * k;
            e += Math.sin(b) * l * k;
            return { n, e };
        });
        this.leg = -1;
        this.next();
    }

    next() {
        if (++this.leg === this.marks.length) {
            this.lay();
            return;
        }
        this.time = 0;
        this.from = { n: this.boat.n, e: this.boat.e };
        this.best = Infinity;
        this.mode = '';
    }

    // how to sail towards a mark at true wind angle m
    plan(m, was) {
        const a = Math.abs(m), h = 3 * DEG;
        if (a < this.close + 3 * DEG + (was === 'beat' ? h : -h)) { return 'beat'; }
        return a > DEEP + (was === 'run' ? -h : h) ? 'run' : 'reach';
    }

    // apparent wind angle to expect, positive degrees
    expect(mode, m) {
        if (mode === 'beat') { return 30; }
        if (mode === 'run') { return downwindAwa(this.mean) / DEG; }
        return Math.atan2(this.mean * Math.sin(Math.abs(m)), this.mean * Math.cos(m) + this.u) / DEG;
    }

    sails(awa) {
        const near = (type, x) => this.head === type ? x : 0;
        let head = 'jib', reef = 0;
        if (HEADSAILS.gennaker && awa > 120 - near('gennaker', 5) + near('code0', 3) && this.mean < BIG_SAIL_MAX + near('gennaker', 1)) {
            head = 'gennaker';
        } else if (HEADSAILS.code0 && awa > 50 - near('code0', 4) && awa < 126 && this.mean < BIG_SAIL_MAX + near('code0', 1)) {
            head = 'code0';
        }
        // full main for longer with the wind abeam or aft
        const limit = REEF_BEAT + (REEF_FREE - REEF_BEAT) * Math.min(Math.max((awa - 45) / 45, 0), 1);
        if (this.mean > limit - (this.reef >= 1 ? 1 : 0)) { reef = 1; }
        if (this.mean > limit + REEF_MORE - (this.reef >= 2 ? 1 : 0)) { reef = 2; }
        return { head, reef };
    }

    // set: wind speed chosen by the user
    step(dt, set) {
        const b = this.boat, f = b.filt;
        if (!this.on || !f) { return; }
        if (set !== this.set) { this.settle(set); }
        const k = 1 - Math.exp(-dt / 12);
        this.twd = wrap(this.twd + wrap(f.twd - this.twd) * k);
        this.tws += (f.tws - this.tws) * k;
        this.u += (Math.max(b.u, 1) - this.u) * k;
        this.time += dt;
        this.wait -= dt;
        this.sailWait -= dt;
        this.clock += dt;
        if (this.clock < .25) { return; }
        this.clock = 0;
        this.mean += (f.tws - this.log[this.at]) / MEAN_SAMPLES;
        this.log[this.at] = f.tws;
        this.at = (this.at + 1) % MEAN_SAMPLES;
        if (b.turn) {
            this.wait = Math.max(this.wait, 6);
            return;
        }
        // the wind has changed a lot: set a new course
        const h = this.easy ? 1.2 : 0;
        if (this.easy !== (this.mean < BEAT_MIN + h || this.mean > BEAT_MAX - h)) {
            this.easy = !this.easy;
            this.lay();
        }
        // close-hauled angle over ground, wide in light air
        if (this.mode === 'beat' && this.wait <= 0 && Math.abs(f.awa) < 50 * DEG) {
            const c = Math.min(Math.max(Math.abs(wrap(this.twd - b.out.cog)), 44 * DEG), 80 * DEG);
            this.close += (c - this.close) * .01;
        }
        let mark = this.marks[this.leg], dn = mark.n - b.n, de = mark.e - b.e, d = Math.hypot(dn, de);
        this.best = Math.min(this.best, d);
        // rounded when close, past the nearest point, or abeam
        const ln = mark.n - this.from.n, le = mark.e - this.from.e;
        if (d < 30 || this.best < 70 && d > this.best + 6 || d < 100 && dn * ln + de * le < 0 || this.time > GIVE_UP) {
            this.next();
            mark = this.marks[this.leg];
            dn = mark.n - b.n;
            de = mark.e - b.e;
            d = Math.hypot(dn, de);
        }
        this.dist = d;
        const bearing = Math.atan2(de, dn), m = wrap(this.twd - bearing);
        // no new plans on the last few lengths, the bearing swings too fast
        const near = d < 60 && this.mode;
        if (!near) { this.mode = this.plan(m, this.mode); }
        this.steer(m, bearing);
        this.trim(m, d, near);
    }

    steer(m, bearing) {
        const b = this.boat, twa = b.filt.twa, a = Math.abs(twa), high = Math.abs(b.filt.awa) < 48 * DEG, side = Math.sign(twa) || 1;
        // offset from the straight line to the mark, positive when further out on this side
        const mark = this.marks[this.leg], ln = mark.n - this.from.n, le = mark.e - this.from.e;
        const off = ((b.e - this.from.e) * ln - (b.n - this.from.n) * le) / Math.max(Math.hypot(ln, le), 1);
        if (this.mode === 'beat') {
            this.hold(side * (this.tws > 11 ? 32 : 30) * DEG);
            if (this.wait <= 0 && high && (side * m < -this.close - 3 * DEG || -side * off > 65 && side * m < 20 * DEG)) { this.turn('tack'); }
        } else if (this.mode === 'run') {
            this.hold(side * downwindAwa(this.tws));
            if (this.wait <= 0 && a > 120 * DEG && -side * off > 45 && side * m < 0) { this.turn('gybe'); }
        } else if (side === Math.sign(m)) {
            if (this.wait > 0) { return; }
            this.act.pilot('compass');
            b.control.target = wrap(bearing - wrap(b.out.cog - b.heading) * .8);
        } else if (a + Math.abs(m) < Math.PI && !this.easy) {
            this.hold(side * 32 * DEG);
            if (this.wait <= 0 && high) { this.turn('tack'); }
        } else {
            this.hold(side * downwindAwa(this.tws));
            if (this.wait <= 0 && a > 120 * DEG) { this.turn('gybe'); }
        }
    }

    hold(awa) {
        this.act.pilot('awa');
        this.boat.control.target = awa;
    }

    turn(kind) {
        this.act.turn(kind);
        this.wait = kind === 'tack' ? 25 : 20;
    }

    trim(m, d, near) {
        const awa = Math.abs(this.boat.filt.awa) / DEG;
        let want = this.sails(this.expect(this.mode, m));
        if (this.head === 'gennaker' && this.leg + 1 < this.marks.length && d < this.u * 12) {
            // get the gennaker down before heading up round the mark
            const p = this.marks[this.leg], q = this.marks[this.leg + 1], after = wrap(this.twd - Math.atan2(q.e - p.e, q.n - p.n));
            want = this.sails(this.expect(this.plan(after, ''), after));
        } else if (near) {
            return;
        }
        if (want.reef !== this.reef) {
            this.reef = want.reef;
            this.act.reef(want.reef);
        }
        // hoist the big sails only once the boat has borne away on the right tack
        const settled = this.mode !== 'reach' || Math.sign(this.boat.filt.twa) === Math.sign(m);
        const ready = want.head === 'jib' || settled && awa > (want.head === 'gennaker' ? 85 : 42);
        if (want.head !== this.head && this.sailWait <= 0 && ready) {
            this.head = want.head;
            this.sailWait = 15;
            this.act.head(want.head);
        }
    }
}
