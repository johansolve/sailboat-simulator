// The phone remote: a wheel, keys and readings for the simulator on the big screen
import { DEG, HEADSAILS, KN, RUDDER_MAX, polar as polarSpeed, wrap } from './physics.js';
import { BUSY, FULL, Link, NO_HOST, REPLACED, TOO_MUCH, secret } from './link.js';
import { lang, noRelay, num, tr, translatePage } from './i18n.js';

translatePage();
const $ = id => document.getElementById(id), clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const TURN = .7 * 360, RUDDER = RUDDER_MAX / DEG;   // wheel degrees to full rudder, rudder degrees
const START = { momentum: .2, friction: 10, water: 50, notch: 8, wind: 7, gust: 40, sound: true, dial: true, knots: lang !== 'sv' };
const set = { ...START };
try { Object.assign(set, JSON.parse(localStorage.getItem('remote'))); } catch { /* defaults */ }
const save = () => { try { localStorage.setItem('remote', JSON.stringify(set)); } catch { /* not remembered */ } };

// --- the boat as the simulator last described her, eased from one message to the next
const SMOOTH = ['u', 'tws', 'aws', 'heel', 'vmg', 'wheel', 'boom', 'headAngle'], ANGLES = ['hdg', 'awa', 'twa', 'twd'];
const boat = { u: 0, hdg: 0, awa: 0, twa: 0, twd: 0, tws: 0, aws: 0, heel: 0, vmg: 0, wheel: 0, pilot: 'awa', target: 0, turn: 0, head: 'jib', reef: 0, boom: 0, reefPos: 0, headType: 'jib', headSet: 1, headAngle: 0 };
let news = null, own = false, grabbed = 0, heard = 0, sent = 0, count = Date.now(), grip = 0, lastWheel = null;
let me = null;
try { me = localStorage.getItem('remoteId'); } catch { /* a new one each time */ }
if (!me) {
    me = secret();
    try { localStorage.setItem('remoteId', me); } catch { /* not remembered */ }
}
const wait = (text, retry = false) => {
    $('wait').hidden = !text;
    $('waitText').textContent = text ? tr(text) : '';
    $('retry').hidden = !retry;
};
const room = location.hash.slice(1);
let link = null, over = false, direct = false, missing = 0;
const GIVE_UP = 5 * 60e3;
function connect() {
    over = false;
    missing = 0;
    wait('Ansluter …');
    link = new Link('phone', room, me, {
        message: receive,
        peer: on => {
            news = null;
            lastWheel = null;
            if (!on && !over) { wait('Tappade kontakten, försöker igen …'); }
        },
        closed: (code, final) => {
            if (over || link && link.direct) { return; }
            // a session that ended while the phone was away never comes back
            missing = code === NO_HOST ? missing || Date.now() : 0;
            const gone = !!missing && Date.now() - missing > GIVE_UP;
            over = final || gone;
            if (gone) { link.close(); }
            if (over) { sleep(); }
            const why = { [FULL]: noRelay(), [NO_HOST]: 'Väntar på simulatorn. Skanna en ny kod om det dröjer.', [BUSY]: 'Någon annan styr redan. Be dem koppla från.', [REPLACED]: 'Fjärrkontrollen är öppen i en annan flik.', [TOO_MUCH]: 'För mycket trafik, anslutningen stängdes.' };
            wait(why[code] || 'Tappade kontakten, försöker igen …', over || code === FULL);
        }
    });
}
function receive(m) {
    if (m.bye) {
        over = true;
        link.close();
        sleep();
        wait('Bortkopplad. Skanna en ny kod i simulatorn.');
        return;
    }
    const first = !news;
    // the tour was started on the computer
    if (aiming && news && news.view !== 'tour' && m.view === 'tour') { setAim(false); }
    news = m;
    heard = performance.now();
    if (first) {
        for (const k of [...SMOOTH, ...ANGLES]) { boat[k] = m[k]; }
        // reloaded while steering: take the wheel as she left it
        if (m.own && !own) { follow(); }
        own = m.own;
        wait('');
    }
    for (const k in m) { if (!SMOOTH.includes(k) && !ANGLES.includes(k) && k !== 'own') { boat[k] = m[k]; } }
    // give a fresh grip of the wheel time to get through before believing that someone else has it
    if (!m.own && !wheel.hand && heard - grabbed > 900) { own = false; }
    if (own) { boat.pilot = 'manual'; }
    for (const id of ['wind', 'gust']) {
        if (set[id] !== m[id] && heard - (changed[id] || 0) > 1500) {
            set[id] = m[id];
            sliders();
        }
    }
    lamps();
}
const send = (what, v) => {
    link.send({ do: what, v, n: ++count, grip });
    sent = performance.now();
};
const grab = () => {
    own = true;
    grip = ++count;
    lastWheel = null;
    grabbed = performance.now();
    boat.pilot = 'manual';
};
function ease(dt) {
    if (!news) { return; }
    const k = 1 - Math.exp(-dt / (link.direct ? .12 : .3));
    for (const q of SMOOTH) { boat[q] += (news[q] - boat[q]) * k; }
    for (const q of ANGLES) { boat[q] = wrap(boat[q] + wrap(news[q] - boat[q]) * k); }
}
// the wheel goes out as it turns, sparsely over the relay, and a sign of life in between
function report(now) {
    if (!news) { return; }
    // the last word may have been lost with the old line
    if (link.direct !== direct) {
        direct = link.direct;
        lastWheel = null;
    }
    const v = Math.round(shown() / TURN * 1000) / 1000;
    if (own && v !== lastWheel && now - sent > (link.direct ? 30 : 100)) {
        lastWheel = v;
        send('wheel', v);
    } else if (now - sent > 2000) {
        send('alive');
    }
    if (swipe.some(s => Math.abs(s) > .1) && now - swiped > (link.direct ? 30 : 100)) {
        send('look', swipe.map(s => Math.round(s * 100) / 100));
        swipe = [0, 0, 0, 0, 0];
        swiped = now;
    }
    if (now - heard > 3000) { wait('Väntar på simulatorn. Skanna en ny kod om det dröjer.'); } else if (!$('wait').hidden && !over) { wait(''); }
}

// --- sound and vibration, phones allow them after the first touch
let audio = null;
const wake = () => {
    audio = audio || new window.AudioContext();
    if (audio.state !== 'running') { audio.resume(); }
};
const click = (f, len, vol, buzz) => {
    if (navigator.vibrate) { navigator.vibrate(buzz); }
    if (!set.sound || !audio || audio.state !== 'running') { return; }
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.type = 'triangle';
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f / 3, t + len);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(.001, t + len);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(t + len);
};
for (const type of ['pointerup', 'touchend', 'click']) { document.addEventListener(type, wake); }

// --- wheel: angle and speed in degrees. The notch is a dead band round amidships, outside the 0.7 turns
const wheel = { a: 0, w: 0, hand: null };
const MAX = () => TURN + set.notch;
const shown = () => Math.sign(wheel.a) * Math.max(Math.abs(wheel.a) - set.notch, 0);
const move = d => {
    const old = wheel.a, was = shown(), end = MAX();
    wheel.a = clamp(old + d, -end, end);
    const is = shown();
    if (was !== 0 && (is === 0 || is * was < 0)) { click(1300, .03, .35, 12); }
    if (Math.abs(wheel.a) === end && Math.abs(old) < end) { click(150, .09, .8, 35); }
};
const polar = e => {
    const r = $('wheel').getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    return { a: Math.atan2(y, x) / DEG, r: Math.hypot(x, y) / Math.min(r.width, r.height) * 2 };
};
$('wheel').addEventListener('pointerdown', e => {
    const p = polar(e);
    if (p.r > 1.08 || p.r < .2) { return; }
    try { $('wheel').setPointerCapture(e.pointerId); } catch { /* already lifted */ }
    grab();
    // a second hand takes over from the first
    wheel.hand = { id: e.pointerId, a: p.a, log: [] };
    wheel.w = 0;
});
$('wheel').addEventListener('pointermove', e => {
    const h = wheel.hand;
    if (!h || h.id !== e.pointerId) { return; }
    const p = polar(e), d = wrap((p.a - h.a) * DEG) / DEG;
    h.a = p.a;
    if (p.r < .15) { return; }
    move(d);
    h.log.push([e.timeStamp, d]);
});
const release = e => {
    const h = wheel.hand;
    if (!h || h.id !== e.pointerId) { return; }
    // speed over the last moments, none if the hand had stopped
    const log = h.log.filter(([t]) => e.timeStamp - t < 90);
    wheel.w = log.length > 1 && set.momentum ? clamp(log.reduce((s, [, d]) => s + d, 0) / Math.max((e.timeStamp - log[0][0]) / 1000, .02), -900, 900) : 0;
    wheel.hand = null;
};
for (const type of ['pointerup', 'pointercancel']) { $('wheel').addEventListener(type, release); }

function follow() {
    const a = boat.wheel * TURN;
    wheel.a = a + Math.sign(a) * set.notch;
}
function spin(dt) {
    if (!own) {
        follow();
        return;
    }
    if (!wheel.hand) {
        // the flow trails the blade back to 0
        const off = shown() / TURN * RUDDER, push = -clamp(off, -15, 15) * set.water * .9 * (boat.u / 3) ** 2;
        // dry friction fades close to the resting place, or the wheel would stop short of it
        const drag = set.friction * 10 * Math.min(Math.abs(off) / 6, 1) * dt;
        wheel.w = (wheel.w + push * dt) * Math.exp(-dt / Math.max(set.momentum, .01));
        wheel.w -= clamp(wheel.w, -drag, drag);
        const old = Math.abs(wheel.a);
        move(wheel.w * dt);
        if (Math.abs(wheel.a) === MAX() && old < MAX()) { wheel.w *= -.2; }
        // slow enough to be caught by the notch
        if (set.notch && shown() === 0 && Math.abs(wheel.w) < 40) { wheel.w = 0; }
    }
}

// --- keys: the finger has to flip a real switch for an iPhone to tick, so each key is covered by one
const keys = (id, names, act) => {
    $(id).innerHTML = names.map(tr).map((n, i) => `<div class="key"><span>${n}</span><input type="checkbox" switch id="${id}${i}" aria-label="${n}"></div>`).join('');
    $(id).addEventListener('change', e => {
        if (navigator.vibrate) { navigator.vibrate(12); }
        act(+e.target.id.slice(id.length));
        lamps();
    });
};
// the switch follows the lamp, for screen readers
const lamp = (k, on) => {
    k.classList.toggle('on', on);
    k.querySelector('input').checked = on;
};
const light = (id, i) => [...$(id).children].forEach((k, j) => lamp(k, j === i));
const MODES = ['manual', 'compass', 'awa'];
const engage = i => {
    if (i) {
        own = false;
        wheel.hand = null;
        send('pilot', MODES[i]);
    } else if (!own) {
        grab();
        wheel.w = 0;
        lastWheel = null;
    }
};
const TABS = ['Styr', 'Segel', 'Väder', 'Vy', 'Känsla'], VIEWS = ['tour', 'drone', 'helm'], SEATS = ['auto', 'lee'], STEPS = [-10, -1, 1, 10], heads = Object.keys(HEADSAILS).filter(h => h !== 'none'), changed = {};
let tab = 0;
keys('tabs', TABS, i => { tab = i; });
keys('course', ['−10°', '−1°', '+1°', '+10°'], i => {
    own = false;
    send('adjust', STEPS[i]);
});
keys('modes', ['Handstyr', 'Kurs', 'Vind'], engage);
// rudder seen from above, the arc ends at full rudder
$('modes0').insertAdjacentHTML('beforebegin', '<svg id="helm" viewBox="-21 -5 42 38" aria-hidden="true"><path d="M-18 21.400A28 28 0 0 0 18 21.400M0 25V31"/><path id="helmBlade" d="M0 0V22"/><circle r="3.500"/></svg>');
$('modes0').parentElement.classList.add('helm');
['compassGoal', 'awaGoal'].forEach((id, i) => $('modes' + (i + 1)).insertAdjacentHTML('beforebegin', `<small id="${id}"></small>`));
keys('turns', ['Slag', 'Gipp'], i => {
    own = false;
    send('turn', i ? 'gybe' : 'tack');
});
keys('heads', [...heads.map(h => HEADSAILS[h].name), 'Inget'], i => send('head', boat.head = heads[i] || 'none'));
keys('reefs', ['Full stor', 'Rev 1', 'Rev 2', 'Ingen stor'], i => send('reef', boat.reef = i));
keys('view', ['Rundtur', 'Drönare', 'Rorsman'], i => {
    // on the tour the boat sails herself
    if (!i) {
        own = false;
        setAim(false);
        swipe = [0, 0, 0, 0, 0];
    }
    send('view', boat.view = VIEWS[i]);
});
keys('seat', ['Lovart', 'Lä', 'Centrera vyn'], i => {
    if (i < 2) { send('seat', boat.seat = SEATS[i]); } else { send('centre'); }
});
// one finger turns the camera, two zoom: collected here and sent from report()
const fingers = new Map(), SWIPE = 1.6;
let swipe = [0, 0, 0, 0, 0], swiped = 0;
$('pad').addEventListener('pointerdown', e => {
    $('pad').setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
});
$('pad').addEventListener('pointermove', e => {
    const p = fingers.get(e.pointerId), now = [e.clientX, e.clientY];
    if (!p) { return; }
    if (fingers.size > 1) {
        const o = [...fingers].find(([id]) => id !== e.pointerId)[1], gap = q => Math.max(Math.hypot(q[0] - o[0], q[1] - o[1]), 20);
        swipe[2] += Math.log(gap(p) / gap(now)) * 100;
    } else {
        // away from the image itself, up means up
        swipe[0] += (now[0] - p[0]) * SWIPE;
        swipe[1] -= (now[1] - p[1]) * SWIPE;
    }
    fingers.set(e.pointerId, now);
});
for (const type of ['pointerup', 'pointercancel']) { $('pad').addEventListener(type, e => fingers.delete(e.pointerId)); }
// or the phone is the camera: follow the direction halfway between its top and its back,
// which never points straight up or down however the phone is held
let aiming = false, aim = null, attempt = 0;
function turned(e) {
    if (e.alpha === null) { return; }
    const [a, b, g] = [e.alpha, e.beta, e.gamma].map(v => v * DEG), sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b), sg = Math.sin(g), cg = Math.cos(g);
    const east = -sa * cb - ca * sg - sa * sb * cg, north = ca * cb - sa * sg + ca * sb * cg, up = (sb - cb * cg) * Math.SQRT1_2;
    const old = aim;
    aim = { right: Math.atan2(east, north), up: Math.asin(clamp(up, -1, 1)), at: performance.now() };
    if (!old && boat.view === 'tour') { send('view', boat.view = 'drone'); }
    if (old && aim.at - old.at < 500) {
        swipe[3] += wrap(aim.right - old.right) / DEG;
        swipe[4] += (aim.up - old.up) / DEG;
    }
}
async function setAim(on) {
    const mine = ++attempt;
    aiming = on;
    aim = null;
    removeEventListener('deviceorientation', turned);
    if (!on) { return; }
    $('padText').textContent = tr('Dra för att vrida, nyp för att zooma');
    try {
        // an iPhone asks, and only right after a tap
        const ask = window.DeviceOrientationEvent.requestPermission;
        if (ask && await ask.call(window.DeviceOrientationEvent) !== 'granted') { throw new Error('denied'); }
        if (mine !== attempt) { return; }
        addEventListener('deviceorientation', turned);
        await new Promise(r => setTimeout(r, 1000));
        if (mine === attempt && !aim) { throw new Error('no sensor'); }
    } catch {
        if (mine !== attempt) { return; }
        setAim(false);
        $('padText').textContent = tr('Mobilen släpper inte fram rörelser');
    }
    lamps();
}
keys('aim', ['Vrid telefonen'], () => { setAim(!aiming); });
$('aim0').insertAdjacentHTML('beforebegin', '<i></i>');
keys('feel', ['Hack', 'Klickljud', 'Vindros', 'Återställ'], i => {
    if (i === 0) { set.notch = set.notch ? 0 : START.notch; }
    if (i === 1) { set.sound = !set.sound; }
    if (i === 2) { set.dial = !set.dial; }
    if (i === 3) { Object.assign(set, START, { wind: set.wind, gust: set.gust, knots: set.knots }); }
    sliders();
    save();
});
const unit = () => set.knots ? tr('knop') : 'm/s';
const windText = v => num(set.knots ? v / KN : v, 1);
const UNIT = { momentum: v => num(v, 2) + ' s', friction: v => v + ' %', water: v => v + ' %', wind: v => windText(v) + ' ' + unit(), gust: v => v + ' %' };
function sliders() {
    for (const id in UNIT) {
        $(id).value = set[id];
        $(id).previousElementSibling.textContent = UNIT[id](set[id]);
    }
}
for (const id in UNIT) {
    $(id).addEventListener('input', () => {
        set[id] = +$(id).value;
        sliders();
        save();
        if (id === 'wind' || id === 'gust') {
            // the last value always goes out, but not every one on the way
            changed[id] = performance.now();
            clearTimeout(changed[id + 'Timer']);
            changed[id + 'Timer'] = setTimeout(() => send(id, set[id]), 80);
        }
    });
}
document.querySelectorAll('.unit').forEach(el => el.addEventListener('change', () => {
    if (navigator.vibrate) { navigator.vibrate(12); }
    set.knots = !set.knots;
    sliders();
    save();
}));
function lamps() {
    light('tabs', tab);
    TABS.forEach((t, i) => { $('p' + i).hidden = i !== tab; });
    light('modes', MODES.indexOf(boat.pilot));
    light('heads', boat.head === 'none' ? heads.length : heads.indexOf(boat.head));
    light('reefs', boat.reef);
    light('view', VIEWS.indexOf(boat.view));
    light('aim', aiming ? 0 : -1);
    light('seat', SEATS.indexOf(boat.seat));
    $('seat').classList.toggle('aboard', boat.view === 'helm');
    [set.notch, set.sound, set.dial].forEach((v, i) => lamp($('feel' + i).parentElement, !!v));
}

// --- drawing
// the rim in moose suede, painted once: matte, brushed nap, laced along the inside
function suede() {
    const S = 1000, k = S / 400, cv = document.createElement('canvas'), g = cv.getContext('2d');
    cv.width = cv.height = S;
    g.translate(S / 2, S / 2);
    g.scale(k, k);
    const ring = (radius, width, style) => { g.lineWidth = width; g.strokeStyle = style; g.beginPath(); g.arc(0, 0, radius, 0, 7); g.stroke(); };
    ring(186, 15, '#05080a');
    const shade = g.createRadialGradient(0, 0, 179.5, 0, 0, 192.5);
    [[0, '#5f4a35'], [.25, '#94775a'], [.6, '#b39474'], [.85, '#8f7356'], [1, '#584430']].forEach(s => shade.addColorStop(...s));
    ring(186, 13, shade);
    g.lineCap = 'round';
    for (let i = 0; i < 150; i++) {     // brushed patches
        const a = Math.random() * 7, w = 3 + Math.random() * 5;
        g.lineWidth = w;
        g.strokeStyle = Math.random() < .5 ? 'rgba(255,232,200,.045)' : 'rgba(40,24,10,.055)';
        g.beginPath(); g.arc(0, 0, 180 + w / 2 + Math.random() * (12 - w), a, a + .04 + Math.random() * .16); g.stroke();
    }
    for (let i = 0; i < 11000; i++) {   // nap
        const a = Math.random() * 7, q = 180 + Math.random() * 12, d = a + (Math.random() - .3) * .012, e = q + Math.random() * 1.6 - .8;
        g.lineWidth = .35;
        g.strokeStyle = Math.random() < .5 ? 'rgba(255,235,205,.2)' : 'rgba(45,28,12,.24)';
        g.beginPath(); g.moveTo(q * Math.cos(a), q * Math.sin(a)); g.lineTo(e * Math.cos(d), e * Math.sin(d)); g.stroke();
    }
    ring(182.6, .7, 'rgba(40,25,12,.75)');
    for (let i = 0; i < 150; i++) {     // lacing over the seam
        g.save();
        g.rotate(i * Math.PI / 75);
        g.lineWidth = 1;
        g.strokeStyle = '#e2d2b8';
        g.beginPath(); g.moveTo(181.2, -1.3); g.lineTo(184.4, 1.3); g.stroke();
        g.restore();
    }
    return cv.toDataURL();
}
$('rim').setAttribute('href', suede());
$('spokes').innerHTML = [0, 72, 144, 216, 288].map(a => `<path d="M0-130V-181" transform="rotate(${a})"/>`).join('');
$('card').innerHTML = Array.from({ length: 36 }, (_, i) => `<path d="M0-133V${i % 3 ? -126 : -121}" stroke="#5f6f7b" stroke-width="2" transform="rotate(${i * 10})"/>`
    + (i % 3 ? '' : `<text y="-107" transform="rotate(${i * 10})">${tr({ 0: 'N', 9: 'Ö', 18: 'S', 27: 'V' }[i] || String(i * 10))}</text>`)).join('');
const turn = (id, a, at = '') => $(id).setAttribute('transform', `${at}rotate(${a.toFixed(2)})`);
const side = a => Math.round(a) ? tr(a < 0 ? 'babord' : 'styrbord') : '';
const say = (id, t) => { if ($(id).textContent !== t) { $(id).textContent = t; } };
const sail = (y, len, a, w) => {
    // a chord from the tack with its belly to leeward
    const s = Math.sin(a), k = Math.cos(a), at = (l, b) => `${(-s * l - k * b).toFixed(1)} ${(y + k * l - s * b).toFixed(1)}`;
    return `M${at(0, 0)}Q${at(len * .45, Math.sign(a) * w)} ${at(len, 0)}`;
};
const compass = a => String((Math.round(a / DEG) + 360) % 360).padStart(3, '0') + '°';
const sideShort = a => tr(a < 0 ? ' BB' : ' SB');
const perf = { u: 0, vmg: 0 };
function draw() {
    const best = polarSpeed(boat.tws / KN, boat.twa / DEG);
    perf.u += (boat.u - perf.u) * .03;
    perf.vmg += (boat.vmg - perf.vmg) * .03;
    const f = boat, awa = f.awa / DEG, heel = f.heel / DEG, rud = shown() / TURN * RUDDER, hand = boat.pilot === 'manual';
    turn('turn', shown());
    turn('card', -boat.hdg / DEG);
    turn('awaMark', awa);
    turn('twaMark', f.twa / DEG);
    turn('blade', -rud, 'translate(0 50) ');
    turn('helmBlade', -rud);
    $('main').setAttribute('d', boat.reefPos < .97 ? sail(-14, 56, boat.boom, 7) : '');
    $('jib').setAttribute('d', boat.headSet > .1 ? sail(-60, { jib: 44, code0: 66, gennaker: 74 }[boat.headType] || 0, boat.headAngle, { jib: 6, code0: 11, gennaker: 20 }[boat.headType]) : '');
    $('dial').style.display = set.dial ? '' : 'none';
    $('goal').style.display = hand ? 'none' : '';
    turn('goal', (boat.pilot === 'compass' ? boat.target - boat.hdg : boat.target) / DEG);
    say('hdg', compass(boat.hdg));
    say('twd', compass(f.twd));
    say('bsp', num(Math.max(boat.u / KN, 0), 1));
    say('vmg', num(perf.vmg / KN, 1));
    say('polar', best > .5 && Math.abs(f.twa) > 35 * DEG && !boat.turn ? String(Math.round(perf.u / KN / best * 100)) : '–');
    say('awa', Math.abs(Math.round(awa)) + '°');
    say('awaSide', side(awa));
    for (const id of ['aws', 'tws']) {
        say(id, windText(f[id]));
        say(id + 'Unit', unit());
    }
    say('heel', Math.abs(Math.round(heel)) + '°');
    say('heelSide', side(heel));
    say('rud', Math.abs(Math.round(rud)) + '°');
    const b = $('bar').firstElementChild;
    b.style.transform = `scaleX(${(rud / RUDDER).toFixed(3)})`;
    b.style.background = rud < 0 ? 'var(--port)' : 'var(--stbd)';
    say('rudSide', tr('Roder') + (Math.round(rud) ? sideShort(rud) : ''));
    const goal = boat.pilot === 'compass' ? compass(boat.target) : `${Math.abs(Math.round(boat.target / DEG))}°${sideShort(boat.target)}`;
    say('compassGoal', boat.pilot === 'compass' ? goal : '');
    say('awaGoal', boat.pilot === 'awa' ? goal : '');
}

let last = 0;
function frame(t) {
    const dt = Math.min((t - last) / 1000, .1);
    last = t;
    ease(dt);
    spin(dt);
    if (link && !over) { report(performance.now()); }
    draw();
    requestAnimationFrame(frame);
}
sliders();
lamps();
if (/^[\w-]{22}$/.test(room)) { connect(); } else { wait('Skanna QR-koden i simulatorn för att styra.'); }
$('retry').addEventListener('click', () => {
    if (link) { link.close(); }
    connect();
});
// a new code scanned into the same tab
addEventListener('hashchange', () => location.reload());
// a phone in the pocket loses its line, get it back at once; and keep the screen on while steering
let lock = null;
const stayAwake = async () => { try { if (!lock || lock.released) { lock = await navigator.wakeLock.request('screen'); } } catch { /* not supported or not now */ } };
function sleep() {
    if (lock) { lock.release(); }
    lock = null;
}
document.addEventListener('click', () => { if (!over) { stayAwake(); } });
document.addEventListener('visibilitychange', () => {
    if (document.hidden || over) { return; }
    stayAwake();
    if (link && performance.now() - heard > 3000) { link.renew(); }
});
requestAnimationFrame(t => {
    last = t;
    frame(t);
});
// handle for automated checks
window.remote = { boat, wheel, set, shown, link: () => link, own: () => own };
