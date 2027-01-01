import * as THREE from 'three';
import boatFile from '#boat/boat.glb';
import boatData from '#boat/boat.js';
import { Boat, DEG } from './physics.js';
import { Sky, coast } from './sky.js';
import { Ocean, Wind } from './ocean.js';
import { Arrows } from './arrows.js';
import { BoatView } from './boat.js';
import { Panel } from './ui.js';
import { Route } from './route.js';
import { Tour } from './tour.js';
import { Phone } from './phone.js';
import { Course } from './course.js';
import { Track } from './track.js';
import { tr } from './i18n.js';

const STEP = 1 / 60, VIEW = boatData.view;
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
let ratio = Math.min(window.devicePixelRatio, 1.5);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, .12, 16000);
const env = { tws: 7, twd: 225 * DEG, gust: .45, hs: .6 };
const sky = new Sky(renderer), wind = new Wind(), ocean = new Ocean(renderer, sky, wind), boat = new Boat(), view = new BoatView(), arrows = new Arrows(ocean, wind);
const land = coast(sky);
wind.dir = env.twd;
wind.speed = env.tws;
scene.add(sky.dome, sky.light, sky.light.target, ocean.mesh, land, view.root, arrows.mesh);
sky.light.layers.enable(1);
sky.set(scene);

const world = { wind: (n, e) => wind.at(n, e), height: (n, e) => ocean.height(n, e), hs: env.hs };
const cam = { mode: 'tour', view: 'drone', seat: 'auto', side: null, az: 0, el: 0, dist: 1, zoom: 1, yaw: 0, tilt: 0, pos: null, head: 0, look: null, heel: 0, pitch: 0 };
const state = { log: 0, paused: false };
let last = 0, acc = 0, slow = 0, count = 0;

const tour = new Tour(cam);
function startRoute() {
    boat.control.autoTrim = document.getElementById('autotrim').checked = true;
    route.start(env.twd, env.tws);
}

function recenter() {
    if (cam.view !== 'helm') {
        // in the course from right astern and further back, clear of the coach
        const [az, el, far] = course.on ? [180, 12, 1.7] : [152, 9, 1];
        Object.assign(cam, { zoom: 1, az: az * DEG * (Math.sign(boat.out.awa) || 1), el: el * DEG, dist: VIEW.distance * far });
    } else {
        Object.assign(cam, { yaw: 0, tilt: 0 });
    }
    tour.hold();
}

function setCamera(mode) {
    // the tour sails by itself
    if (mode === 'tour' && course.on) {
        course.leave();
        return;
    }
    cam.mode = mode;
    cam.view = mode === 'helm' ? 'helm' : 'drone';
    document.getElementById('seat').hidden = mode !== 'helm';
    panel.check('camera', mode);
    if (mode === 'tour') {
        phone.still();
        tour.start();
        startRoute();
    } else {
        route.on = false;
    }
    if (mode === 'helm') { Object.assign(cam, { yaw: 0, tilt: 0, side: null }); }
}

function reset() {
    boat.reset(env.twd - 45 * DEG);
    Object.assign(boat.control, { pilot: 'awa', target: 30 * DEG, wheel: 0, mainSheet: .85, headSheet: 1, jibSide: 0, traveller: -.15 });
    panel.check('pilot', 'awa');
    state.log = 0;
    track.clear();
    cam.pos = null;
    recenter();
    if (cam.mode === 'tour') { setCamera('tour'); }
}

function pause() {
    state.paused = !state.paused;
    document.getElementById('pause').setAttribute('aria-pressed', state.paused);
}

// everything folds away but the boat speed
function fold() {
    document.body.classList.toggle('folded');
    canvas.focus();
}
document.getElementById('fold').addEventListener('click', fold);
document.getElementById('mini').addEventListener('click', fold);

const page = document.documentElement;
// what lies below the buttons moves down when they wrap
const topbar = document.getElementById('topbar');
new window.ResizeObserver(() => page.style.setProperty('--bar', topbar.offsetHeight + 'px')).observe(topbar);

// older iPads only know the prefixed names, iPhones have neither
const full = document.getElementById('full');
const isFull = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
// from the home screen it already fills the screen
full.hidden = navigator.standalone || !(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const enter = () => (page.requestFullscreen || page.webkitRequestFullscreen).call(page);
// iPads close full screen on a quick swipe down and no page can stop it, they also claim to be Macs
const iPad = /iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
const homeBox = document.getElementById('homeBox');
document.getElementById('homeClose').addEventListener('click', () => homeBox.close());
homeBox.addEventListener('close', () => canvas.focus());
document.getElementById('homeFull').addEventListener('click', () => {
    homeBox.close();
    enter();
});
full.addEventListener('click', () => {
    if (isFull()) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else if (iPad) {
        homeBox.showModal();
        return;
    } else {
        enter();
    }
    canvas.focus();
});
['fullscreenchange', 'webkitfullscreenchange'].forEach(e => document.addEventListener(e, () => full.setAttribute('aria-pressed', isFull())));

let seaTimer = 0;
const panel = new Panel(boat, env, {
    camera: setCamera, recenter, reset, pause,
    seat: v => { cam.seat = v; },
    // the user takes the helm or trims: the tour ends in the view it happens to be in
    takeOver: () => {
        course.take();
        if (cam.mode !== 'tour') { return; }
        route.on = false;
        cam.mode = cam.view;
        document.getElementById('seat').hidden = cam.mode !== 'helm';
        panel.check('camera', cam.mode);
        panel.say(tr('Rutten avbruten, du seglar'));
    },
    sea: () => {
        clearTimeout(seaTimer);
        seaTimer = setTimeout(() => ocean.setSea(env.hs, env.twd), 250);
    }
});

const track = new Track(boat, env);
const course = new Course(boat, env, {
    fresh: () => track.clear(),
    enter: () => {
        route.on = false;
        if (state.paused) { pause(); }
        setCamera('drone');
        // centred once the boat is in place
        cam.dist = 0;
    },
    leave: () => {
        document.getElementById('autotrim').checked = boat.control.autoTrim = true;
        setCamera('drone');
        panel.setReef(0);
        panel.setHead('jib');
        reset();
    },
    place: () => {
        boat.step(STEP, world);
        cam.pos = null;
        if (cam.view === 'helm' || !cam.dist) { recenter(); }
    },
    sea: (tws, hs, gust) => {
        panel.weather(tws, hs, gust);
        wind.speed = tws;
    },
    say: t => panel.say(t)
});

const phone = new Phone(boat, env, panel, {
    fold, course, pause, reset,
    paused: () => state.paused,
    look: (dx, dy, f) => {
        tour.hold();
        // away from the image itself the eyes on board follow the finger
        look(cam.view === 'helm' ? -dx : dx, dy);
        zoom(f);
    },
    // radians to the right and up, as if the phone were the camera
    aim: (right, up) => {
        if (cam.view === 'helm') { look(-right / .0035, up / .003); } else { look(right / .0055, -up / .004); }
    }
});

const route = new Route(boat, {
    turn: kind => panel.sail(kind),
    pilot: mode => {
        boat.control.pilot = mode;
        panel.check('pilot', mode);
    },
    head: type => panel.setHead(type),
    reef: i => panel.setReef(i)
});

// ---------------------------------------------------------------- links: #drone, #helm, #course, #course-3, the tour without
let linked = location.hash;
function follow() {
    linked = location.hash;
    const [, mode, lesson] = linked.match(/^#(drone|helm|course)(?:-(\d+))?$/) || [0, 'tour'];
    if (mode === 'course') {
        course.open(lesson - 1);
        return;
    }
    if (course.on) { course.leave(); }
    setCamera(mode);
}
function link() {
    const hash = course.on ? '#course' + (course.intro ? '' : '-' + (course.lesson + 1)) : cam.mode === 'tour' ? '' : '#' + cam.mode;
    if (hash === linked) { return; }
    linked = hash;
    history.replaceState(null, '', location.pathname + location.search + hash);
}

// ---------------------------------------------------------------- input
const keys = new Set();
const takeWheel = () => { if (course.on) { course.nudge('wheel', 0); } else { panel.setPilot('manual'); } };
addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey || e.target.type === 'range' && e.key.startsWith('Arrow')) { return; }
    const k = e.key.toLowerCase();
    if (course.on) {
        // steering and sheeting by hand is what is taught
        if (['t', 'g', '+', '-'].includes(k)) { return; }
        if (['arrowup', 'arrowdown', 'z', 'x', 'shift'].includes(k)) {
            keys.add(k);
            e.preventDefault();
            return;
        }
        if (!e.repeat && k === 'c') {
            setCamera(cam.mode === 'helm' ? 'drone' : 'helm');
            return;
        }
    }
    if (['arrowleft', 'arrowright', 'a', 'd'].includes(k)) {
        if (e.target.type === 'radio') { e.target.blur(); }
        keys.add(k);
        takeWheel();
        e.preventDefault();
    } else if (k === ' ' && e.target.tagName !== 'BUTTON' && e.target.type !== 'checkbox') {
        takeWheel();
        boat.control.wheel = course.dial.w = 0;
        e.preventDefault();
    } else if (!e.repeat && k === 't') {
        panel.turn('tack');
    } else if (!e.repeat && k === 'g') {
        panel.turn('gybe');
    } else if (!e.repeat && k === 'c') {
        setCamera({ tour: 'drone', drone: 'helm', helm: 'tour' }[cam.mode]);
    } else if (!e.repeat && (k === '+' || k === '-')) {
        panel.adjust(k === '+' ? 10 : -10);
    } else if (!e.repeat && k === 'i') {
        fold();
    }
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
const touches = new Map();
canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('drag');
    touches.set(e.pointerId, [e.clientX, e.clientY]);
});
const zoom = f => {
    tour.hold();
    if (cam.view !== 'helm') {
        const d = THREE.MathUtils.clamp(cam.dist * f, 8, 120);
        cam.zoom = THREE.MathUtils.clamp(cam.zoom * d / cam.dist, .4, 4);
        cam.dist = d;
    } else { cam.fov = THREE.MathUtils.clamp((cam.fov || 70) * f, 28, 85); }
};
const look = (dx, dy) => {
    if (cam.view !== 'helm') {
        cam.az += dx * .0055;
        cam.el = THREE.MathUtils.clamp(cam.el + dy * .004, -.04, 1.45);
    } else {
        cam.yaw += dx * .0035;
        cam.tilt = THREE.MathUtils.clamp(cam.tilt + dy * .003, -1.1, 1.3);
    }
};
canvas.addEventListener('pointermove', e => {
    const p = touches.get(e.pointerId);
    if (!p) { return; }
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    if (touches.size === 2) {
        const o = [...touches.entries()].find(([id]) => id !== e.pointerId)[1];
        zoom(Math.hypot(p[0] - o[0], p[1] - o[1]) / Math.max(Math.hypot(e.clientX - o[0], e.clientY - o[1]), 1));
    } else { look(dx, dy); }
    p[0] = e.clientX;
    p[1] = e.clientY;
});
const letGo = id => {
    touches.delete(id);
    if (!touches.size) { canvas.classList.remove('drag'); }
    if (canvas.hasPointerCapture(id)) { canvas.releasePointerCapture(id); }
};
for (const n of ['pointerup', 'pointercancel']) { canvas.addEventListener(n, e => letGo(e.pointerId)); }
// a mouse button released outside the window may never be reported, least of all in an iframe
let mouse = null;
canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { mouse = e.pointerId; } });
document.addEventListener('pointermove', e => {
    if (e.pointerId === mouse && touches.has(mouse) && (!e.buttons || e.clientX < 0 || e.clientY < 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight)) { letGo(mouse); }
}, true);
addEventListener('blur', () => letGo(mouse));
canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * .0012));
}, { passive: false });

function steer(dt) {
    const s = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
    if (s && boat.control.pilot === 'manual') { boat.control.wheel = THREE.MathUtils.clamp(boat.control.wheel + s * dt * .75, -1, 1); }
    if (!course.on) { return; }
    if (s || course.demo || boat.control.pilot !== 'manual' || course.locked || phone.steering()) { course.dial.w = 0; } else if (!course.dial.held()) { course.dial.roll(boat, dt); }
    const held = (a, b) => (keys.has(a) ? 1 : 0) - (keys.has(b) ? 1 : 0), ease = held('arrowup', 'arrowdown'), d = (keys.has('shift') ? -1 : 1) * dt * .8;
    if (ease) {
        course.nudge('sheet', ease * dt * .4);
        course.nudge('main', ease * dt * .4);
    }
    if (keys.has('z')) { course.haul(-1, d); }
    if (keys.has('x')) { course.haul(1, d); }
}

// ---------------------------------------------------------------- cameras
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), quat = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YZX');
function moveCamera(dt) {
    const p = view.root.position;
    if (cam.view !== 'helm') {
        if (!cam.pos) {
            cam.pos = p.clone();
            cam.head = boat.heading;
        }
        const k = 1 - Math.exp(-dt / .5);
        cam.pos.x += (p.x - cam.pos.x) * Math.min(k * 3, 1);
        cam.pos.z += (p.z - cam.pos.z) * Math.min(k * 3, 1);
        cam.pos.y += (p.y * .5 - cam.pos.y) * k;
        cam.head += Math.atan2(Math.sin(boat.heading - cam.head), Math.cos(boat.heading - cam.head)) * (1 - Math.exp(-dt / 1.4));
        const a = cam.head + cam.az, ce = Math.cos(cam.el);
        const near = THREE.MathUtils.smoothstep(cam.dist, 8, 24), ly = 2 + (VIEW.height - 2) * near;
        camera.position.set(cam.pos.x + Math.cos(a) * ce * cam.dist, cam.pos.y + 1.2 + ly * .3 + Math.sin(cam.el) * cam.dist, cam.pos.z + Math.sin(a) * ce * cam.dist);
        camera.position.y = Math.max(camera.position.y, ocean.height(camera.position.x, camera.position.z) + .7);
        camera.up.set(0, 1, 0);
        camera.lookAt(cam.pos.x, cam.pos.y + ly, cam.pos.z);
        camera.fov = 42;
    } else {
        const up = Math.sign(boat.filt ? boat.filt.awa : 1) || 1, want = cam.seat === 'lee' ? -up : up;
        cam.side = cam.side === null ? want : cam.side + THREE.MathUtils.clamp(want - cam.side, -dt * .9, dt * .9);
        const side = Math.sin(cam.side * Math.PI / 2);
        // eye of a helmsman on the coaming, abreast of the wheel; crouches when changing side
        const crouch = 1 - side * side;
        tmp.set(VIEW.helm[0] + crouch * .15, VIEW.helm[1] - crouch * .05, side * VIEW.helm[2]);
        view.root.localToWorld(tmp);
        camera.position.copy(tmp);
        const k = 1 - Math.exp(-dt / .25);
        cam.heel += (boat.heel * .45 - cam.heel) * k;
        cam.pitch += (boat.pitch * .55 - cam.pitch) * k;
        eul.set(cam.heel, -boat.heading, cam.pitch);
        quat.setFromEuler(eul);
        const yaw = -cam.yaw - side * .22, t = cam.tilt - .04;
        tmp2.set(Math.cos(yaw) * Math.cos(t), Math.sin(t), Math.sin(yaw) * Math.cos(t)).applyQuaternion(quat);
        camera.up.set(0, 1, 0).applyQuaternion(quat);
        camera.lookAt(tmp2.add(camera.position));
        camera.fov = cam.fov || 70;
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
}

function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) { return; }
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
}
// resizing clears the canvas, so do it right before drawing
let resized = false;
new window.ResizeObserver(() => { resized = true; }).observe(canvas);

// dissolve from the last picture of the old take to the new one
const fade = document.getElementById('fade');
function dissolve() {
    fade.width = canvas.width;
    fade.height = canvas.height;
    fade.getContext('2d').drawImage(canvas, 0, 0);
    fade.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, easing: 'ease-in-out' });
}

function simulate(dt) {
    acc = Math.min(acc + dt, .12);
    while (acc >= STEP) {
        wind.step(STEP, env.tws, env.twd, env.gust);
        ocean.step(STEP);
        world.hs = env.hs * ocean.fade;
        steer(STEP);
        route.step(STEP, env.tws);
        course.tick(STEP);
        track.tick(STEP);
        boat.step(STEP, world);
        state.log += Math.max(boat.u, 0) * STEP;
        acc -= STEP;
    }
}

function render(dt, real = dt) {
    view.update(dt, boat);
    view.root.updateMatrixWorld(true);
    moveCamera(real);
    sky.follow(view.root.position);
    land.position.set(boat.n, 0, boat.e);
    ocean.update(Math.max(dt, 1e-4), boat, view.root.matrixWorld, camera);
    arrows.update(dt, course.on, boat, camera.position);
    ocean.renderMirror(scene, camera, view.root.position.y * .6);
    renderer.render(scene, camera);
    if (cam.mode === 'tour') {
        if (touches.size) { tour.hold(); }
        // keep the camera still while tacking and gybing
        if (tour.step(real, boat.turn && !state.paused)) {
            dissolve();
            tour.cut(Math.sign(boat.out.awa) || 1);
        }
    }
}

function frame(ms) {
    requestAnimationFrame(frame);
    const dt = Math.min((ms - last) / 1000, .1);
    last = ms;
    if (dt <= 0) { return; }
    if (!state.paused) { simulate(dt); }
    if (resized) {
        resized = false;
        resize();
    }
    render(state.paused ? 0 : dt, dt);
    panel.update(dt, state);
    course.update(dt);
    track.draw(dt);
    link();
    phone.update(dt);
    // trade resolution for frame rate on slower machines
    slow += dt;
    if (++count === 90) {
        const ms1 = slow / 90 * 1000;
        if (ms1 > 26 && ratio > .7) {
            ratio = Math.max(ratio * .85, .7);
            resize();
        }
        slow = count = 0;
    }
}

view.anisotropy = renderer.capabilities.getMaxAnisotropy();
view.load(boatFile.buffer.slice(boatFile.byteOffset, boatFile.byteOffset + boatFile.byteLength)).then(() => {
    ocean.setHull(view.hull);
    ocean.build(env.hs, env.twd);
    ocean.fade = 1;
    reset();
    recenter();
    resize();
    for (let i = 0; i < 900; i++) { simulate(STEP); }
    follow();
    addEventListener('hashchange', follow);
    document.getElementById('loading').remove();
    // handle for automated checks
    window.sim = { boat, env, cam, ocean, wind, panel, state, view, renderer, sky, scene, camera, route, tour, phone, course, simulate, render, setCamera };
    requestAnimationFrame(t => {
        last = t;
        requestAnimationFrame(frame);
    });
}).catch(e => {
    document.getElementById('loading').textContent = tr('Kunde inte starta: ') + e.message;
    throw e;
});
