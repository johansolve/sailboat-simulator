import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import boatData from '#boat/boat.js';
import { HEADSAILS, mainWidth, bellySide } from './physics.js';

const V3 = THREE.Vector3;
// boat frame: x forward, y up, z starboard
const P = (a, side = 1) => new V3(a[0], a[1], a[2] * side);
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};
const pchip = (xs, ys) => {
    // monotone cubic, same as the model generator
    const n = xs.length, h = [], d = [], m = [];
    for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
        const a = 2 * h[i] + h[i - 1], b = h[i] + 2 * h[i - 1];
        m[i] = d[i - 1] * d[i] <= 0 ? 0 : (a + b) / (a / d[i - 1] + b / d[i]);
    }
    return x => {
        let i = 0;
        while (i < n - 2 && x > xs[i + 1]) { i++; }
        const t = clamp((x - xs[i]) / h[i], 0, 1), u = 1 - t;
        return u * u * (1 + 2 * t) * ys[i] + t * t * (3 - 2 * t) * ys[i + 1] + h[i] * t * u * (u * m[i] - t * m[i + 1]);
    };
};

// half breadths of the hull seen from the side, as a map over x (from the bow) and y (from the bottom)
function hullMap(geometries) {
    const size = 64, data = new Float32Array(size * size * 4), b = new THREE.Box3(), v = [new V3(), new V3(), new V3()];
    for (const g of geometries) { b.union(g.computeBoundingBox() || g.boundingBox); }
    const low = Math.max(b.min.y, -.6), box = [b.max.x, b.max.x - b.min.x, low, b.max.y - low];
    if (!geometries.length) { return { size, data, box: [0, 1, 0, 1] }; }
    for (const g of geometries) {
        const p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count;
        for (let i = 0; i < n; i += 3) {
            const t = v.map((q, k) => {
                q.fromBufferAttribute(p, ix ? ix.getX(i + k) : i + k);
                return [(box[0] - q.x) / box[1] * (size - 1), (q.y - low) / box[3] * (size - 1), Math.abs(q.z)];
            });
            const [[x0, y0, z0], [x1, y1, z1], [x2, y2, z2]] = t, area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
            if (Math.abs(area) < 1e-9) { continue; }
            for (let y = Math.max(Math.ceil(Math.min(y0, y1, y2)), 0); y <= Math.min(Math.max(y0, y1, y2), size - 1); y++) {
                for (let x = Math.max(Math.ceil(Math.min(x0, x1, x2)), 0); x <= Math.min(Math.max(x0, x1, x2), size - 1); x++) {
                    const s = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / area, u = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / area, k = 4 * (y * size + x);
                    if (s > -1e-6 && u > -1e-6 && s + u < 1 + 1e-6) { data[k] = Math.max(data[k], z0 + s * (z1 - z0) + u * (z2 - z0)); }
                }
            }
        }
    }
    return { size, data, box };
}

class Sail {
    // girth(v): width of the cloth, for the texture; without it one texture covers the whole sail
    constructor(name, mat, decals, girth, nu, nv, colours) {
        Object.assign(this, { name, nu, nv, decals: [], girth });
        this.pos = new Float32Array(nu * nv * 3);
        this.uv = new Float32Array(nu * nv * 2);
        this.us = Array.from({ length: nu }, (_, i) => (1 - Math.cos(i / (nu - 1) * Math.PI)) / 2);
        const idx = [];
        for (let i = 0; i < nu - 1; i++) {
            for (let j = 0; j < nv - 1; j++) {
                const a = i * nv + j;
                idx.push(a, a + nv, a + 1, a + 1, a + nv, a + nv + 1);
            }
        }
        const g = this.geometry = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
        g.setIndex(idx);
        this.group = new THREE.Group();
        this.mesh = new THREE.Mesh(g, mat);
        this.mesh.castShadow = this.mesh.receiveShadow = true;
        this.mesh.frustumCulled = false;
        this.group.add(this.mesh);
        for (const m of new Set((decals || []).map(d => d.mat))) {
            const p = [], ix = [];
            for (const d of decals.filter(q => q.mat === m)) {
                const k = p.length;
                for (let i = 0; i < d.uv.length; i += 2) { p.push([d.uv[i], d.uv[i + 1], d.side]); }
                d.idx.forEach(i => ix.push(i + k));
            }
            const dg = new THREE.BufferGeometry(), arr = new Float32Array(p.length * 3), nr = new Float32Array(p.length * 3);
            dg.setAttribute('position', new THREE.BufferAttribute(arr, 3).setUsage(THREE.DynamicDrawUsage));
            dg.setAttribute('normal', new THREE.BufferAttribute(nr, 3).setUsage(THREE.DynamicDrawUsage));
            dg.setIndex(ix);
            const mesh = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ color: new THREE.Color(...(colours[m] || BLACK)), roughness: .6, side: THREE.DoubleSide }));
            mesh.frustumCulled = false;
            this.group.add(mesh);
            this.decals.push({ p, arr, nr, dg });
        }
    }

    // luff(v), leech(v): boat frame; side: -1 port .. 1 starboard; lost: lowered fraction of the luff
    shape(luff, leech, camber, drift, side, o) {
        const { nu, nv, pos } = this, c = new V3(), n = new V3(), lost = o.lost || 0, t = o.time;
        const pw = Math.log(.5) / Math.log(drift);
        for (let j = 0; j < nv; j++) {
            const v = j / (nv - 1), l = luff(v), e = leech(v);
            c.copy(e).sub(l);
            const len = c.length();
            n.set(-c.z, 0, c.x).normalize().multiplyScalar(-1);     // horizontal, to starboard for a sail trimmed aft
            const fold = o.fold || 0, depth = camber(v) * len * side * (1 - .8 * o.luff) * (1 - fold);
            // the slack cloth of a sail pulled across doubles over and falls ahead of the luff
            const slack = fold && .36 * Math.sqrt(fold * Math.max(o.cloth(v) ** 2 - len * len, 0));
            const vv = lost + (1 - lost) * v, gi = this.girth && this.girth(vv) * 1.025;
            for (let i = 0; i < nu; i++) {
                const u = this.us[i], k = 3 * (i * nv + j);
                let b = depth * Math.sin(Math.PI * Math.pow(u, pw));
                if (o.luff > .01) {
                    const a = o.luff * len * .035 * Math.min(u * 2.4, 1) * Math.sin(Math.PI * Math.min(v * 1.1 + .06, 1));
                    b += a * (Math.sin(u * 8.5 - t * o.rate + v * 3.1) + .5 * Math.sin(u * 15 - t * o.rate * 1.7 + v * 7.3));
                }
                const w = fold && slack * Math.sin(Math.PI * u), z = fold && -o.to * .22 * slack * Math.sin(2 * Math.PI * u);
                pos[k] = l.x + c.x * u + n.x * b + w;
                pos[k + 1] = l.y + c.y * u - w * .18;
                pos[k + 2] = l.z + c.z * u + n.z * b + z;
                const q = 2 * (i * nv + j);
                this.uv[q] = gi ? u * gi / 7.5 : u;
                this.uv[q + 1] = 1 - vv;
            }
        }
        const g = this.geometry;
        g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = true;
        g.computeVertexNormals();
        const nm = g.attributes.normal.array;
        for (const d of this.decals) {
            d.p.forEach(([u, v, sd], i) => {
                const w = (v - lost) / (1 - lost), ok = w >= 0;
                const fi = Math.acos(clamp(1 - 2 * u, -1, 1)) / Math.PI * (nu - 1), fj = clamp(w, 0, 1) * (nv - 1);
                const a = Math.min(Math.floor(fi), nu - 2), b = Math.min(Math.floor(fj), nv - 2), x = fi - a, y = fj - b;
                for (let k = 0; k < 3; k++) {
                    const s = arr => (arr[3 * (a * nv + b) + k] * (1 - x) + arr[3 * ((a + 1) * nv + b) + k] * x) * (1 - y) + (arr[3 * (a * nv + b + 1) + k] * (1 - x) + arr[3 * ((a + 1) * nv + b + 1) + k] * x) * y;
                    const nn = s(nm) * sd * this.port;
                    d.arr[3 * i + k] = ok ? s(pos) + nn * .009 : 0;
                    d.nr[3 * i + k] = nn;
                }
            });
            d.dg.attributes.position.needsUpdate = d.dg.attributes.normal.needsUpdate = true;
        }
    }

    at(u, v, out) {
        const a = Math.min(Math.round(Math.acos(clamp(1 - 2 * u, -1, 1)) / Math.PI * (this.nu - 1)), this.nu - 1), b = Math.round(clamp(v, 0, 1) * (this.nv - 1)), k = 3 * (a * this.nv + b);
        return out.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
    }
}

class Lines {
    // ropes and thin spars as instanced cylinders
    constructor(max) {
        const g = new THREE.CylinderGeometry(1, 1, 1, 7, 1, true);
        g.translate(0, .5, 0);
        this.mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: .8 }), max);
        this.mesh.castShadow = true;
        this.mesh.frustumCulled = false;
        this.max = max;
        this.m = new THREE.Matrix4();
        this.q = new THREE.Quaternion();
        this.d = new V3();
        this.s = new V3();
        this.up = new V3(0, 1, 0);
        this.c = new THREE.Color();
        for (let i = 0; i < max; i++) { this.mesh.setColorAt(i, this.c); }
    }

    begin() { this.n = 0; }

    seg(a, b, r, col) {
        if (this.n >= this.max) { return; }
        this.d.copy(b).sub(a);
        const l = this.d.length();
        this.q.setFromUnitVectors(this.up, this.d.divideScalar(l || 1));
        this.mesh.setMatrixAt(this.n, this.m.compose(a, this.q, this.s.set(r, l, r)));
        this.mesh.setColorAt(this.n++, this.c.setRGB(...col));
    }

    rope(pts, r, col) {
        for (let i = 1; i < pts.length; i++) { this.seg(pts[i - 1], pts[i], r, col); }
    }

    slack(a, b, sag, r, col, n = 7) {
        let p = a;
        for (let i = 1; i <= n; i++) {
            const t = i / n, q = a.clone().lerp(b, t);
            q.y -= sag * 4 * t * (1 - t);
            this.seg(p, q, r, col);
            p = q;
        }
    }

    end() {
        this.mesh.count = this.n;
        this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor.needsUpdate = true;
    }
}

const WHITE = [.70, .70, .67], RED = [.45, .03, .03], BLUE = [.03, .12, .42], GREEN = [.03, .34, .12], ALU = [.55, .57, .6], BLACK = [.02, .02, .02];

function translucent(mat, amount) {
    const m = mat.clone();
    m.side = THREE.DoubleSide;
    m.onBeforeCompile = s => {
        s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
            reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * max(dot(-normal, directionalLights[0].direction), 0.) * ${amount.toFixed(3)} * .3183;
        #endif`);
    };
    return m;
}

export class BoatView {
    constructor() {
        const rig = this.rig = boatData.rig;
        this.root = new THREE.Group();
        this.root.rotation.order = 'YZX';
        this.lines = new Lines(420);
        this.root.add(this.lines.mesh);
        this.side = -1;
        this.mainSide = -1;
        this.time = 0;
        const M0 = P(rig.mastBase), MA = P(rig.mastAxis);
        this.mast = h => M0.clone().addScaledVector(MA, h);
        this.MA = MA;
        this.AFT = new V3(-MA.y, MA.x, 0);
        this.stem = P(rig.stem);
        this.stay = P(rig.forestayTop).sub(this.stem).normalize();
        this.goose = P(rig.gooseneck);
        this.sprit = P(rig.sprit);
        this.width = {};
        for (const [k, h] of Object.entries(boatData.headsails)) { this.width[k] = pchip(...h.width); }
    }

    async load(buffer) {
        const gltf = await new GLTFLoader().parseAsync(buffer, '');
        const scene = gltf.scene, groups = new Map(), sailMat = {};
        scene.updateMatrixWorld(true);
        const { parts = {}, decals = {} } = boatData, up = [0, 1, 0];
        // the loader strips dots and spaces from the names
        const named = (full, nodes) => nodes.some(q => full.includes(THREE.PropertyBinding.sanitizeNodeName(q)));
        const pivot = (part, origin = new V3(), axis = up) => {
            const g = new THREE.Group();
            g.position.copy(origin);
            g.userData = { names: part ? part.nodes : [], axis: P(axis).normalize() };
            this.root.add(g);
            return g;
        };
        const { wheel, rudder, windex } = parts;
        this.wheel = pivot(wheel, wheel && P(wheel.at), wheel && wheel.axis);
        this.rudder = pivot(rudder, rudder && P(rudder.at), rudder && rudder.axis);
        this.windex = pivot(windex, windex && this.mast(windex.mast).add(new V3(windex.x, 0, 0)));
        this.car = pivot(parts.car);
        this.furled = pivot(parts.furled);
        this.boom = pivot(parts.cover, this.goose);
        this.cover = new THREE.Group();
        this.boom.add(this.cover);
        const hull = [];
        const dyn = [this.wheel, this.rudder, this.windex, this.car, this.furled, this.boom];
        const meshes = [];
        scene.traverse(o => { if (o.isMesh) { meshes.push(o); } });
        for (const o of meshes) {
            if (o.material.map) { o.material.map.anisotropy = this.anisotropy; }
            const name = (o.name || '').replace(/_\d+$/, ''), parent = o.parent && o.parent.name || '';
            const full = [o.name, name, parent, o.name.replace(/\d+$/, ''), parent.replace(/\d+$/, '')];
            if (full.some(q => q.startsWith('MAT_'))) {
                sailMat[full.find(q => q.startsWith('MAT_')).slice(4)] = o.material;
                continue;
            }
            if (parts.flag && named(full, parts.flag.nodes)) {
                this.flagMat = o.material;
                continue;
            }
            const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
            for (const a of Object.keys(g.attributes)) { if (!['position', 'normal', 'uv'].includes(a)) { g.deleteAttribute(a); } }
            if (!g.attributes.uv) { g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); }
            if (!g.attributes.normal) { g.computeVertexNormals(); }
            if (named(full, boatData.hull.nodes)) { hull.push(g); }
            const owner = dyn.find(d => named(full, d.userData.names));
            if (owner) {
                g.translate(-owner.position.x, -owner.position.y, -owner.position.z);
                if (owner === this.boom) { g.rotateY(Math.PI); }
                const m = new THREE.Mesh(g, o.material);
                m.castShadow = m.receiveShadow = true;
                m.name = o.name;
                (owner === this.boom ? this.cover : owner).add(m);
                continue;
            }
            if (!groups.has(o.material)) { groups.set(o.material, []); }
            groups.get(o.material).push(g);
        }
        for (const [mat, gs] of groups) {
            // one draw call per material, unless the parts are built differently
            const merged = mergeGeometries(gs);
            for (const g of merged ? [merged] : gs) {
                const m = new THREE.Mesh(g, mat);
                m.castShadow = !mat.transparent;
                m.receiveShadow = true;
                this.root.add(m);
            }
        }
        if (!hull.length) { console.warn('No object in boat.glb is named as in hull.nodes, the sea will show inside the boat'); }
        this.hull = hullMap(hull);
        this.makeBoom();
        if (this.flagMat) { this.makeFlag(); }
        const cloth = new THREE.MeshStandardMaterial({ color: 0xdcdcd6, roughness: .7 });
        const mk = (n, mat, nu, nv, girth) => {
            const s = new Sail(n, translucent(sailMat[mat] || cloth, .42), decals.sails && decals.sails[mat], girth, nu, nv, decals.colours || {});
            s.port = 1;
            this.root.add(s.group);
            return s;
        };
        this.main = mk('main', 'Mainsail', 22, 40, mainWidth);
        this.heads = { jib: mk('jib', 'Jib', 20, 36, this.width.jib) };
        if (this.width.code0) { this.heads.code0 = mk('code0', 'Code0', 24, 44, this.width.code0); }
        if (this.width.gennaker) { this.heads.gennaker = mk('gennaker', 'Gennaker', 30, 48); }
        this.root.traverse(o => o.layers.enable(1));
    }

    makeBoom() {
        const { length, radius: [ry, rz] } = boatData.boom;
        const spar = new THREE.MeshStandardMaterial({ color: new THREE.Color(.62, .64, .67), roughness: .32, metalness: .85 }), black = new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: .5 });
        const g = new THREE.CylinderGeometry(1, 1, length, 24);
        g.rotateZ(-Math.PI / 2).translate(length / 2, 0, 0).scale(1, ry, rz);
        const e = new THREE.CylinderGeometry(1, 1, .04, 24);
        e.rotateZ(-Math.PI / 2).translate(length + .02, 0, 0).scale(1, ry * 1.02, rz * 1.02);
        const add = (geo, m) => {
            const q = new THREE.Mesh(geo, m);
            q.castShadow = q.receiveShadow = true;
            this.spar.add(q);
            return q;
        };
        this.spar = new THREE.Group();
        this.spar.rotation.z = .03;
        this.boom.add(this.spar);
        add(g, spar);
        add(e, black);
        // reefed cloth along the boom
        const b = new THREE.CylinderGeometry(.55, 1, 1, 14, 24);
        b.rotateZ(-Math.PI / 2).translate(.5, 0, 0);
        const p = b.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const k = 1 + .10 * Math.sin(p.getX(i) * 40) + .06 * Math.sin(p.getX(i) * 91);
            p.setXYZ(i, p.getX(i), p.getY(i) * k, p.getZ(i) * k);
        }
        b.computeVertexNormals();
        this.bunch = add(b, new THREE.MeshStandardMaterial({ color: 0xc9cac6, roughness: .75 }));
        this.bunch.position.set(.15, .13, 0);
    }

    makeFlag() {
        const n = 22, m = 9, g = new THREE.BufferGeometry(), uv = [], idx = [];
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < m; j++) {
                uv.push(i / (n - 1), j / (m - 1));
                if (i < n - 1 && j < m - 1) { idx.push(i * m + j, i * m + m + j, i * m + j + 1, i * m + j + 1, i * m + m + j, i * m + m + j + 1); }
            }
        }
        this.flagPos = new Float32Array(n * m * 3);
        g.setAttribute('position', new THREE.BufferAttribute(this.flagPos, 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        g.setIndex(idx);
        this.flag = new THREE.Mesh(g, translucent(this.flagMat, .35));
        this.flag.castShadow = true;
        this.flag.frustumCulled = false;
        this.flagN = [n, m];
        this.root.add(this.flag);
    }

    updateFlag(awa, aws) {
        const [n, m] = this.flagN, { top, foot } = boatData.parts.flag, p1 = P(top), up = p1.clone().sub(P(foot)).normalize(), t = this.time;
        const fill = clamp(aws / 6, .12, 1), d = new V3(-Math.cos(awa) * fill, -(1 - fill) * .95 - .06, -Math.sin(awa) * fill).normalize(), sd = new V3().crossVectors(d, up).normalize();
        const p = new V3();
        for (let i = 0; i < n; i++) {
            const u = i / (n - 1);
            for (let j = 0; j < m; j++) {
                const v = j / (m - 1);
                p.copy(p1).addScaledVector(up, -.03 - v * .47).addScaledVector(d, u * .72);
                p.addScaledVector(sd, .055 * Math.sqrt(u) * Math.sin(u * 9 - t * (3 + aws * 1.1) + v * 1.2) + .02 * u * Math.sin(u * 19 - t * 11 + v * 3));
                p.y -= u * u * .05;
                p.toArray(this.flagPos, 3 * (i * m + j));
            }
        }
        this.flag.geometry.attributes.position.needsUpdate = true;
        this.flag.geometry.computeVertexNormals();
    }

    update(dt, b) {
        this.time += dt;
        const c = b.control, o = b.out, L = this.lines, r = this.root, t = this.time, q = new V3(), { boom: B, main: M, rig: R, parts = {} } = boatData;
        r.position.set(b.n, b.z, b.e);
        r.rotation.set(b.heel, -b.heading, b.pitch);
        const spin = (g, a) => g.quaternion.setFromAxisAngle(g.userData.axis, a);
        spin(this.wheel, -b.control.wheel * .7 * 2 * Math.PI);
        spin(this.rudder, b.rudder);
        if (parts.windex) { spin(this.windex, -o.awa + parts.windex.angle * Math.PI / 180); }
        L.begin();

        // boom, kicker, mainsheet
        // physics angles carry the sign of the wind, the sail sets to leeward
        const a = -b.boom, lost = b.reefPos, down = lost > .96;
        this.boom.rotation.y = a + Math.PI;
        const bd = new V3(-Math.cos(a), .03, Math.sin(a)).normalize(), at = (x, dy) => this.goose.clone().addScaledVector(bd, x).add(q.set(0, dy, 0));
        this.cover.visible = down;
        this.bunch.visible = lost > .02 && !down;
        const bu = .045 + .16 * Math.min(lost, 1);
        this.bunch.scale.set(.67 * B.length, bu, bu * .8);
        const lee = Math.sign(a) || 1, carZ = clamp(lee * (Math.abs(Math.sin(a)) * 1.1 + c.traveller * .45), -R.travel, R.travel);
        this.car.position.z = carZ;
        const car = P(R.traveller), k0 = this.mast(.2).addScaledVector(this.AFT, .1), k1 = at(B.vang, -.075);
        car.z = carZ;
        L.seg(k0, k0.clone().lerp(k1, .55), .021, ALU);
        L.seg(k0.clone().lerp(k1, .55), k1, .015, ALU);
        const bl = at(B.sheet, -.10);
        for (const e of [-.035, -.012, .012, .035]) { L.seg(car.clone().add(q.set(0, 0, e)), bl.clone().add(new V3(0, 0, e)), .004, WHITE); }
        L.seg(at(B.sheet, -.05), bl, .008, BLACK);
        L.seg(bl.clone().add(q.set(0, .03, 0)), bl.clone().add(new V3(0, -.03, 0)), .03, BLACK);
        L.seg(car.clone().add(q.set(0, .03, 0)), car.clone().add(new V3(0, -.03, 0)), .03, BLACK);

        // mainsail
        this.mainSide += (lee - this.mainSide) * Math.min(dt * 4, 1);
        this.main.group.visible = !down;
        const flap = Math.min(4 + o.aws * 1.5, 24);
        if (!down) {
            const H = M.luff, keep = 1 - lost, tw = b.mainTwist * Math.PI / 180;
            const luff = v => this.mast(M.tack[0] + H * keep * v).addScaledVector(this.AFT, M.tack[1]);
            const cw = at(B.clew * mainWidth(lost) / mainWidth(0), .10), rise = cw.y - luff(0).y;
            const leech = v => {
                const w = mainWidth(lost + keep * v), an = a + this.mainSide * tw * Math.pow(v, .9), l = luff(v);
                return l.add(q.set(-Math.cos(an) * w, rise * (1 - v) * (1 - v), Math.sin(an) * w));
            };
            const cam = mix(.085, .125, smooth(30, 100, Math.abs(o.awa) * 57.3));
            this.main.shape(luff, leech, v => cam * (1 - .25 * v), .44, this.mainSide, { luff: o.mainLuff, time: t, rate: flap, lost });
            for (const v of [.3, .55, .8]) {
                const p = this.main.at(1, v, new V3()), dir = p.clone().sub(this.main.at(.85, v, new V3())).normalize();
                this.yarn(p, dir, o.mainStall > .5 || o.mainLuff > .6 ? 1 : 0, RED, .3, v * 9);
            }
        }

        // headsail
        const type = b.headType, set = b.headSet, sgn = -Math.sign(b.headAngle) || 1;
        this.side += ((-bellySide(type, b.headAngle, (b.filt || b.out).awa) || 1) - this.side) * Math.min(dt * 3.5, 1);
        this.furled.visible = type !== 'jib' || set < .97;
        for (const k in this.heads) { this.heads[k].group.visible = k === type && set > .02; }
        if (type !== 'none' && set > .02) { this.headsail(b, type, set, sgn, flap); }
        L.end();
        if (this.flag) { this.updateFlag(o.awa, o.aws); }
    }

    yarn(p, dir, wild, col, len, seed) {
        let a = p;
        const t = this.time;
        for (let i = 0; i < 3; i++) {
            const d = dir.clone();
            const w = wild ? 1.5 : .13;
            d.y += w * Math.sin(t * (wild ? 13 : 8) + seed + i * 1.7) + (wild ? .6 : -.04);
            d.z += w * .6 * Math.sin(t * 9 + seed * 2 + i * 2.1);
            const b = a.clone().addScaledVector(d.normalize(), len / 3);
            this.lines.seg(a, b, .0055, col);
            a = b;
        }
    }

    headsail(b, type, set, sgn, flap) {
        const o = b.out, h = HEADSAILS[type], L = this.lines, sail = this.heads[type], W = this.width[type], q = new V3(), t = this.time;
        // how far the gennaker clew is on its way across in a gybe: -1 .. 1
        const pass = Math.sin(b.pass * Math.PI / 2), across = Math.abs(pass), fold = 1 - across;
        if (type === 'gennaker' && fold > .001) { this.side = -pass; }
        const S = this.side;
        const tw = b.headTwist * Math.PI / 180, ease = clamp((b.wide * 57.3 - h.d0) / (h.d1 - h.d0), 0, 1), collapse = o.headLuff;
        // an eased clew moves in towards the luff and the same cloth sets much deeper
        const full = smooth(.2, 1, ease), arc = d => 1 + 2.45 * d * d, a = sgn * b.wide * (1 - (type === 'gennaker' ? .3 : .2) * full);
        let luff, leech, camber, drift, tack, head;
        if (type === 'jib') {
            luff = v => this.stem.clone().addScaledVector(this.stay, h.luff[0] + h.luff[1] * v).add(q.set(-.02, 0, 0));
            camber = v => mix(.115, .36, full) - .03 * v;
            leech = v => {
                const w = W(v) * arc(.115) / arc(camber(v)) * set, an = a + S * tw * .7 * v;
                return luff(v).add(q.set(-Math.cos(an) * w, -.05 * (1 - v) + ease * .45 * (1 - v) * (1 - v), Math.sin(an) * w));
            };
            drift = mix(.40, .46, full);
        } else {
            const gen = type === 'gennaker';
            tack = P(h.tack);
            head = this.mast(h.head[0]).addScaledVector(this.AFT, h.head[1]);
            head.z += gen ? .30 * S : 0;
            const cam = gen ? mix(.20, .42, full) : mix(.125, .34, full), bow = gen ? mix(1.0, 1.45, ease) : mix(.10, .5, ease), k = arc(cam);
            const out = gen ? new V3(.967, 0, .255 * S) : new V3(.755, 0, .655 * S), rise = gen ? mix(1.1, 2.0, ease) : mix(.52, .95, ease), ex = gen ? 2.13 : 1.5;
            const top = head.clone();
            luff = v => tack.clone().lerp(top, v).addScaledVector(out, bow * Math.sin(Math.PI * Math.pow(v, .85)) * (1 - .5 * collapse));
            leech = v => {
                const w = W(v) / k * set, an = a + (gen ? sgn : S) * tw * v, l = luff(v);
                const e = l.clone().add(q.set(-Math.cos(an) * w, rise * Math.pow(1 - v, ex) - (gen ? .35 * Math.sin(Math.PI * v) : 0), Math.sin(an) * w));
                if (gen && fold > .001) {
                    // round the front of the forestay, just behind the luff
                    const stay = this.stem.x + this.stay.x * (e.y - this.stem.y) / this.stay.y, x = mix(l.x, stay, .55);
                    e.x = mix(e.x, x, Math.sqrt(1 - across * across));
                    e.z = mix(0, e.z, across);
                }
                return e;
            };
            camber = v => cam * (1 + .15 * Math.sin(Math.PI * v));
            drift = mix(gen ? .42 : .40, .46, full);
        }
        sail.shape(luff, leech, camber, drift, S, { luff: type === 'gennaker' ? Math.max(collapse, .4 * fold) : collapse, time: t, rate: flap * (type === 'gennaker' ? .55 : .9), fold: type === 'gennaker' ? fold : 0, cloth: v => W(v) * set, to: -b.passTo });
        const clew = leech(0), R = this.rig;
        if (type === 'jib') {
            const cr = P(R.jibCar, sgn), ld = P(R.jibLead, sgn), wi = P(R.winch, sgn);
            L.rope([clew, cr, ld, wi], .005, WHITE);
            const c2 = P(R.jibCar, -sgn), front = P([R.mastBase[0] + .18, clew.y - .25, -sgn * .12]);
            L.slack(clew, front, .10, .005, WHITE, 4);
            L.slack(front, c2, .12, .005, WHITE, 4);
            L.rope([c2, P(R.jibLead, -sgn), P(R.winch, -sgn)], .005, WHITE);
            for (const v of [.22, .48, .72]) {
                const p = sail.at(.16, v, new V3()), d = sail.at(.35, v, new V3()).sub(p).normalize(), n = new V3(-d.z, 0, d.x).multiplyScalar(-sgn);
                // leeward and windward yarns
                this.yarn(p.clone().addScaledVector(n, .02), d, o.headAlpha > 1.28 ? 1 : 0, sgn > 0 ? GREEN : RED, .26, v * 7);
                this.yarn(p.clone().addScaledVector(n, -.02), d, o.headAlpha < .72 ? 1 : 0, sgn > 0 ? RED : GREEN, .26, v * 7 + 2);
            }
        } else {
            const bl = P(R.sheetBlock, sgn), other = P(R.sheetBlock, -sgn), col = type === 'gennaker' ? RED : BLUE;
            L.slack(clew, bl, .03 + .5 * collapse, .006, col, 6);
            L.rope([bl, P(R.winch, sgn)], .006, col);
            L.seg(bl.clone().add(q.set(0, .035, 0)), bl.clone().add(new V3(0, -.035, 0)), .035, BLACK);
            const f = P(h.lazy), g = P(R.lazyGuide, -sgn);
            L.slack(clew, f, .9, .005, col, 8);
            L.slack(f, g, .15, .005, col, 4);
            L.slack(g, other, .08, .005, col, 5);
            L.seg(tack, this.sprit, .0045, WHITE);
            L.seg(head, this.mast(R.halyard).addScaledVector(this.AFT, -.09), .0045, BLUE);
            if (type === 'gennaker') {
                for (let i = 0; i < 16; i++) {
                    L.seg(luff(i / 16), luff((i + 1) / 16), .008, GREEN);
                    L.seg(leech(i / 16), leech((i + 1) / 16), .008, RED);
                }
            } else {
                const d = head.clone().sub(tack).normalize();
                L.seg(tack.clone().addScaledVector(d, -.11), tack.clone().addScaledVector(d, -.03), .075, BLACK);
                L.seg(head, head.clone().addScaledVector(d, .07), .03, BLACK);
            }
        }
    }
}
