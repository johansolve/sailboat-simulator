// The boat's track with the wind from the top
import { DEG, wrap } from './physics.js';

const STEP = .5, KEEP = 1200, JUMP = 30;       // seconds between points, points, metres
const $ = id => document.getElementById(id);

export class Track {
    constructor(boat, env) {
        Object.assign(this, { boat, env, time: 0, wait: 0 });
        this.clear();
    }

    clear() { this.points = []; }

    tick(dt) {
        this.time += dt;
        if (this.time < STEP) { return; }
        this.time = 0;
        const { n, e } = this.boat, p = this.points, last = p[p.length - 1];
        // she has been put somewhere else
        if (last && Math.hypot(n - last[0], e - last[1]) > JUMP) { this.clear(); }
        this.points.push([n, e]);
        if (this.points.length > KEEP) { this.points.shift(); }
    }

    draw(dt) {
        this.wait -= dt;
        if (this.wait > 0) { return; }
        this.wait = .1;
        const cs = Math.cos(this.env.twd), sn = Math.sin(this.env.twd), at = ([n, e]) => [-(n * sn) + e * cs, -(n * cs + e * sn)];
        const p = [...this.points, [this.boat.n, this.boat.e]].map(at), xs = p.map(q => q[0]), ys = p.map(q => q[1]);
        const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, size = Math.max(w, h, 60);
        const cx = x0 + w / 2, cy = y0 + h / 2, k = 104 / size, pt = q => `${((q[0] - cx) * k).toFixed(1)} ${((q[1] - cy) * k).toFixed(1)}`, me = pt(p[p.length - 1]);
        $('trackLine').setAttribute('d', 'M' + p.map(pt).join('L'));
        $('trackBoat').setAttribute('transform', `translate(${me}) rotate(${(wrap(this.boat.heading - this.env.twd) / DEG).toFixed(1)})`);
    }
}
