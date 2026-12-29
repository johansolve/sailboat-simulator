import * as THREE from 'three';

export const LIGHTS = {
    dag: { name: 'Dag', el: 36, az: 1.0, sun: [1, .95, .86], power: 4.2, zenith: [.075, .20, .52], horizon: [.50, .66, .82], cloud: .46, cloudCol: [1.05, 1.06, 1.08], exposure: .82 },
    kvall: { name: 'Kväll', el: 9, az: .9, sun: [1, .60, .30], power: 3.4, zenith: [.075, .14, .32], horizon: [.88, .58, .38], cloud: .50, cloudCol: [1.0, .72, .55], exposure: .95 },
    mulet: { name: 'Mulet', el: 48, az: 1.0, sun: [1, .98, .95], power: .9, zenith: [.36, .42, .48], horizon: [.62, .67, .71], cloud: .92, cloudCol: [.62, .66, .70], exposure: .92 }
};

export const SKY_GLSL = /* glsl */`
uniform vec3 uSun, uSunCol, uZenith, uHorizon, uCloudCol;
uniform float uCloud;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
    float a = .5, s = 0.;
    for (int i = 0; i < 6; i++) { s += a * vn(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= .5; }
    return s;
}
vec3 skyColor(vec3 d, float disc) {
    float y = max(d.y, 0.), m = max(dot(d, uSun), 0.);
    vec3 c = mix(uHorizon, uZenith, 1. - exp(-y * 3.6));
    c += uSunCol * (.10 * pow(m, 6.) + .22 * pow(m, 48.)) * (1. - .6 * uCloud);
    if (d.y > .004) {
        vec2 p = d.xz / (d.y + .10) * 1.15;
        float n = fbm(p + 7.3), n2 = fbm(p + 7.3 + uSun.xz * .16);
        float a = smoothstep(1. - uCloud - .08, 1. - uCloud + .24, n) * smoothstep(.004, .13, d.y);
        float lit = clamp(.72 + (n - n2) * 2.4, .35, 1.25);
        vec3 cc = uCloudCol * lit + uSunCol * .35 * pow(m, 10.) * (1. - a);
        c = mix(c, mix(cc, uHorizon, exp(-d.y * 9.)), a * .92);
        disc *= 1. - .93 * a;
    }
    return c + uSunCol * disc * smoothstep(.99985, .99993, dot(d, uSun)) * 90.;
}`;

export class Sky {
    constructor(renderer) {
        this.renderer = renderer;
        this.uniforms = {
            uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
            uHorizon: { value: new THREE.Color() }, uCloudCol: { value: new THREE.Color() }, uCloud: { value: .4 }
        };
        const vs = 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.); gl_Position = p.xyww; }';
        const mk = (disc, tm) => new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
            uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, vertexShader: vs, toneMapped: tm,
            fragmentShader: `varying vec3 vD; ${SKY_GLSL} void main() { gl_FragColor = vec4(skyColor(normalize(vD), ${disc}), 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            }`
        }));
        this.dome = mk('1.', true);
        this.dome.frustumCulled = false;
        this.dome.renderOrder = -10;
        this.probe = new THREE.Scene();
        const inner = mk('0.', false);
        inner.frustumCulled = false;
        this.probe.add(inner);
        this.cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
        this.cubeCam = new THREE.CubeCamera(.1, 10, this.cube);
        this.light = new THREE.DirectionalLight(0xffffff, 3);
        this.light.castShadow = true;
        this.light.shadow.mapSize.set(3072, 3072);
        Object.assign(this.light.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 70 });
        this.light.shadow.bias = -.0004;
        this.light.shadow.normalBias = .045;
        this.pmrem = new THREE.PMREMGenerator(renderer);
    }

    set(key, scene) {
        const p = LIGHTS[key], el = p.el * Math.PI / 180, u = this.uniforms;
        u.uSun.value.set(Math.cos(el) * Math.cos(p.az), Math.sin(el), Math.cos(el) * Math.sin(p.az));
        u.uSunCol.value.setRGB(...p.sun).multiplyScalar(p.power / 3);
        u.uZenith.value.setRGB(...p.zenith);
        u.uHorizon.value.setRGB(...p.horizon);
        u.uCloudCol.value.setRGB(...p.cloudCol);
        u.uCloud.value = p.cloud;
        this.light.color.setRGB(...p.sun);
        this.light.intensity = p.power;
        this.renderer.toneMappingExposure = p.exposure;
        this.cubeCam.update(this.renderer, this.probe);
        if (this.env) { this.env.dispose(); }
        this.env = this.pmrem.fromCubemap(this.cube.texture);
        scene.environment = this.env.texture;
    }

    follow(p) {
        this.light.target.position.set(p.x, p.y + 6.5, p.z);
        this.light.position.copy(this.uniforms.uSun.value).multiplyScalar(35).add(this.light.target.position);
        this.light.target.updateMatrixWorld();
    }
}

// Low granite coast far away
export function coast(sky) {
    const n = 720, pos = [], idx = [], R = 7200;
    const f = (a, k, p) => Math.sin(a * k + p);
    for (let i = 0; i <= n; i++) {
        const a = i / n * 2 * Math.PI;
        const land = Math.max(0, .55 + .8 * Math.cos(a - 1.9) + .25 * f(a, 5, 1) + .15 * f(a, 11, 2));
        const h = Math.max(0, land * (22 + 10 * f(a, 17, 0) + 7 * f(a, 41, 1) + 4 * f(a, 97, 2) + 2 * f(a, 211, 4)));
        pos.push(R * Math.cos(a), -4, R * Math.sin(a), R * Math.cos(a), h - (h > 0 ? 0 : 4), R * Math.sin(a));
        if (i < n) { idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        uniforms: sky.uniforms, side: THREE.DoubleSide,
        vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec3 vP; ${SKY_GLSL} void main() {
            vec3 land = mix(vec3(.05, .075, .05), vec3(.16, .14, .12), smoothstep(.45, .6, fbm(vec2(atan(vP.z, vP.x) * 160., vP.y * .12)))) * (uSunCol * .5 + uZenith * .6);
            vec3 c = mix(land, skyColor(normalize(vec3(vP.x, 60., vP.z)), 0.), .60);
            gl_FragColor = vec4(c, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
        }`
    }));
    m.frustumCulled = false;
    return m;
}
