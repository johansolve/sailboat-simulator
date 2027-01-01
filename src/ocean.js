import * as THREE from 'three';
import boatData from '#boat/boat.js';

const G = 9.81, N = 36, TAU = 2 * Math.PI;
const FOAM = 768, FOAM_M = 150;
const [BOW, STERN] = boatData.hull.waterline, HALF_BEAM = boatData.hull.footprint[1];
const glsl = x => x.toFixed(3);
const EDDIES = 14, EDDY_LIFE = 26, FINS = [boatData.keel.x, boatData.rudder.x], SHELTER = (boatData.hoveTo || {}).shelter || 0;

function rng(seed) {
    let s = seed;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

// Tiling value noise, shared by the gust field and the foam texture
function tileNoise(n, cells, rand, octaves) {
    const out = new Float32Array(n * n);
    let amp = 1, sum = 0;
    for (let o = 0; o < octaves; o++) {
        const c = cells << o, g = Float32Array.from({ length: c * c }, rand);
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                const x = i / n * c, y = j / n * c, a = Math.floor(x), b = Math.floor(y);
                let u = x - a, v = y - b;
                u = u * u * (3 - 2 * u);
                v = v * v * (3 - 2 * v);
                const a1 = (a + 1) % c, b1 = (b + 1) % c;
                out[j * n + i] += amp * ((g[b * c + a] * (1 - u) + g[b * c + a1] * u) * (1 - v) + (g[b1 * c + a] * (1 - u) + g[b1 * c + a1] * u) * v);
            }
        }
        sum += amp;
        amp *= .55;
    }
    return out.map(x => x / sum);
}

export class Wind {
    constructor() {
        this.speed = 7;
        this.dir = 0;                               // where it comes from, radians
        this.gust = .5;
        this.off = { n: 0, e: 0 };
        this.now = { speed: 7, dir: 0 };
        const n = this.size = 128, r = rng(11), a = tileNoise(n, 5, r, 4), b = tileNoise(n, 3, r, 2);
        this.data = new Float32Array(n * n * 4);
        for (let i = 0; i < n * n; i++) {
            this.data[4 * i] = (a[i] - .5) * 3.2;
            this.data[4 * i + 1] = (b[i] - .5) * 3;
        }
        this.tile = 1100;
        const t = this.texture = new THREE.DataTexture(this.data, n, n, THREE.RGBAFormat, THREE.FloatType);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.minFilter = t.magFilter = THREE.LinearFilter;
        t.needsUpdate = true;
    }

    step(dt, speed, dir, gust) {
        const k = 1 - Math.exp(-dt / 2.5);
        this.speed += (speed - this.speed) * k;
        this.dir += Math.atan2(Math.sin(dir - this.dir), Math.cos(dir - this.dir)) * k;
        this.gust = gust;
        this.off.n -= Math.cos(this.dir) * this.speed * .85 * dt;
        this.off.e -= Math.sin(this.dir) * this.speed * .85 * dt;
    }

    at(n, e) {
        const s = this.size, x = (n - this.off.n) / this.tile * s - .5, y = (e - this.off.e) / this.tile * s - .5;
        const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, m = i => ((i % s) + s) % s;
        const q = c => {
            const g = (i, j) => this.data[4 * (m(j) * s + m(i)) + c];
            return (g(a, b) * (1 - u) + g(a + 1, b) * u) * (1 - v) + (g(a, b + 1) * (1 - u) + g(a + 1, b + 1) * u) * v;
        };
        this.now.speed = this.speed * Math.max(1 + this.gust * .42 * q(0), .2);
        this.now.dir = this.dir + this.gust * .26 * q(1);
        return this.now;
    }
}

const WAVES = /* glsl */`
uniform vec4 uW[${N}];
uniform float uChop, uFade;
uniform vec4 uBoat;      // north, east, cos, sin
uniform vec3 uRun;       // speed, path curvature, wake strength
vec3 kelvinOne(vec2 p, float k0) {
    // stationary phase solution of the Kelvin ship wave pattern: height, gradient
    float ay = abs(p.y), t = max(ay / max(p.x, .05), 1e-3), r = length(p);
    if (p.x < .05 || t > .46) { return vec3(0.); }
    float d = sqrt(max(1. - 8. * t * t, 0.));
    vec3 o = vec3(0.);
    for (int i = 0; i < 2; i++) {
        float T = (i == 0 ? 1. - d : 1. + d) / (4. * t), s2 = 1. + T * T, c = inversesqrt(s2), k = k0 * s2;
        vec2 kv = vec2(k * c, -k * T * c);
        float ph = kv.x * p.x + kv.y * ay;
        float a = (i == 0 ? .55 : 1.) * exp(-.35 * max(T - .7, 0.) * max(T - .7, 0.)) * smoothstep(.46, .33, t) * smoothstep(0., 1.2, p.x) / sqrt(1. + k0 * r * .7) * exp(-r / 60.);
        o += a * vec3(cos(ph), -sin(ph) * vec2(kv.x, kv.y * sign(p.y)));
    }
    return o;
}
vec3 kelvin(vec2 w) {
    // w: north, east. returns height and world gradient
    if (uRun.z < .002) { return vec3(0.); }
    vec2 d = w - uBoat.xy;
    vec2 q = vec2(-(d.x * uBoat.z + d.y * uBoat.w), -d.x * uBoat.w + d.y * uBoat.z);     // aft, starboard
    if (q.x < -5. || q.x > 130. || abs(q.y) > 60.) { return vec3(0.); }
    float xa = clamp(q.x, 0., 45.);
    q.y -= .5 * uRun.y * xa * xa;
    float k0 = 9.81 / max(uRun.x * uRun.x, .8);
    vec3 a = kelvinOne(q + vec2(${glsl(BOW)}, 0.), k0) - .8 * kelvinOne(q - vec2(${glsl(-STERN)}, 0.), k0);
    a *= uRun.z;
    vec2 g = vec2(-(a.y * uBoat.z) - a.z * uBoat.w, -(a.y * uBoat.w) + a.z * uBoat.z);
    return vec3(a.x, g);
}`;

// half beam of the hull at a point in the boat frame, 0 outside the map
const HULL = `
uniform sampler2D uHalf;
uniform vec4 uHull;      // bow, length, bottom, height
float halfBeam(float x, float y) {
    vec2 p = vec2((uHull.x - x) / uHull.y, (y - uHull.z) / uHull.w);
    return all(lessThan(abs(p - .5), vec2(.5))) ? texture2D(uHalf, (p * 63. + .5) / 64.).r : 0.;
}`;

export class Ocean {
    constructor(renderer, sky, wind) {
        this.renderer = renderer;
        this.wind = wind;
        this.time = 0;
        this.fade = 0;
        this.waves = [];
        this.hs = 0;
        this.want = null;
        const v4 = () => Array.from({ length: N }, () => new THREE.Vector4());
        this.shared = {
            uW: { value: v4() }, uChop: { value: .8 }, uFade: { value: 0 }, uBoat: { value: new THREE.Vector4(0, 0, 1, 0) }, uRun: { value: new THREE.Vector3() },
            uHalf: { value: null }, uHull: { value: new THREE.Vector4(0, 1, 0, 1) }, uSlick: { value: 0 }, uEddy: { value: Array.from({ length: EDDIES }, () => new THREE.Vector4()) }, uEddyOn: { value: 0 }, uBoatInv: { value: new THREE.Matrix4() }, uJ: { value: 0 }, uFoamC: { value: new THREE.Vector2() }, uFoamT: { value: null }
        };
        const mk = () => new THREE.WebGLRenderTarget(FOAM, FOAM, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
        this.foam = [mk(), mk()];
        this.makeFoamPass();
        this.makeMesh(sky);
        this.mirror = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType });
        this.mirrorCam = new THREE.PerspectiveCamera();
        this.material.uniforms.uMirror.value = this.mirror.texture;
        this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    }

    // half breadths of the hull from BoatView
    setHull({ size, data, box }) {
        const half = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType);
        half.minFilter = half.magFilter = THREE.LinearFilter;
        half.needsUpdate = true;
        this.shared.uHalf.value = half;
        this.shared.uHull.value.set(...box);
    }

    // JONSWAP sea travelling downwind
    build(hs, dir) {
        const r = rng(4242), tp = Math.max(3.95 * Math.sqrt(Math.max(hs, .03)), 1.5), wp = TAU / tp;
        const w0 = .72 * wp, w1 = Math.min(Math.max(4.6 * wp, 5.5), 9.5), q = Math.pow(w1 / w0, 1 / N), out = [];
        let m0 = 0;
        for (let i = 0; i < N; i++) {
            const a = w0 * Math.pow(q, i), b = a * q, w = a + (b - a) * r(), dw = b - a, x = w / wp;
            const sg = x < 1 ? .07 : .09, pk = Math.exp(-Math.pow(x - 1, 2) / (2 * sg * sg));
            const S = Math.pow(w, -5) * Math.exp(-1.25 * Math.pow(x, -4)) * Math.pow(3.3, pk);
            const spread = (x < 1.2 ? .32 : .32 + .22 * Math.min(x - 1.2, 2.2));
            const g = Math.sqrt(-2 * Math.log(1 - r() * .985)) * Math.cos(TAU * r());
            const th = dir + Math.PI + spread * g, k = w * w / G;
            m0 += S * dw;
            out.push({ w, k, kx: k * Math.cos(th), kz: k * Math.sin(th), a: Math.sqrt(2 * S * dw), p: TAU * r() });
        }
        const s = hs / (4 * Math.sqrt(m0));
        out.forEach(o => { o.a *= s; });
        this.waves = out;
        this.hs = hs;
        const steep = Math.sqrt(out.reduce((t, o) => t + o.a * o.a * o.k * o.k / 2, 0));
        this.chop = Math.min(1.15, .30 / Math.max(steep, .01));
        this.shared.uChop.value = this.chop;
        // whitecap threshold from the statistics of this very sea
        const js = [], rr = rng(7);
        for (let i = 0; i < 4000; i++) { js.push(this.jacobian(rr() * 900, rr() * 900)); }
        js.sort((a, b) => a - b);
        const cover = Math.min(9.5e-6 * Math.pow(this.wind.speed, 3.41), .12);
        this.shared.uJ.value = js[Math.floor(cover * js.length)];
    }

    jacobian(x, z) {
        let a = 1, b = 0, d = 1;
        for (const o of this.waves) {
            const s = Math.sin(o.kx * x + o.kz * z + o.p) * o.a * this.chop / o.k;
            a -= o.kx * o.kx * s;
            b -= o.kx * o.kz * s;
            d -= o.kz * o.kz * s;
        }
        return a * d - b * b;
    }

    setSea(hs, dir) {
        this.want = { hs, dir };
    }

    height(n, e) {
        // undo the horizontal displacement by fixed point iteration
        let x = n, z = e, y = 0;
        const c = this.chop * this.fade;
        for (let it = 0; it < 3; it++) {
            let dx = 0, dz = 0;
            y = 0;
            for (const o of this.waves) {
                if (o.k > 3) { break; }
                const t = o.kx * x + o.kz * z + o.ph, a = o.a;
                y += a * Math.sin(t);
                const h = a * Math.cos(t) * c / o.k;
                dx += o.kx * h;
                dz += o.kz * h;
            }
            x = n - dx;
            z = e - dz;
        }
        return y * this.fade;
    }

    step(dt) {
        this.time += dt;
        if (this.want) {
            this.fade = Math.max(this.fade - dt / 1.6, 0);
            if (this.fade === 0) {
                this.build(this.want.hs, this.want.dir);
                this.want = null;
            }
        } else {
            this.fade = Math.min(this.fade + dt / 2.2, 1);
        }
        this.waves.forEach((o, i) => {
            o.ph = (o.p - o.w * this.time) % TAU;
            this.shared.uW.value[i].set(o.kx, o.kz, o.ph, o.a * this.fade);
        });
    }

    makeFoamPass() {
        this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        this.foamMat = new THREE.ShaderMaterial({
            uniforms: { ...this.shared, uPrev: { value: null }, uShift: { value: new THREE.Vector2() }, uDt: { value: .016 }, uC: { value: new THREE.Vector2() }, uSeed: { value: 0 } },
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
            fragmentShader: /* glsl */`
            varying vec2 vUv;
            uniform sampler2D uPrev;
            uniform vec2 uShift, uC;
            uniform float uDt, uJ, uSeed, uSlick;
            ${WAVES}${HULL}
            float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uSeed) * 43758.5453); }
            void main() {
                vec2 w = uC + (vUv - .5) * ${FOAM_M.toFixed(1)};
                vec2 pu = vUv + uShift;
                vec4 o = all(lessThan(abs(pu - .5), vec2(.5))) ? texture2D(uPrev, pu) : vec4(0.);
                o.r *= exp(-uDt / mix(5.5, 1.9, smoothstep(.1, 1., o.r)));
                o.g *= exp(-uDt / 11.);
                o.b *= exp(-uDt / 50.);
                float a = 1., b = 0., d = 1.;
                for (int i = 0; i < ${N}; i++) {
                    vec4 q = uW[i];
                    float s = sin(dot(q.xy, w) + q.z) * q.w * uChop / length(q.xy);
                    a -= q.x * q.x * s; b -= q.x * q.y * s; d -= q.y * q.y * s;
                }
                float j = a * d - b * b;
                o.r = max(o.r, smoothstep(uJ + .03, uJ - .22, j) * .95);
                vec2 l = w - uBoat.xy;
                float x = l.x * uBoat.z + l.y * uBoat.w, y = -l.x * uBoat.w + l.y * uBoat.z, U = uRun.x;
                float n = h2(floor(w * 5.));
                // turbulent water off the transom
                float tr = smoothstep(${glsl(HALF_BEAM + .1)}, .35, abs(y)) * smoothstep(${glsl(STERN - 2.1)}, ${glsl(STERN - 1)}, x) * smoothstep(${glsl(STERN + .4)}, ${glsl(STERN - .4)}, x);
                float sp = smoothstep(1., 4., U);
                o.r = max(o.r, tr * sp * (.42 + .55 * n));
                o.g = max(o.g, tr * smoothstep(.5, 2.5, U));
                // smooth water round a boat hove to, left behind to windward as she drifts
                o.b = max(o.b, abs(uSlick) * smoothstep(16., 6., abs(x)) * smoothstep(22., 8., max(y * sign(uSlick), -2.5 * y * sign(uSlick))));
                o.r *= 1. - .9 * o.b;
                // bow wave and hull side
                float hb = halfBeam(x, .10), out1 = abs(y) - hb;
                float bw = smoothstep(.55, .05, out1) * smoothstep(-.4, .05, out1) * step(.02, hb) * smoothstep(${glsl(STERN - .5)}, ${glsl(BOW - 2.05)}, x) * smoothstep(1.9, 4.2, U);
                o.r = max(o.r, bw * (.25 + .75 * n) * .85);
                gl_FragColor = o;
            }`, depthTest: false, depthWrite: false
        });
        this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.foamMat);
        this.quad.frustumCulled = false;
        this.foamScene = new THREE.Scene();
        this.foamScene.add(this.quad);
        this.center = new THREE.Vector2();
    }

    updateFoam(dt, n, e) {
        const cell = FOAM_M / FOAM, u = this.foamMat.uniforms;
        const cx = Math.round(n / cell) * cell, cz = Math.round(e / cell) * cell;
        u.uShift.value.set((cx - this.center.x) / FOAM_M, (cz - this.center.y) / FOAM_M);
        this.center.set(cx, cz);
        u.uC.value.copy(this.center);
        u.uDt.value = dt;
        u.uSeed.value = this.time % 10;
        u.uPrev.value = this.foam[0].texture;
        this.renderer.setRenderTarget(this.foam[1]);
        this.renderer.render(this.foamScene, this.quadCam);
        this.renderer.setRenderTarget(null);
        this.foam.reverse();
        this.shared.uFoamT.value = this.foam[0].texture;
        this.shared.uFoamC.value.copy(this.center);
    }

    textures() {
        // ripple slopes (rg) from tiling random sines, foam pattern (b)
        const n = 512, r = rng(99), d = new Uint8Array(n * n * 4), ws = [];
        for (let i = 0; i < 46; i++) {
            const m = 3 + Math.floor(34 * Math.pow(r(), 1.5)), a = (r() - .5) * 2.4;
            const kx = Math.round(m * Math.cos(a)), kz = Math.round(m * Math.sin(a));
            ws.push([kx, kz, r() * TAU, 1 / Math.sqrt(m)]);
        }
        const f1 = tileNoise(n, 9, r, 5), pts = Array.from({ length: 260 }, () => [r() * n, r() * n]);
        const bin = 32, nb = n / bin, bins = Array.from({ length: nb * nb }, () => []);
        pts.forEach(p => { bins[Math.floor(p[1] / bin) * nb + Math.floor(p[0] / bin)].push(p); });
        const sin = new Float32Array(4096).map((_, i) => Math.sin(i / 4096 * TAU));
        for (let j = 0; j < n; j++) {
            for (let i = 0; i < n; i++) {
                let gx = 0, gz = 0;
                for (const w of ws) {
                    const c = sin[(((w[0] * i + w[1] * j) / n * 4096 + w[2] * 652) | 0) & 4095] * w[3];
                    gx += w[0] * c;
                    gz += w[1] * c;
                }
                let m1 = 1e9, m2 = 1e9;
                const wx = i + (f1[j * n + i] - .5) * 60, wy = j + (f1[i * n + j] - .5) * 60, bi = Math.floor(wx / bin), bj = Math.floor(wy / bin);
                for (let q = -2; q <= 2; q++) {
                    for (let p = -2; p <= 2; p++) {
                        for (const c of bins[((bj + q + nb) % nb) * nb + (bi + p + nb) % nb]) {
                            let dx = Math.abs(c[0] - wx), dy = Math.abs(c[1] - wy);
                            dx = Math.min(dx % n, n - dx % n);
                            dy = Math.min(dy % n, n - dy % n);
                            const l = dx * dx + dy * dy;
                            if (l < m1) { m2 = m1; m1 = l; } else if (l < m2) { m2 = l; }
                        }
                    }
                }
                const edge = 1 - Math.min((Math.sqrt(m2) - Math.sqrt(m1)) / 13, 1), k = 4 * (j * n + i);
                d[k] = 128 + gx * 2.6;
                d[k + 1] = 128 + gz * 2.6;
                d[k + 2] = 255 * Math.min(Math.max(.62 * edge + .75 * (f1[j * n + i] - .22), 0), 1);
                d[k + 3] = 255;
            }
        }
        const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.magFilter = THREE.LinearFilter;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true;
        t.anisotropy = 8;
        t.needsUpdate = true;
        return t;
    }

    makeMesh(sky) {
        const A = 384, R = 230, pos = [], idx = [];
        for (let i = 0; i <= R; i++) {
            const r = i === 0 ? 0 : .35 * Math.pow(12000 / .35, Math.pow((i - 1) / (R - 1), .86));
            for (let j = 0; j < A; j++) { pos.push(r * Math.cos(j / A * TAU), r, r * Math.sin(j / A * TAU)); }
        }
        for (let i = 0; i < R; i++) {
            for (let j = 0; j < A; j++) {
                const a = i * A + j, b = i * A + (j + 1) % A;
                idx.push(a, b, a + A, b, b + A, a + A);
            }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        this.material = new THREE.ShaderMaterial({
            uniforms: {
                ...this.shared, ...sky.uniforms, uSky: { value: sky.cube.texture }, uTex: { value: this.textures() }, uGust: { value: this.wind.texture }, uCam: { value: new THREE.Vector2() },
                uWind: { value: new THREE.Vector4() }, uGustOff: { value: new THREE.Vector3() }, uTime: { value: 0 }, uMirror: { value: null }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorY: { value: 0 }
            },
            vertexShader: /* glsl */`
            uniform vec2 uCam, uFoamC;
            uniform sampler2D uFoamT;
            varying vec3 vW;
            varying vec2 vO;
            ${WAVES}
            void main() {
                vec2 w = uCam + position.xz;
                float cell = position.y * .0175 + .02;
                vec3 p = vec3(w.x, 0., w.y);
                vec2 fu = (w - uFoamC) / ${FOAM_M.toFixed(1)} + .5;
                float shelter = 1. - ${glsl(SHELTER)} * texture2D(uFoamT, fu).b * smoothstep(.5, .42, max(abs(fu.x - .5), abs(fu.y - .5)));
                for (int i = 0; i < ${N}; i++) {
                    vec4 q = uW[i];
                    float k = length(q.xy), f = 1. - smoothstep(.12, .30, cell * k / 6.283);
                    if (f <= 0.) { continue; }
                    float t = dot(q.xy, w) + q.z, a = q.w * f * shelter;
                    p.y += a * sin(t);
                    p.xz += q.xy * (a * uChop * cos(t) / k);
                }
                p.y += kelvin(w).x;
                vO = w;
                vW = p;
                gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
            }`,
            fragmentShader: /* glsl */`
            varying vec3 vW;
            varying vec2 vO;
            uniform samplerCube uSky;
            uniform sampler2D uTex, uGust, uFoamT, uMirror;
            uniform vec2 uFoamC;
            uniform vec4 uWind;
            uniform vec3 uGustOff;
            uniform mat4 uBoatInv, uMirrorM;
            uniform float uTime, uJ, uMirrorY;
            uniform vec4 uEddy[${EDDIES}];   // north, east, strength with the sign of the spin, radius
            uniform int uEddyOn;
            uniform vec3 uSun, uSunCol, uZenith, uHorizon;
            ${WAVES}${HULL}
            void main() {
                // keep the sea out of the hull
                vec3 lb = (uBoatInv * vec4(vW, 1.)).xyz;
                float hb = halfBeam(lb.x, lb.y), inside = hb < .02 ? 1e3 : abs(lb.z) - hb;
                if (inside < -.015) { discard; }
                vec3 V = cameraPosition - vW;
                float dist = length(V);
                V /= dist;
                float foot = max(length(dFdx(vO)), length(dFdy(vO)));
                vec2 g = vec2(0.);
                float a = 1., b = 0., d = 1., lost = 0.;
                for (int i = 0; i < ${N}; i++) {
                    vec4 q = uW[i];
                    float k = length(q.xy), f = 1. - smoothstep(.18, .5, foot * k / 6.283), e = q.w * q.w * k * k * .5;
                    lost += e * (1. - f * f);
                    if (f <= 0.) { continue; }
                    float t = dot(q.xy, vO) + q.z, A = q.w * f, sn = sin(t) * A * uChop / k;
                    g += q.xy * (A * cos(t));
                    a -= q.x * q.x * sn; b -= q.x * q.y * sn; d -= q.y * q.y * sn;
                }
                float J = a * d - b * b, det = max(J, .25);
                vec2 sl = vec2(d * g.x - b * g.y, a * g.y - b * g.x) / det;
                vec2 foamUv = (vO - uFoamC) / ${FOAM_M.toFixed(1)} + .5;
                vec4 fm = texture2D(uFoamT, foamUv);
                float edge = smoothstep(.5, .42, max(abs(foamUv.x - .5), abs(foamUv.y - .5)));
                float slick = fm.b * edge;
                sl *= 1. - ${glsl(SHELTER)} * slick;
                vec3 kw = kelvin(vO);
                sl += kw.yz;
                // whirls off the keel and the rudder: a dimple with spiral folds, no foam
                for (int i = 0; i < uEddyOn; i++) {
                    vec4 v = uEddy[i];
                    vec2 o = vO - v.xy;
                    if (dot(o, o) > 8. * v.w * v.w) { continue; }
                    // no two alike, and none of them round
                    o += v.w * (.20 * sin(o.yx * 2.1 / v.w + v.xy * 5.) + .07 * sin(o.yx * 5.3 / v.w + v.yx * 9.));
                    float r = length(o) / v.w;
                    vec2 er = o / max(r * v.w, .02), et = vec2(-er.y, er.x) * sign(v.z);
                    float ph = (1. + step(.5, fract(v.x * 7.))) * atan(o.y, o.x) * sign(v.z) + 5. * log(r + .2) - uTime * 1.1, s = abs(v.z) * exp(-r * r * .75);
                    sl += er * s * (1.5 * r * exp(-r * r * 2.) + .5 * cos(ph) * smoothstep(0., .5, r)) + et * s * .22 * cos(ph);
                }
                // cat's paws: ripples follow the local wind
                float gu = texture2D(uGust, (vW.xz - uGustOff.xy) / uGustOff.z).r;
                float U = uWind.z * (1. + uWind.w * .42 * gu), rip = clamp((U - 1.2) / 9., 0., 1.);
                mat2 R = mat2(uWind.x, -uWind.y, uWind.y, uWind.x);
                vec2 p = R * vO;
                vec2 r1 = texture2D(uTex, p / 7.3 - vec2(uTime * .11, 0.)).rg - .502;
                vec2 r2 = texture2D(uTex, (p.yx * vec2(1., -1.)).yx / 2.6 + vec2(-uTime * .21, .37)).rg - .502;
                vec2 r3 = texture2D(uTex, p / .93 + vec2(-uTime * .42, .11)).rg - .502;
                float calm = (1. - .75 * fm.g * edge) * (1. - .88 * slick);
                vec2 rs = (r1 * .34 + r2 * .30 + r3 * .22 * smoothstep(40., 8., dist)) * (.25 + 1.25 * rip) * calm;
                sl += rs * R;
                float s2 = (.0015 + .0032 * U) * calm + lost * .8;
                float far = smoothstep(150., 2500., dist);
                sl *= 1. - .55 * far;
                vec3 n = normalize(vec3(-sl.x, 1., -sl.y));
                // facets turned away from the eye are hidden
                float nv = dot(n, V);
                if (nv < .02) { n = normalize(n + V * (.02 - nv)); nv = .02; }
                float sg = sqrt(s2);
                float F = .02 + .98 * pow(1. - nv, 5. * exp(-2.69 * sg)) / (1. + 22.7 * pow(sg, 1.5));
                vec3 rd = reflect(-V, n);
                rd.y = abs(rd.y) + sg * .25;
                vec3 sky = textureLod(uSky, rd, 1.5 + sg * 9.).rgb;
                // boat mirrored in the surface
                vec4 mc = uMirrorM * vec4(vW.x - sl.x * 1.1, uMirrorY, vW.z - sl.y * 1.1, 1.);
                vec2 mu = mc.xy / mc.w;
                if (mc.w > 0. && all(lessThan(abs(mu - .5), vec2(.5)))) {
                    vec4 m = texture2D(uMirror, mu);
                    sky = mix(sky, m.rgb / max(m.a, .01), clamp(m.a, 0., 1.) * .85);
                }
                // light scattered back from the water body
                vec3 amb = uZenith * .55 + uHorizon * .45;
                vec3 deep = vec3(.010, .052, .060) * (amb * .9 + uSunCol * .30 * max(uSun.y, .1));
                float up = clamp(vW.y * .9 + .25, 0., 1.6);
                deep += vec3(.012, .085, .070) * uSunCol * up * (.25 + 1.3 * pow(max(dot(-V, normalize(vec3(uSun.x, .05, uSun.z))), 0.), 3.)) * (1. - nv * .5) * .55;
                vec3 c = mix(deep, sky, F);
                // sun glitter from the unresolved slopes
                vec3 h = normalize(V + uSun);
                float hn = max(dot(h, n), .05), t2 = (1. - hn * hn) / (hn * hn), v2 = s2 * .6 + .0016;
                float D = exp(-t2 / (2. * v2)) / (6.283 * v2 * hn * hn * hn * hn);
                c += uSunCol * D * (.02 + .98 * pow(1. - max(dot(h, V), 0.), 5.)) * .30 / max(nv, .12) * smoothstep(0., .1, uSun.y);
                // foam: wake and breaking crests
                float ft = texture2D(uTex, vO / 3.1 + rs * .1).b, ft2 = texture2D(uTex, vO.yx / .87).b;
                float pat = ft * .65 + ft2 * .35;
                float fo = mix(smoothstep(uJ + .03, uJ - .22, J) * .9, fm.r, edge);
                fo = max(fo, smoothstep(.16, .0, inside) * smoothstep(.6, 2.8, uRun.x) * .75);
                float mask = smoothstep(1.02 - fo * 1.05, 1.32 - fo * .85, pat + .22) * smoothstep(.02, .15, fo);
                mask = mix(mask, fo * .55, smoothstep(60., 400., dist));
                vec3 fc = vec3(.86, .90, .92) * (amb * .75 + uSunCol * .55 * max(dot(n, uSun), .15));
                c = mix(c, fc, clamp(mask, 0., 1.) * .93);
                c = mix(c, c + fc * .10, fm.g * edge * .35);
                // haze
                vec3 hz = textureLod(uSky, vec3(-V.x, .03, -V.z), 3.).rgb;
                c = mix(c, hz, 1. - exp(-dist / 6500.));
                gl_FragColor = vec4(c, 1.);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
            }`
        });
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.frustumCulled = false;
    }

    // per frame uniforms; boat is the physics state, matrix its world matrix
    update(dt, boat, matrix, cam) {
        const s = this.shared, u = this.material.uniforms, U = Math.max(boat.u, 0);
        s.uBoat.value.set(boat.n, boat.e, Math.cos(boat.heading), Math.sin(boat.heading));
        this.curve = (this.curve || 0) + ((U > .8 ? boat.r / U : 0) - (this.curve || 0)) * Math.min(dt * .8, 1);
        s.uRun.value.set(U, this.curve, .0105 * U * U * Math.min(U / 2, 1));
        s.uBoatInv.value.copy(matrix).invert();
        s.uSlick.value = -boat.slick * (Math.sign(boat.v) || 1);    // signed towards the windward side
        this.eddies(dt, boat);
        u.uCam.value.set(cam.position.x, cam.position.z);
        const w = this.wind;
        u.uWind.value.set(-Math.cos(w.dir), -Math.sin(w.dir), w.speed, w.gust);
        u.uGustOff.value.set(w.off.n % w.tile, w.off.e % w.tile, w.tile);
        u.uTime.value = this.time;
        this.updateFoam(dt, boat.n, boat.e);
    }

    // the fins shed whirls by turns as she slides sideways; they stay in the water, widen and die out
    eddies(dt, boat) {
        const list = this.whirls = (this.whirls || []).filter(w => (w.age += dt) < EDDY_LIFE && Math.hypot(w.n - boat.n, w.e - boat.e) < 60);
        this.shed = (this.shed || 0) + Math.abs(boat.v) * boat.slick * dt;
        if (boat.slick > .35 && this.shed > .9) {
            this.shed = Math.random() * .5;
            this.turnOf = ((this.turnOf || 0) + 1) % 4;
            const x = FINS[this.turnOf % 2] + (Math.random() - .5) * 2.4, y = -Math.sign(boat.v) * (HALF_BEAM + .3 + Math.random() * .8), c = Math.cos(boat.heading), s = Math.sin(boat.heading);
            if (list.length === EDDIES) { list.shift(); }
            list.push({ n: boat.n + c * x - s * y, e: boat.e + s * x + c * y, spin: this.turnOf < 2 ? 1 : -1, size: (this.turnOf % 2 ? .65 : .95) * (.7 + .7 * Math.random()), age: 0 });
        }
        this.shared.uEddyOn.value = list.length;
        list.forEach((w, i) => {
            const k = w.age / EDDY_LIFE;
            this.shared.uEddy.value[i].set(w.n, w.e, w.spin * .27 * Math.min(w.age / 1.5, 1) * (1 - k) * (1 - k), w.size * (.7 + 1.5 * Math.sqrt(k)));
        });
    }

    renderMirror(scene, cam, y) {
        const m = this.mirrorCam, r = this.renderer, size = r.getDrawingBufferSize(new THREE.Vector2());
        const w = Math.max(Math.round(size.x / 2), 16), h = Math.max(Math.round(size.y / 2), 16);
        if (this.mirror.width !== w || this.mirror.height !== h) { this.mirror.setSize(w, h); }
        const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
        m.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z);
        m.up.set(up.x, -up.y, up.z);
        m.lookAt(m.position.x + dir.x, m.position.y - dir.y, m.position.z + dir.z);
        m.projectionMatrix.copy(cam.projectionMatrix);
        m.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
        m.updateMatrixWorld();
        m.layers.set(1);
        const u = this.material.uniforms;
        u.uMirrorY.value = y;
        u.uMirrorM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
        this.plane.constant = -y + .05;
        const auto = r.shadowMap.autoUpdate, tm = r.toneMapping;
        r.shadowMap.autoUpdate = false;
        r.toneMapping = THREE.NoToneMapping;
        r.clippingPlanes = [this.plane];
        r.setRenderTarget(this.mirror);
        r.setClearColor(0x000000, 0);
        r.clear();
        r.render(scene, m);
        r.setRenderTarget(null);
        r.clippingPlanes = [];
        r.toneMapping = tm;
        r.shadowMap.autoUpdate = auto;
    }
}
