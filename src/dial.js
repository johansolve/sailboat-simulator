// The simple wind picture for the course: bow up, the wind round the boat, the sector where it must not be, and the wheel round it all
import { DEG, RUDDER_MAX, bellySide, wrap } from './physics.js';
import { tr } from './i18n.js';

export const NO_GO = 40, WHEEL_TURN = .7 * 360, TILLER = 45;      // degrees of wheel, and sideways pull of the tiller, to full rudder
// a chord from the tack with its belly to leeward
export const sailPath = (y, len, a, w, side = Math.sign(a)) => {
    const s = Math.sin(a), k = Math.cos(a), at = (l, b) => `${(-s * l - k * b).toFixed(1)} ${(y + k * l - s * b).toFixed(1)}`;
    return `M${at(0, 0)}Q${at(len * .45, side * w)} ${at(len, 0)}`;
};
const x = Math.sin(NO_GO * DEG), y = -Math.cos(NO_GO * DEG);
export const noGoPath = r => `M0 0L${(-x * r).toFixed(1)} ${(y * r).toFixed(1)}A${r} ${r} 0 0 1 ${(x * r).toFixed(1)} ${(y * r).toFixed(1)}z`;

const POINTS = [[NO_GO - 5, 'I vindögat'], [68, 'Bidevind'], [108, 'Halvvind'], [163, 'Slör'], [181, 'Läns']];
export const pointOfSail = twa => POINTS.find(([to]) => Math.abs(twa) / DEG < to)[1];
// with the wind from starboard she is on starboard tack; head to wind on neither
export const tackSide = twa => Math.abs(twa) / DEG < NO_GO - 5 ? '' : twa < 0 ? 'port' : 'stbd';
export const TACKS = { port: 'babords halsar', stbd: 'styrbords halsar', '': '' };

// names along the edge, those on the lower half turned to be read from inside
const NAMES = [[0, 'Vindögat'], ...[[54, 'Bidevind'], [88, 'Halvvind'], [135, 'Slör']].flatMap(([a, n]) => [[a, n], [-a, n]]), [180, 'Läns']];
const names = () => NAMES.map(([a, n], i) => {
    const low = Math.abs(a) > 95, r = low ? 130.5 : 122.5, at = d => `${(r * Math.sin((a + d) * DEG)).toFixed(1)} ${(-r * Math.cos((a + d) * DEG)).toFixed(1)}`, d = low ? 40 : -40;
    return `<path id="edge${i}" d="M${at(d)}A${r} ${r} 0 0 ${low ? 0 : 1} ${at(-d)}"/><text><textPath href="#edge${i}" startOffset="50%">${tr(n)}</textPath></text>`;
}).join('');

// the wheel let go, degrees per second: the flow trails the blade back to 0. Half the forces make it twice as heavy
export const FEEL = { momentum: .2, friction: 10, water: 50 };
export const coast = (w, wheel, u, dt, { momentum, friction, water }, force = 1) => {
    const off = wheel * RUDDER_MAX / DEG, push = -Math.min(Math.max(off, -15), 15) * water * .9 * (u / 3) ** 2 * force;
    // dry friction fades close to the resting place, or the wheel would stop short of it
    const drag = friction * 10 * Math.min(Math.abs(off) / 6, 1) * dt * force;
    w = (w + push * dt) * Math.exp(-dt / Math.max(momentum, .01));
    return w - Math.min(Math.max(w, -drag), drag);
};
// speed of the hand over its last moments, none if it had stopped; log of [ms, degrees]
export const thrown = (log, now) => {
    const l = log.filter(([t]) => now - t < 90);
    return l.length > 1 ? Math.min(Math.max(l.reduce((s, [, d]) => s + d, 0) / Math.max((now - l[0][0]) / 1000, .02), -900), 900) : 0;
};

export class Dial {
    // turn(v) gets the new wheel position, free() tells if it may be turned
    constructor(svg, turn, free) {
        svg.innerHTML = `<g class="wheel"><circle r="145" class="rim"/><path class="king" d="M-12-144.500A145 145 0 0 1 12-144.500"/></g><circle r="118" class="sea"/><path class="edge port" d="M0-118A118 118 0 0 0 0 118"/><path class="edge stbd" d="M0-118A118 118 0 0 1 0 118"/><path class="nogo" d="${noGoPath(118)}"/><g class="names">${names()}</g>
            <path class="hull" d="M0-62C15-38 21-12 20 14C19 32 17 42 14 50H-14C-17 42-19 32-20 14C-21-12-15-38 0-62z"/>
            <path class="sail"/><path class="sail"/>
            <g class="wind"><path d="M0-72L13-116H-13z"/></g>
            <g class="helm"><path class="blade" d="M0 0V19"/><path class="tiller" d="M0 0V-44"/><path class="grab" d="M0-10V-50"/></g>`;
        const q = s => svg.querySelector(s);
        [this.main, this.jib] = svg.querySelectorAll('.sail');
        Object.assign(this, { wind: q('.wind'), helm: q('.helm'), wheel: q('.wheel') });
        let hand = null;
        this.held = () => !!hand;
        this.w = 0;
        const at = e => {
            const r = svg.getBoundingClientRect();
            return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
        };
        svg.addEventListener('pointerdown', e => {
            if (!free() || hand) { return; }
            hand = { id: e.pointerId, a: at(e), x: e.clientX, tiller: !!e.target.closest('.helm'), log: [] };
            this.w = 0;
            svg.setPointerCapture(e.pointerId);
        });
        svg.addEventListener('pointermove', e => {
            if (!hand || hand.id !== e.pointerId) { return; }
            const a = at(e), d = wrap(a - hand.a) / DEG, dx = (e.clientX - hand.x) * 320 / svg.getBoundingClientRect().width;
            hand.a = a;
            hand.x = e.clientX;
            // the tiller goes the other way
            const v = hand.tiller ? -dx / TILLER : d / WHEEL_TURN;
            hand.log.push([e.timeStamp, v * WHEEL_TURN]);
            turn(v);
        });
        for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) { svg.addEventListener(n, e => { if (hand && hand.id === e.pointerId) {
            this.w = thrown(hand.log, e.timeStamp);
            hand = null;
        } }); }
    }

    // nobody holds the wheel
    roll(boat, dt) {
        const c = boat.control, old = Math.abs(c.wheel);
        this.w = coast(this.w, c.wheel, boat.u, dt, FEEL, .5);
        c.wheel = Math.min(Math.max(c.wheel + this.w * dt / WHEEL_TURN, -1), 1);
        if (Math.abs(c.wheel) === 1 && old < 1) { this.w *= -.2; }
    }

    draw(boat, flap) {
        const c = boat.control, turn = `rotate(${(boat.filt.twa / DEG).toFixed(1)})`;
        this.wind.setAttribute('transform', turn);
        this.wheel.setAttribute('transform', `rotate(${(c.wheel * WHEEL_TURN).toFixed(1)})`);
        this.helm.setAttribute('transform', `translate(0 50) rotate(${(-c.wheel * RUDDER_MAX / DEG).toFixed(1)})`);
        // a luffing sail shakes
        this.main.setAttribute('d', sailPath(-14, 56, boat.boom + flap * boat.out.mainLuff * .12, 8));
        this.jib.setAttribute('d', sailPath(-58, 42, boat.headAngle + flap * boat.out.headLuff * .2, 7, bellySide('jib', boat.headAngle, boat.filt.awa)));
    }
}
