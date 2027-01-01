// Thin wavy arrows just above the water that drift with the true wind, for the course
import * as THREE from 'three';

const ALONG = 28, ACROSS = 16, REACH = 110, LENGTH = 10, LIFT = .7, DRIFT = .3, MAX = 90;
const S = 20, WAVES = 1.6, SWING = .32, HEAD = [1.2, .36];       // points along the shaft, wave on it, length and half width of the head
const VERTS = 2 * S + 3, clamp = (x, a, b) => Math.min(Math.max(x, a), b);

export class Arrows {
    constructor(ocean, wind) {
        Object.assign(this, { ocean, wind, off: 0, shown: 0, time: 0, side: new THREE.Vector3(), axis: new THREE.Vector3(), eye: new THREE.Vector3() });
        const index = [], rgb = new THREE.Color('#4fb4ff'), g = new THREE.BufferGeometry();
        for (let i = 0; i < MAX; i++) {
            const o = i * VERTS;
            for (let j = 0; j < S - 1; j++) {
                const v = o + 2 * j;
                index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
            }
            index.push(o + 2 * S, o + 2 * S + 1, o + 2 * S + 2);
        }
        this.pos = new Float32Array(MAX * VERTS * 3);
        this.col = new Float32Array(MAX * VERTS * 4);
        for (let i = 0; i < MAX * VERTS; i++) { rgb.toArray(this.col, 4 * i); }
        g.setIndex(index);
        g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
        g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
        this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        this.mesh.frustumCulled = this.mesh.visible = false;
    }

    update(dt, on, boat, cam) {
        this.shown = clamp(this.shown + (on ? dt : -dt) / .8, 0, 1);
        this.mesh.visible = this.shown > 0;
        if (!this.shown) { return; }
        const { dir, speed } = this.wind, dn = -Math.cos(dir), de = -Math.sin(dir);
        this.time += dt;
        this.off = (this.off + speed * DRIFT * dt) % ALONG;
        // a lattice fixed in the water but for the drift, every other file half a step behind
        const a0 = boat.n * dn + boat.e * de - this.off, c0 = boat.e * dn - boat.n * de, J = Math.round(c0 / ACROSS), R = Math.ceil(REACH / ACROSS);
        let k = 0;
        for (let j = J - R; j <= J + R; j++) {
            const lag = j % 2 ? ALONG / 2 : 0, c = j * ACROSS, I = Math.round((a0 - lag) / ALONG);
            for (let i = I - 4; i <= I + 4 && k < MAX; i++) {
                const a = i * ALONG + lag + this.off, n = a * dn - c * de, e = a * de + c * dn, d = Math.hypot(n - boat.n, e - boat.e);
                if (d < REACH) { this.lay(k++, n, e, cam, j, this.shown * clamp((REACH - d) / 30, 0, 1) * clamp((d - 11) / 4, 0, 1)); }
            }
        }
        const g = this.mesh.geometry;
        g.setDrawRange(0, k * (6 * S - 3));
        g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = true;
    }

    // longer in a gust; the line turns its flat side to the camera, so that it is as thin from every angle
    lay(k, n, e, cam, seed, alpha) {
        const w = this.wind.at(n, e), len = LENGTH * clamp(w.speed / this.wind.speed, .7, 1.4), x = -Math.cos(w.dir), z = -Math.sin(w.dir);
        const y = [-.5, 0, .5].map(s => this.ocean.height(n + s * len * x, e + s * len * z) + LIFT), high = s => s < 0 ? y[1] + (y[0] - y[1]) * -2 * s : y[1] + (y[2] - y[1]) * 2 * s;
        const eye = this.eye.set(cam.x - n, cam.y - y[1], cam.z - e), far = eye.length(), side = this.side.crossVectors(this.axis.set(x, 0, z), eye);
        // seen along the wind it is short, so the waves and the head shrink with it
        const slant = side.length() / far;
        side.normalize();
        const thick = .05 + far * .0011, tip = HEAD[0] / len;
        const put = (i, s, b, a) => {
            const v = k * VERTS + i;
            this.pos[3 * v] = n + s * len * x + side.x * b;
            this.pos[3 * v + 1] = high(s) + side.y * b;
            this.pos[3 * v + 2] = e + s * len * z + side.z * b;
            this.col[4 * v + 3] = a;
        };
        for (let i = 0; i < S; i++) {
            const t = i / (S - 1), s = -.5 + t * (1 - tip), b = SWING * slant * Math.min((1 - t) * 4, 1) * Math.sin(2 * Math.PI * WAVES * t - 2.5 * this.time + seed * 2);
            put(2 * i, s, b - thick, alpha * Math.min(t * 2.5, 1));
            put(2 * i + 1, s, b + thick, alpha * Math.min(t * 2.5, 1));
        }
        const wide = HEAD[1] * Math.max(slant, .5) + 2 * thick;
        put(2 * S, .5 - tip, -wide, alpha);
        put(2 * S + 1, .5 - tip, wide, alpha);
        put(2 * S + 2, .5, 0, alpha);
    }
}
