import boatData from '#boat/boat.js';

// Sailing dynamics, the numbers of the boat are in boats/. Body frame: x forward, y starboard. Angles in radians unless named *Deg.
// Heel is positive to starboard, wind angles are positive from starboard.
export const DEG = Math.PI / 180;
export const KN = 1852 / 3600;
const RHO_A = 1.225, RHO_W = 1020, G = 9.81;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export const interp = (x, xs, ys) => {
    if (x <= xs[0]) { return ys[0]; }
    for (let i = 1; i < xs.length; i++) {
        if (x <= xs[i]) { return ys[i - 1] + (ys[i] - ys[i - 1]) * (x - xs[i - 1]) / (xs[i] - xs[i - 1]); }
    }
    return ys[ys.length - 1];
};
const approach = (x, target, step) => x + clamp(target - x, -step, step);

const { hull: H, keel: KEEL, rudder: RUDDER, crew: CREW, windage: WIND, main: MAIN, polar: POLAR } = boatData;
// heaving to: a boat without these numbers still does it, but forereaches more
const HOVE = { drag: 0, aft: 0, roll: 0, shelter: 0, ...boatData.hoveTo };
const MASS = H.mass, MX = MASS * 1.05, MY = MASS * 1.65, IZ = H.yawInertia, IX = H.rollInertia;
// damping was tuned on a 5.5 tonne boat
const SIZE = MASS / 5500, YAW = IZ / 57000, ROLL = IX / 17500;

export const RUDDER_MAX = 40 * DEG;     // with the wheel hard over
export const HEADSAILS = { none: { area: 0, cl: 0, ap: 15, d0: 0, d1: 0, tw0: 0, tw1: 0, x: 2.5, z: 5, chord: 1, shadow: 0, name: 'Inget' }, ...boatData.headsails };
// sails set deeper off the wind and stand a larger angle of attack
const attack = (sail, awa) => Array.isArray(sail.ap) ? interp(awa, ...sail.ap) : sail.ap;
// the boom stops at the shrouds, and is kept well inside them on a reach
export const BOOM_MAX = boatData.boom.max;
const boomTrim = awa => interp(awa, [60, 90, 120, 150], [24, 45, 65, BOOM_MAX]);
export const REEFS = MAIN.reefs;
export const mainWidth = v => interp(v, ...MAIN.width);
const mainArea = r => {
    let a = 0;
    for (let i = 0; i < 20; i++) { a += mainWidth(r + (1 - r) * (i + .5) / 20); }
    return a / 20 * (1 - r) * MAIN.luff * MAIN.roach;
};

export const boomLimit = (sheet, trav) => 1 + (BOOM_MAX - 1) * Math.pow(1 - sheet, 1.4) + 9 * trav;
export const headLimit = (type, sheet) => {
    const h = HEADSAILS[type];
    return h.d0 + (h.d1 - h.d0) * Math.pow(1 - sheet, 1.3);
};

// sheet that holds a sail at an angle between d0 and d1
const sheetAt = (d, d0, d1, p) => 1 - Math.pow(clamp((d - d0) / (d1 - d0), 0, 1), 1 / p);
// sheets for a well set jib and main at an apparent wind angle in degrees
export const trimFor = a => {
    const h = HEADSAILS.jib, free = a - 5 * smooth(100, 50, a) - attack(MAIN, a) - 4;
    return { headSheet: sheetAt(a - attack(h, a) - .4 * h.tw0, h.d0, h.d1, 1.3), mainSheet: sheetAt(a > 60 ? Math.min(free, boomTrim(a)) : free, 1, BOOM_MAX, 1.4) };
};

// the side of the belly: with the clew, but a jib held aback bellies to leeward
export const bellySide = (type, angle, awa) => Math.sign(type === 'jib' && angle * awa < 0 ? awa : angle);

function coefficients(aDeg, cl, ap, ar) {
    // full signed range; a soft sail collapses at small angles
    const a = Math.abs(aDeg), x = a / ap;
    const att = cl * Math.sin(Math.PI / 2 * Math.min(x, 1)) * smooth(.12, .55, x);
    const sep = smooth(1.15, 2.3, x);
    const s = Math.sin(a * DEG);
    return {
        cl: att * (1 - sep) + 1.12 * Math.sin(2 * a * DEG) * sep,
        cd: .03 + (1 - sep) * att * att / (Math.PI * ar) + sep * 1.32 * s * s + .06 * (1 - smooth(.2, .6, x)),
        luff: 1 - smooth(.25, .62, x),
        stall: smooth(1.3, 1.9, x)
    };
}

function foil(alpha, slope, stall) {
    const a = Math.abs(alpha), sep = smooth(stall, stall * 1.7, a);
    return Math.sign(alpha) * (slope * a * (1 - sep) + .95 * Math.sin(2 * a) * sep);
}

export class Boat {
    constructor() {
        this.control = {
            reef: 0, mainSheet: .9, traveller: 0, kicker: .5,
            head: 'jib', headSheet: .95, autoTrim: true,
            jibSide: 0,     // side the jib is sheeted to, 1 is starboard, 0 lets her shift it herself
            wheel: 0, pilot: 'awa', target: 30 * DEG
        };
        this.reset();
    }

    reset(heading = 0) {
        Object.assign(this, {
            n: 0, e: 0, heading, u: 2, v: 0, r: 0, heel: 0, p: 0,
            z: 0, vz: 0, pitch: 0, q: 0, rudder: 0, trim: 0,
            boom: 0, headAngle: 0, pass: 1, passTo: 1, wide: 0, reefPos: this.control.reef, headType: this.control.head, headSet: this.control.head === 'none' ? 0 : 1,
            integ: 0, turn: 0, prep: 0, time: 0, slam: 0, slick: 0
        });
        this.out = {
            aws: 0, awa: 0, tws: 0, twa: 0, twd: 0, mainLuff: 0, headLuff: 0, mainStall: 0, headStall: 0, mainAlpha: 0, headAlpha: 0,
            leeway: 0, vmg: 0, sog: 0, cog: 0, drive: 0, side: 0
        };
        this.filt = null;
    }

    startTurn(kind) {
        // tack or gybe onto the mirrored angle
        const c = this.control, f = this.filt || this.out;
        const twa = f.twa;
        c.jibSide = 0;
        const want = kind === 'tack' ? clamp(Math.abs(twa), 38 * DEG, 60 * DEG) : clamp(Math.abs(twa), 125 * DEG, 160 * DEG);
        this.turn = kind === 'tack' ? Math.sign(twa) : -Math.sign(twa);
        this.prep = kind === 'tack' && this.u < 1.8 ? 14 : 0;
        this.damp = kind === 'tack' ? 4 : 1.5;
        if (c.pilot === 'awa') {
            const a = kind === 'tack' ? clamp(Math.abs(c.target), 24 * DEG, 50 * DEG) : clamp(Math.abs(c.target), 100 * DEG, 160 * DEG);
            c.target = -Math.sign(twa) * a;
        } else if (c.pilot === 'twa') {
            c.target = -Math.sign(twa) * want;
        } else {
            c.pilot = 'compass';
            c.target = wrap(f.twd + Math.sign(twa) * want);
        }
    }

    pilot(dt) {
        const c = this.control, f = this.filt;
        if (c.pilot === 'manual') {
            this.turn = 0;
            // a balanced boat: with the wheel amidships a hidden trim takes the helm load and she keeps her course
            const centred = clamp(1 - Math.abs(c.wheel) * RUDDER_MAX / (2 * DEG), 0, 1) * clamp(this.u - .5, 0, 1), hold = -this.r * centred;
            this.trim = clamp(this.trim + hold * 1.5 * dt, -10 * DEG, 10 * DEG);
            this.integ = this.trim;
            this.rudder = approach(this.rudder, clamp(c.wheel, -1, 1) * RUDDER_MAX + this.trim + hold, 110 * DEG * dt);
            return;
        }
        // positive error: turn to starboard
        let err = c.pilot === 'compass' ? wrap(c.target - this.heading) : wrap((c.pilot === 'awa' ? f.awa : f.twa) - c.target);
        if (c.pilot !== 'compass' && !this.turn && Math.abs(c.target) < 60 * DEG) {
            // keep steerage way: bear off for speed like a helmsman does in a seaway
            err -= Math.sign(c.target) * (12 * smooth(2.5, 1.8, f.u) + 18 * smooth(1.8, .8, f.u)) * DEG;
        }
        if (this.turn && this.prep > 0) {
            // too slow to carry through the wind: foot off for speed first
            this.prep = this.u > 1.9 ? 0 : this.prep - dt;
            err = f.awa - this.turn * 46 * DEG;
        } else if (this.turn) {
            if (Math.abs(err) < 14 * DEG) {
                this.turn = 0;
            } else if (Math.sign(err) !== this.turn) {
                err = this.turn * 55 * DEG;
            }
        }
        if (!this.turn && Math.abs(err) < 20 * DEG) {
            this.integ = clamp(this.integ + err * dt * .10, -10 * DEG, 10 * DEG);
        }
        const speed = clamp(3 / Math.max(this.u, 1), .7, 2.2);
        const lim = (this.turn ? 32 : 30) * DEG;
        let cmd = clamp((err * .95 - this.r * (this.turn ? this.damp : 1.5)) * speed + this.integ, -lim, lim);
        if (this.u < -.15) { cmd = -Math.sign(err) * 30 * DEG; }
        this.rudder = approach(this.rudder, cmd, (this.turn ? 24 : 16) * DEG * dt);
        this.trim = this.integ;
        c.wheel = (this.rudder - this.trim) / RUDDER_MAX;
    }

    autoTrim(dt) {
        const c = this.control, f = this.filt, a = Math.abs(f.awa) / DEG;
        const h = HEADSAILS[c.head];
        const over = clamp((Math.abs(f.heel) / DEG - 21) / 9, 0, 1);
        c.jibSide = 0;
        if (c.head !== 'none') {
            const want = a - attack(h, a) - .4 * h.tw0 - (this.turn && this.prep <= 0 ? 8 : 0);
            c.headSheet = approach(c.headSheet, sheetAt(want, h.d0, h.d1, 1.3), .25 * dt);
        }
        const wash = f.wash / DEG;
        // ease the main to let the bow fall off when steerage way is lost
        const slow = this.turn ? 0 : smooth(1.7, .9, f.u) * smooth(58, 45, a);
        const free = a - wash - attack(MAIN, a) * (1 - .35 * over) * (1 - slow) - 4 + 12 * slow, wantM = a > 60 ? Math.min(free, boomTrim(a)) : free;
        // upwind: play the traveller first, then the sheet
        c.traveller = approach(c.traveller, clamp(over * 1.1 - (1 - over) * .15, -1, 1) * smooth(75, 45, a), .3 * dt);
        c.mainSheet = approach(c.mainSheet, sheetAt(wantM - 9 * c.traveller, 1, BOOM_MAX, 1.4), .25 * dt);
        c.kicker = approach(c.kicker, a > 60 ? .8 : .5, .2 * dt);
    }

    sails(dt, beta, aws) {
        const c = this.control, o = this.out;
        // booms weathervane until the sheet comes tight
        const swing = (angle, limit, rate, hyst, back = 0) => {
            let b = beta;
            if (this.turn && Math.abs(b) > 165 * DEG) {
                b = this.turn * Math.abs(b);        // gybing on purpose: no swinging back when she rolls
            } else if (Math.abs(b) > Math.PI - hyst && Math.sign(b) !== Math.sign(angle) && angle !== 0) {
                b = Math.sign(angle) * Math.PI;     // by the lee, not yet gybed
            }
            if (Math.abs(b) < back && Math.sign(b) !== Math.sign(angle)) { return angle; }   // backed until the bow is through
            const t = Math.sign(b) * Math.min(Math.abs(b), Math.max(limit, 0) * DEG);
            const slow = Math.sign(t) !== Math.sign(angle) ? 1 : .8;
            return approach(angle, t, rate * slow * (.35 + aws * .10) * dt);
        };
        this.boom = swing(this.boom, boomLimit(c.mainSheet, c.traveller), 1.15, 13 * DEG);
        this.reefPos = approach(this.reefPos, c.reef, dt * .16);
        if (this.headType !== c.head) {
            this.headSet = approach(this.headSet, 0, dt * .3);
            if (this.headSet === 0) { this.headType = c.head; }
        } else {
            // the code 0 is rolled up while the stern goes through the wind, a thin roll stays aloft
            const s = Math.sign(beta), roll = this.headType === 'code0' && Math.abs(beta) > 100 * DEG && (s === -this.turn || s === -Math.sign(this.headAngle));
            this.headSet = approach(this.headSet, c.head === 'none' ? 0 : roll ? .05 : 1, dt * (roll ? .45 : .25));
        }
        const h = HEADSAILS[this.headType];
        if (this.headType === 'gennaker') {
            // inside gybe: the clew is pulled across between the luff and the forestay, pass runs from -1 to 1
            const aft = Math.abs(beta) / DEG, now = Math.sign(this.pass);
            this.passTo = this.turn && aft > 165 ? this.turn : aft > 172 ? this.passTo || now : Math.sign(beta) || now;
            this.pass = approach(this.pass, this.passTo, .4 * dt);
            this.wide = approach(this.wide, Math.min(aft, headLimit('gennaker', c.headSheet)) * DEG, .64 * (.35 + aws * .10) * dt);
            this.headAngle = this.wide * Math.sin(this.pass * Math.PI / 2);
        } else if (this.headType === 'jib' && c.jibSide) {
            // one sheet, on a side chosen by hand: hard in it holds the clew there even against the wind, let go the sail streams off
            const a = -c.jibSide, hi = headLimit('jib', c.headSheet) + 90 * (1 - smooth(0, .12, c.headSheet)), lo = h.d0 - (h.d0 + hi) * Math.pow(1 - c.headSheet, .8);
            const b = Math.abs(beta) > 170 * DEG ? Math.abs(beta) : a * beta;
            this.headAngle = approach(this.headAngle, a * clamp(b, lo * DEG, hi * DEG), 1.3 * (.35 + aws * .10) * dt);
            this.pass = this.passTo = Math.sign(this.headAngle) || 1;
            this.wide = Math.abs(this.headAngle);
        } else {
            this.headAngle = swing(this.headAngle, headLimit(this.headType, c.headSheet), 1.3, 8 * DEG, this.headType === 'jib' && this.turn ? 11 * DEG : 0);
            this.pass = this.passTo = Math.sign(this.headAngle) || 1;
            this.wide = Math.abs(this.headAngle);
        }

        const q = .5 * RHO_A * aws * aws, ab = Math.abs(beta) / DEG;
        const lx = Math.sin(beta), ly = -Math.cos(beta), dx = -Math.cos(beta), dy = -Math.sin(beta);
        const f = { x: 0, y: 0, k: 0, n: 0 };
        const add = (area, k, sgn, cex, cey, cez) => {
            const X = q * area * (k.cl * sgn * lx + k.cd * dx), Y = q * area * (k.cl * sgn * ly + k.cd * dy) * Math.cos(this.heel);
            f.x += X;
            f.y += Y;
            f.k += Y / Math.max(Math.cos(this.heel), .2) * cez;
            f.n += cex * Y - (cey + cez * Math.sin(this.heel)) * X;
        };
        this.headTwist = h.tw0 + (h.tw1 - h.tw0) * (1 - c.headSheet);
        let wash = 0;
        if (h.area && this.headSet > .02) {
            const side = Math.sign(this.headAngle || beta);
            const alpha = side * Math.max(side * wrap(beta - this.headAngle - side * .4 * this.headTwist * DEG), side * beta < 0 ? -90 * DEG : 0);
            const ap = attack(h, ab), k = coefficients(alpha / DEG, h.cl, ap, 5);
            const shade = 1 - h.shadow * smooth(h.shade, h.shade + 40, ab) * (this.reefPos < .9 ? 1 : 0);
            // a short-footed jib sheeted to its inboard track twists open on a reach
            const reach = this.headType === 'jib' ? 1 - .3 * smooth(28, 60, ab) : 1;
            const area = h.area * this.headSet * shade * reach * (.3 + .7 * Math.abs(Math.sin(this.pass * Math.PI / 2)));
            add(area, k, Math.sign(alpha), h.x - .4 * h.chord * Math.cos(this.headAngle), -.4 * h.chord * Math.sin(this.headAngle), h.z);
            wash = 4.2 * DEG * k.cl * this.headSet * Math.sqrt(h.area / HEADSAILS.jib.area) * smooth(100, 50, ab);
            o.headLuff = k.luff;
            o.headStall = k.stall * smooth(120, 80, ab);
            o.headAlpha = alpha * side / DEG / ap;
        }
        o.wash = wash;
        this.mainTwist = 6 + (4 + 26 * (1 - c.mainSheet)) * (1 - .75 * c.kicker);
        const am = mainArea(this.reefPos);
        if (this.reefPos < .97) {
            const side = Math.sign(this.boom || beta);
            const alpha = side * Math.max(side * wrap(beta - side * wash - this.boom - side * .42 * this.mainTwist * DEG), side * beta < 0 && Math.abs(beta) < 2 ? -90 * DEG : 0);
            const k = coefficients(alpha / DEG, MAIN.cl, attack(MAIN, ab), 5);
            const cez = MAIN.z + (1 - this.reefPos) * MAIN.luff * (.37 - .0025 * (this.mainTwist - 8));
            add(am, k, Math.sign(alpha), MAIN.x - MAIN.arm * Math.cos(this.boom), -MAIN.arm * Math.sin(this.boom), cez);
            o.mainLuff = k.luff;
            o.mainStall = k.stall * smooth(120, 80, ab);
            o.mainAlpha = alpha * side / DEG / attack(MAIN, ab);
        }
        // hull, mast and rigging windage
        add(1, { cl: 0, cd: WIND.front + WIND.side * Math.abs(Math.sin(beta)) }, 1, WIND.x, 0, WIND.z);
        return f;
    }

    step(dt, env) {
        const o = this.out;
        this.time += dt;
        const ch = Math.cos(this.heading), sh = Math.sin(this.heading);
        const w = env.wind(this.n, this.e);
        const th = w.dir - this.heading;
        const zAero = boatData.sailCentre, shear = .945;
        const wx = -w.speed * Math.cos(th), wy = -w.speed * Math.sin(th);
        // instrument values at the masthead, without the roll motion
        const ax = wx * 1.0 - this.u, ay = wy - this.v;
        o.tws = w.speed;
        o.twd = wrap(w.dir);
        o.twa = wrap(th);
        o.aws = Math.hypot(ax, ay);
        o.awa = Math.atan2(-ay, -ax);
        const fx = wx * shear - this.u, fy = (wy * shear - this.v - this.p * zAero) * Math.cos(this.heel);
        const beta = Math.atan2(-fy, -fx), aws = Math.hypot(fx, fy);
        if (!this.filt) { this.filt = { twa: o.twa, awa: o.awa, twd: o.twd, tws: o.tws, aws: o.aws, heel: 0, wash: 0, u: this.u }; }
        const k = 1 - Math.exp(-dt / 1.1), ft = this.filt;
        for (const a of ['twa', 'awa', 'twd']) { ft[a] = wrap(ft[a] + wrap(o[a] - ft[a]) * k); }
        for (const [a, x] of [['tws', o.tws], ['aws', o.aws], ['heel', this.heel], ['wash', o.wash || 0], ['u', this.u]]) { ft[a] += (x - ft[a]) * k; }
        this.pilot(dt);
        if (this.control.autoTrim) { this.autoTrim(dt); }

        const s = this.sails(dt, beta, aws);
        o.drive = s.x;
        o.side = s.y;

        // sea surface under the hull
        // drifting sideways the keel and the rudder leave smooth water to windward, and the seas lose their force in it
        const adrift = smooth(25, 45, Math.abs(o.leeway) / DEG) * smooth(.15, .4, Math.abs(this.v));
        this.slick += (adrift - this.slick) * (1 - Math.exp(-dt / (adrift > this.slick ? 9 : 4)));
        const calm = 1 - HOVE.shelter * this.slick;
        const [L, B] = H.footprint, pt = (x, y) => calm * env.height(this.n + ch * x - sh * y, this.e + sh * x + ch * y);
        const fp = pt(L, -B * .6), fs = pt(L, B * .6), ap = pt(-L, -B), as = pt(-L, B), mid = pt(0, 0);
        const bow = (fp + fs) / 2, stern = (ap + as) / 2;
        const slopeX = (bow - stern) / (2 * L), slopeY = ((fp - fs) / (1.2 * B) + (ap - as) / (2 * B)) / 2;
        const hs = env.hs || 0;

        // hull
        const V = Math.hypot(this.u, this.v), q = .5 * RHO_W * V * V, heelDeg = Math.abs(this.heel) / DEG;
        const fn = Math.abs(this.u) / Math.sqrt(G * H.lwl);
        const re = Math.max(Math.abs(this.u) * .72 * H.lwl / 1.2e-6, 1e5), cf = .075 / Math.pow(Math.log10(re) - 2, 2);
        const wet = H.wetted * (1 - .0025 * Math.min(heelDeg, 30));
        let X = -Math.sign(this.u) * (.5 * RHO_W * this.u * this.u * wet * cf * 1.12 + MASS * G * interp(fn, ...H.resistance) * (1 + .22 * Math.pow(heelDeg / 25, 2)));
        X -= Math.sign(this.u) * 120 * SIZE * hs * hs * smooth(110, 40, Math.abs(o.twa) / DEG) * Math.min(Math.abs(this.u) / 3, 1);
        const lam = Math.atan2(this.v, Math.abs(this.u) + .05);
        const cphi = Math.cos(this.heel);
        const Yk = -q * KEEL.area * foil(lam, KEEL.slope, 15 * DEG) * cphi * cphi;
        const vr = this.v + this.r * RUDDER.x, ur = this.u * .95;
        const qr = .5 * RHO_W * (ur * ur + vr * vr);
        const vent = 1 - .55 * smooth(26, 44, heelDeg);
        const ar = this.rudder * Math.sign(ur || 1) + Math.atan2(vr, Math.abs(ur) + .05);
        // stalled it still drags against the flow, sideways too
        const sr = ur / Math.hypot(ur, vr, .05), stalled = qr * RUDDER.area * 1.0 * Math.pow(Math.sin(ar), 2) * smooth(14 * DEG, 30 * DEG, Math.abs(ar));
        const Yr = -(qr * RUDDER.area * foil(ar, RUDDER.slope, 21 * DEG) + stalled * vr / Math.hypot(ur, vr, .05)) * cphi * vent;
        // induced and stall drag, against the flow: a hull that only slides sideways is not held fore and aft
        const su = this.u / Math.hypot(V, .05);
        X -= su * Yk * Yk / (Math.max(q, 40) * Math.PI * KEEL.aspect) + su * q * KEEL.area * 1.1 * Math.pow(Math.sin(lam), 2) * smooth(10 * DEG, 25 * DEG, Math.abs(lam));
        X -= sr * (Yr * Yr / (Math.max(qr, 40) * Math.PI * RUDDER.aspect) + stalled);
        // hove to, jib aback and helm to windward: the stalled fins stop her way. Ends as soon as the helm is eased
        const hove = smooth(18 * DEG, 32 * DEG, this.rudder * Math.sign(o.twa)) * smooth(-.3, -1, o.headAlpha) * this.headSet;
        X -= Math.tanh((this.u + HOVE.aft * Math.abs(this.v)) / .1) * hove * HOVE.drag * q * KEEL.area * Math.pow(Math.sin(lam), 2) * smooth(15 * DEG, 30 * DEG, Math.abs(lam));
        const Y = Yk + Yr - .5 * RHO_W * H.lateral * this.v * Math.abs(this.v) * .9;
        const N = Yk * KEEL.x + Yr * RUDDER.x - YAW * ((5000 + 3500 * Math.abs(this.u)) * this.r + 50000 * this.r * Math.abs(this.r))
            - .22 * (MY - MX) * this.u * this.v
            + MASS * G * .16 * (((fp - fs) / (1.2 * B) - (ap - as) / (2 * B)));

        X += s.x - MASS * G * clamp(slopeX, -.3, .3) * .62;
        // in an ordinary turn the sideways added mass does not slow her, and a tack keeps about half the speed as logged on the boat
        const turning = MASS + (MY - MASS) * smooth(12 * DEG, 30 * DEG, Math.abs(lam));
        const du = (X + turning * this.v * this.r) / MX, dv = (Y + s.y - MX * this.u * this.r) / MY;
        this.u += du * dt;
        this.v += dv * dt;
        this.r += (N + s.n) / IZ * dt;

        // roll: gz relative to the wave slope, crew on the rail
        const rel = this.heel - clamp(slopeY, -.6, .6) * .6;
        const gz = Math.sign(rel) * interp(Math.abs(rel) / DEG, ...H.gz);
        const crew = -CREW.mass * G * CREW.arm * Math.tanh(this.filt.heel / (5 * DEG)) * cphi;
        const K = s.k - (Yk + Yr) * KEEL.depth - MASS * G * gz + crew - ROLL * ((5200 + 2600 * Math.abs(this.u)) * this.p + 9000 * this.p * Math.abs(this.p));
        this.p += (K - HOVE.roll * this.slick * this.p) / IX * dt;
        this.heel += this.p * dt;
        this.heading = wrap(this.heading + this.r * cphi * dt);

        // heave and pitch follow the surface like damped springs
        const mean = (bow + stern + mid) / 3, wz = 4.6, wp = 4.3;
        this.vz += (wz * wz * (mean - this.z) - 2 * .45 * wz * this.vz) * dt;
        this.z += this.vz * dt;
        const pt0 = Math.atan(slopeX) - s.x * 6 / (MASS * G * 11) + .05 * smooth(.38, .55, fn);
        this.q += (wp * wp * (pt0 - this.pitch) - 2 * .38 * wp * this.q) * dt;
        this.pitch += this.q * dt;
        // bow immersion rate, drives the spray
        const bz = this.z + L * 1.35 * Math.sin(this.pitch), rate = (bow - bz - (this.bowGap || 0)) / dt;
        this.bowGap = bow - bz;
        this.slam = Math.max(this.slam - dt * 2.5, clamp((rate - .55) * .8, 0, 1) * smooth(1.5, 3, this.u));

        const vn = this.u * ch - this.v * cphi * sh, ve = this.u * sh + this.v * cphi * ch;
        this.n += vn * dt;
        this.e += ve * dt;
        o.sog = Math.hypot(vn, ve);
        o.cog = Math.atan2(ve, vn);
        o.leeway = lam;
        o.vmg = this.u * Math.cos(o.twa);
    }
}

// boat speed in knots to compare with, 0 when the boat has no polar
export function polar(twsKn, twaDeg) {
    if (!POLAR) { return 0; }
    const { tws, twa, speed } = POLAR, v = speed.map(row => interp(Math.abs(twaDeg), twa, row));
    return interp(twsKn, tws, v) * Math.min(twsKn / tws[0], 1);
}
