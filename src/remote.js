// The phone remote: a wheel, keys and readings for the simulator on the big screen
import { DEG, HEADSAILS, KN, RUDDER_MAX, bellySide, polar as polarSpeed, wrap } from './physics.js';
import { BUSY, FULL, Link, NO_HOST, REPLACED, TOO_MUCH, secret } from './link.js';
import { TACKS, FEEL, WHEEL_TURN, coast, noGoPath, pointOfSail, sailPath, tackSide, thrown } from './dial.js';
import { LESSONS } from './course.js';
import { lang, noRelay, num, tr, translatePage } from './i18n.js';

translatePage();
const $ = id => document.getElementById(id), clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const TURN = WHEEL_TURN, RUDDER = RUDDER_MAX / DEG;   // wheel degrees to full rudder, rudder degrees
const START = { ...FEEL, notch: 8, wind: 7, windDir: 225, gust: 40, sea: .6, sound: true, dial: true, knots: lang !== 'sv' };
const set = { ...START };
try { Object.assign(set, JSON.parse(localStorage.getItem('remote'))); } catch { /* defaults */ }
const WEATHER = ['wind', 'windDir', 'gust', 'sea'];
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
    for (const id of WEATHER) {
        if (set[id] !== m[id] && heard - (changed[id] || 0) > 1500) {
            set[id] = m[id];
            sliders();
        }
    }
    if (!m.learn && looking) {
        looking = false;
        tab = 0;
    }
    if (!m.learn) {
        listing = false;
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
    if (now - hauled > (link.direct ? 30 : 100)) {
        for (const id in pulled) {
            if (pulled[id] !== null) {
                send(id, pulled[id]);
                pulled[id] = null;
                hauled = now;
            }
        }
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
let hauled = 0;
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
    if (p.r > 1.08 || p.r < .2 || boat.learn && boat.learn.pilot) { return; }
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
    wheel.w = set.momentum ? thrown(h.log, e.timeStamp) : 0;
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
    if (boat.learn && boat.learn.locked) {
        wheel.w = 0;
    } else if (!wheel.hand) {
        // heavier in the course, there the sheets need the hand too
        wheel.w = coast(wheel.w, shown() / TURN, boat.u, dt, set, boat.learn ? .5 : 1);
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
const TABS = ['Styr', 'Segel', 'Väder', 'Vy', 'Känsla', 'Mer'], VIEWS = ['tour', 'drone', 'helm'], SEATS = ['auto', 'lee'], STEPS = [-10, -1, 1, 10], heads = Object.keys(HEADSAILS).filter(h => h !== 'none'), changed = {};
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
// some keys want a second tap
let armed = '', disarm = 0;
const sure = (name, act) => {
    clearTimeout(disarm);
    if (armed === name) {
        armed = '';
        act();
        return;
    }
    armed = name;
    disarm = setTimeout(() => {
        armed = '';
        lamps();
    }, 4000);
};
const MORE = ['Seglarkurs', 'Paus', 'Börja om', 'Koppla från'];
keys('more', MORE, i => {
    if (i === 3) { sure(MORE[3], () => send('bye')); } else { send(['course', 'pause', 'reset'][i], i ? undefined : 'open'); }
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
// --- sailing school: sheets pulled sideways like a rope, from where the finger happens to land
const ROPES = { sheet: ['Skot för båda seglen', 'both'], main: ['Storskot', 'split'], port: ['Fockskot babord', 'split', -1], stbd: ['Fockskot styrbord', 'split', 1] };
const rope = { sheet: 1, main: 1, port: 0, stbd: 0 }, pulled = { sheet: null, main: null, jib: null }, held = {};
const STAGES = ['show', 'again', 'next'];
for (const [id, [name, , side]] of Object.entries(ROPES)) {
    const ends = side ? ['', ''] : ['släppt', 'hemskotat'].map(s => `<small>${tr(s)}</small>`), other = side < 0 ? 'stbd' : 'port';
    $('ropes').insertAdjacentHTML('beforeend', `<div class="rope" id="r-${id}" role="slider" tabindex="0" aria-label="${tr(name)}" aria-valuemin="0" aria-valuemax="100"><span>${ends[0]}<b>${tr(name)}</b>${ends[1]}</span><i></i></div>`);
    const el = $('r-' + id), pull = d => {
        const old = rope[id];
        rope[id] = clamp(old + d, 0, 1);
        if (rope[id] === old) { return; }
        held[id] = performance.now();
        pulled[side ? 'jib' : id] = (side || 1) * rope[id];
        // taking in one jib sheet lets go the other
        if (side && rope[other]) {
            rope[other] = 0;
            held[other] = held[id];
            click(1300, .03, .35, 12);
        }
        if (rope[id] === 1) { click(150, .09, .8, 35); }
    };
    let finger = null;
    el.addEventListener('pointerdown', e => {
        el.setPointerCapture(e.pointerId);
        finger = { id: e.pointerId, x: e.clientX };
    });
    el.addEventListener('pointermove', e => {
        if (!finger || finger.id !== e.pointerId) { return; }
        pull((e.clientX - finger.x) / (el.clientWidth - 46));
        finger.x = e.clientX;
    });
    for (const type of ['pointerup', 'pointercancel']) { el.addEventListener(type, () => { finger = null; }); }
    el.addEventListener('keydown', e => {
        const d = { ArrowLeft: -.05, ArrowRight: .05 }[e.key];
        if (d) { pull(d); }
    });
}
// the coach gives way to the camera controls
let looking = false;
keys('eyes', ['Vy'], () => {
    looking = !looking;
    tab = looking ? 3 : 0;
});
keys('school', ['Visa mig', 'Börja om steget', 'Hoppa över'], i => send('learn', STAGES[i]));
let listing = false;
keys('list', ['Övningar'], () => { listing = !listing; });
const LAST = ['Börja om kursen', 'Avsluta kursen'];
keys('lessons', [...LESSONS.map(l => l.name), ...LAST], i => {
    const pick = v => {
        listing = false;
        send('course', v);
    };
    if (i < LESSONS.length) { pick(i); } else if (i > LESSONS.length) { pick('leave'); } else { sure(LAST[0], () => pick('restart')); }
});
keys('hold', ['Lås rodret'], () => {
    // a hand still on the wheel would turn it on
    wheel.hand = null;
    wheel.w = 0;
    send('learn', 'lock');
});
function school() {
    const l = boat.learn;
    document.body.classList.toggle('learn', !!l);
    document.body.classList.toggle('looking', looking);
    document.body.classList.toggle('listing', listing);
    if (!l) { return; }
    say('lName', `${tr(l.name)} ${l.done || l.intro ? '' : `${l.n}/${l.of}`}`);
    say('lSay', tr(l.say));
    say('lTip', l.demo ? tr('Visar') + (l.tip ? ': ' + tr(l.tip) : '') : tr(l.tip));
    say('lPoint', tr(pointOfSail(boat.twa)));
    say('lTack', tr(TACKS[tackSide(boat.twa)]));
    $('lTack').dataset.side = tackSide(boat.twa);
    $('lProg').firstElementChild.style.scale = `${l.prog} 1`;
    $('hold').hidden = !l.lock;
    say('schoolNext', tr(l.intro ? 'Börja' : l.done ? 'Nästa' : 'Hoppa över'));
    for (const id in ROPES) {
        const el = $('r-' + id), side = ROPES[id][2], v = side ? Math.max(side * l.jib, 0) : l[id];
        el.hidden = l.levers !== ROPES[id][1];
        if (performance.now() - (held[id] || -1e4) > 900) { rope[id] += (v - rope[id]) * .2; }
        el.style.setProperty('--at', rope[id].toFixed(3));
        el.setAttribute('aria-valuenow', Math.round(rope[id] * 100));
    }
}
keys('feel', ['Hack', 'Klickljud', 'Vindros', 'Återställ'], i => {
    if (i === 0) { set.notch = set.notch ? 0 : START.notch; }
    if (i === 1) { set.sound = !set.sound; }
    if (i === 2) { set.dial = !set.dial; }
    if (i === 3) { Object.assign(set, START, { ...Object.fromEntries(WEATHER.map(id => [id, set[id]])), knots: set.knots }); }
    sliders();
    save();
});
const unit = () => set.knots ? tr('knop') : 'm/s';
const windText = v => num(set.knots ? v / KN : v, 1);
const UNIT = { momentum: v => num(v, 2) + ' s', friction: v => v + ' %', water: v => v + ' %', wind: v => windText(v) + ' ' + unit(), windDir: v => v + '°', gust: v => v + ' %', sea: v => num(v, 1) + ' m' };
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
        if (WEATHER.includes(id)) {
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
    light('eyes', looking ? 0 : -1);
    light('view', VIEWS.indexOf(boat.view));
    light('aim', aiming ? 0 : -1);
    light('seat', SEATS.indexOf(boat.seat));
    $('seat').classList.toggle('aboard', boat.view === 'helm');
    light('school', boat.learn && boat.learn.demo ? 0 : -1);
    const l = boat.learn, ask = name => tr(armed === name ? 'Säkert? Tryck igen' : name), label = (id, t) => { const s = $(id).previousElementSibling; if (s.textContent !== t) { s.textContent = t; $(id).setAttribute('aria-label', t); } };
    lamp($('more1').parentElement, !!boat.paused);
    label('more3', ask(MORE[3]));
    light('list', listing ? 0 : -1);
    light('lessons', l ? l.at : -1);
    LESSONS.forEach((q, i) => label('lessons' + i, `${l && l.passed.includes(i) ? '✓' : q.extra ? '+' : i + 1} ${tr(q.name)}`));
    label('lessons' + LESSONS.length, ask(LAST[0]));
    light('hold', boat.learn && boat.learn.locked ? 0 : -1);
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
$('nogo').setAttribute('d', noGoPath(133));
$('school2').previousElementSibling.id = 'schoolNext';
$('spokes').innerHTML = [0, 72, 144, 216, 288].map(a => `<path d="M0-130V-181" transform="rotate(${a})"/>`).join('');
$('card').innerHTML = Array.from({ length: 36 }, (_, i) => `<path d="M0-133V${i % 3 ? -126 : -121}" stroke="#5f6f7b" stroke-width="2" transform="rotate(${i * 10})"/>`
    + (i % 3 ? '' : `<text y="-107" transform="rotate(${i * 10})">${tr({ 0: 'N', 9: 'Ö', 18: 'S', 27: 'V' }[i] || String(i * 10))}</text>`)).join('');
const turn = (id, a, at = '') => $(id).setAttribute('transform', `${at}rotate(${a.toFixed(2)})`);
const side = a => Math.round(a) ? tr(a < 0 ? 'babord' : 'styrbord') : '';
const say = (id, t) => { if ($(id).textContent !== t) { $(id).textContent = t; } };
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
    $('main').setAttribute('d', boat.reefPos < .97 ? sailPath(-14, 56, boat.boom, 7) : '');
    $('jib').setAttribute('d', boat.headSet > .1 ? sailPath(-60, { jib: 44, code0: 66, gennaker: 74 }[boat.headType] || 0, boat.headAngle, { jib: 6, code0: 11, gennaker: 20 }[boat.headType], bellySide(boat.headType, boat.headAngle, boat.awa)) : '');
    $('dial').style.display = set.dial || boat.learn ? '' : 'none';
    $('goal').style.display = hand ? 'none' : '';
    turn('goal', (boat.pilot === 'compass' ? boat.target - boat.hdg : boat.target) / DEG);
    school();
    say('hdg', compass(boat.hdg));
    say('twd', compass(f.twd));
    const drift = boat.learn ? boat.learn.drift : null;
    say('bspName', tr(drift === null ? 'Fart' : 'Drift'));
    say('bsp', num(Math.max(drift === null ? boat.u : drift, 0) / KN, 1));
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
