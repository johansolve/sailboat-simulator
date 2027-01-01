// The simulator's side of the phone remote: the button with the code, the phone's commands and the readings it shows
import qrcode from 'qrcode-generator';
import { DEG, HEADSAILS, REEFS } from './physics.js';
import { FULL, Link, REPLACED, TOO_MUCH, available, roomOf, secret } from './link.js';
import { noRelay, tr } from './i18n.js';

const $ = id => document.getElementById(id), picked = name => document.querySelector(`input[name="${name}"]:checked`).value, KEY = 'phoneKey';
// survives a reload of the page, but not the tab
const store = {
    get() { try { return sessionStorage.getItem(KEY); } catch { return null; } },
    set(v) { try { if (v) { sessionStorage.setItem(KEY, v); } else { sessionStorage.removeItem(KEY); } } catch { /* not remembered */ } }
};
// during the course only these count
const COURSE = ['alive', 'wheel', 'sheet', 'main', 'jib', 'learn', 'look', 'centre', 'seat', 'view', 'course', 'bye'], LEARN = ['show', 'again', 'next', 'lock'];
const PILOTS = ['compass', 'awa'], RADIOS = { view: 'camera', seat: 'seat' }, SLIDERS = ['wind', 'windDir', 'gust', 'sea'], SILENCE = 6;
// the place is free again when the phone has been away, or connected but untouched, for this long (ms)
const AWAY = 2 * 60e3, IDLE = 10 * 60e3;

export class Phone {
    constructor(boat, env, panel, act) {
        Object.assign(this, { boat, env, panel, ...act, swipe: [0, 0, 0, 0, 0], link: null, on: false, own: false, wheel: 0, seq: -1, grip: 0, spent: 0, quiet: 0, wait: 0 });
        available().then(ok => {
            $('phone').hidden = !ok;
            // the big screen may be out of reach: ?phone in the address shows the code at once
            if (ok && store.get()) { this.start(); } else if (ok && new URLSearchParams(location.search).has('phone')) { this.invite(); }
        });
        $('phone').addEventListener('click', async () => {
            if (!this.link) { await this.start(); }
            $('phoneBox').showModal();
        });
        $('phoneClose').addEventListener('click', () => $('phoneBox').close());
        $('phoneOff').addEventListener('click', () => {
            this.stop();
            $('phoneBox').close();
        });
        $('phoneBox').addEventListener('close', () => {
            // nobody scanned it: do not keep a line open for nothing
            if (this.link && !this.met && !$('phoneBox').open) { this.stop(); }
        });
        for (const type of ['pointerdown', 'keydown']) { addEventListener(type, () => { this.touched = true; }, true); }
        document.addEventListener('visibilitychange', () => this.stayAwake());
    }

    // a new code without anyone at the big screen
    async invite() {
        if (!$('phoneBox').open) { $('phoneBox').showModal(); }
        if (!this.link) { await this.start(); }
    }

    // nobody touches the computer while the phone is used
    async stayAwake() {
        if (!this.on) {
            if (this.awake) { this.awake.release(); }
            this.awake = null;
        } else if (!document.hidden && (!this.awake || this.awake.released)) {
            try {
                const lock = await navigator.wakeLock.request('screen');
                // the phone may have left meanwhile
                if (!this.on || this.awake && !this.awake.released) { lock.release(); } else { this.awake = lock; }
            } catch { /* not supported or not now */ }
        }
    }

    async start() {
        const kept = store.get(), key = kept || secret(), room = await roomOf(key);
        this.key = key;
        this.met = !!kept;
        this.down = this.joined = this.hid = false;
        this.heard = this.used = Date.now();
        clearInterval(this.watch);
        this.watch = setInterval(() => this.expire(), 5000);
        const link = this.link = new Link('host', room, key, {
            message: m => { if (link === this.link) { this.command(m); } },
            peer: on => this.peer(on),
            ready: () => this.reach(true),
            closed: (code, final) => {
                if (code === FULL) { this.reach(false); }
                if (!final) { return; }
                this.stop();
                if (code === REPLACED) { this.panel.say(tr('Mobilen styr en annan flik')); }
                if (code === TOO_MUCH) { this.panel.say(tr('För mycket trafik, anslutningen stängdes.')); }
            }
        });
        const url = new URL('remote.html', location.href), lang = new URLSearchParams(location.search).get('lang');
        if (lang) { url.searchParams.set('lang', lang); }
        url.hash = room;
        const code = qrcode(0, 'M');
        code.addData(url.href);
        code.make();
        const n = code.getModuleCount();
        let d = '';
        for (let y = 0; y < n; y++) {
            for (let x = 0; x < n; x++) { if (code.isDark(y, x)) { d += `M${x} ${y}h1v1h-1z`; } }
        }
        $('qr').innerHTML = `<svg viewBox="-4 -4 ${n + 8} ${n + 8}" role="img" aria-label="${tr('QR-kod till fjärrkontrollen')}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
        $('qr').dataset.url = url.href;
        this.show();
    }

    // the next phone gets a new room, so the old code is of no use
    stop() {
        const link = this.link;
        if (!link) { return; }
        link.send({ bye: 1 });
        this.link = null;
        clearInterval(this.watch);
        store.set(null);
        this.lost();
        this.on = false;
        this.stayAwake();
        if (this.hid && document.body.classList.contains('folded')) { this.fold(); }
        // let the goodbye out first
        setTimeout(() => link.close(), 300);
        this.show();
    }

    // a code is of no use while the relay is out of reach
    reach(ok) {
        this.down = !ok;
        this.show();
    }

    expire() {
        const now = Date.now();
        if (!this.met || now - this.heard < AWAY && now - this.used < IDLE) { return; }
        this.stop();
        $('phoneBox').close();
        this.panel.say(tr('Mobilen är bortkopplad, nästa kan ansluta'));
        if (!this.touched) { this.invite(); }
    }

    peer(on) {
        if (!this.link || on === this.on) { return; }
        this.on = on;
        this.quiet = 0;
        if (on) {
            this.met = true;
            if (!this.joined) { this.touched = false; }
            store.set(this.key);
            // the phone has the instruments; once per phone, so that the user can bring the panel back
            if (!this.joined && !document.body.classList.contains('folded')) {
                this.hid = true;
                this.fold();
            }
            this.joined = true;
            this.heard = this.used = Date.now();
            this.seq = -1;
            this.panel.say(tr('Mobilen är ansluten'));
            $('phoneBox').close();
        } else {
            this.lost();
        }
        this.stayAwake();
        this.show();
    }

    // nobody at the wheel: the autopilot keeps the course, unless the wheel is locked
    lost() {
        if (this.steering()) {
            this.spent = this.grip;
            if (!this.course.on || !this.course.locked) {
                this.panel.setPilot('compass');
                this.panel.say(tr('Mobilen tappade kontakten, autopiloten tar över'));
            }
        }
        this.own = false;
    }

    // until someone moves the wheel here or picks the autopilot
    steering() {
        const c = this.boat.control;
        if (this.own && (c.pilot !== 'manual' || c.wheel !== this.wheel)) {
            this.own = false;
            this.spent = this.grip;
        }
        return this.own;
    }

    show() {
        document.body.classList.toggle('phoned', this.on);
        $('phone').setAttribute('aria-pressed', this.on);
        $('qr').hidden = this.on || this.down;
        $('phoneOff').hidden = !this.met && !this.on;
        $('phoneState').textContent = this.down && !this.on ? noRelay() : tr(this.on ? 'Mobilen är ansluten. Koppla från för att släppa in en annan.' : this.met ? 'Mobilen är borta. Platsen hålls i två minuter, koppla från för att släppa in en annan direkt.' : 'Skanna koden med mobilens kamera. En mobil i taget kan styra.');
    }

    // from outside, so nothing is taken for granted
    command(m) {
        const p = this.panel, v = m.v, late = !Number.isFinite(m.n) || m.n <= this.seq;
        this.quiet = 0;
        this.heard = Date.now();
        if (m.do !== 'alive') { this.used = this.heard; }
        if (!late) { this.seq = m.n; }
        // the tour would end the course
        if (this.course.on && (!COURSE.includes(m.do) || v === 'tour')) { return; }
        switch (m.do) {
        case 'wheel':
            if (!Number.isFinite(v) || late || this.course.steered) { return; }
            if (!this.steering()) {
                // a wheel still turning after someone else took over does not count, only a new grip
                if (m.grip === this.spent) { return; }
                // the grip that ends a demonstration does only that, the wheel starts over from the middle
                if (this.course.take()) {
                    this.spent = m.grip;
                    return;
                }
                p.setPilot('manual');
            }
            if (m.grip !== this.grip) { this.course.locked = false; }
            this.own = true;
            this.grip = m.grip;
            this.wheel = this.boat.control.wheel = Math.min(Math.max(v, -1), 1);
            break;
        case 'sheet':
        case 'main':
        case 'jib':
            if (Number.isFinite(v) && !late) { this.course.set(m.do, v); }
            break;
        case 'learn':
            if (this.course.on && LEARN.includes(v)) { this.course[v](); }
            break;
        case 'pilot':
            if (PILOTS.includes(v)) { p.setPilot(v); }
            break;
        case 'adjust':
            if ([1, 10].includes(Math.abs(v))) { p.adjust(v); }
            break;
        case 'turn':
            if (v === 'tack' || v === 'gybe') { p.turn(v); }
            break;
        case 'head':
            if (typeof v === 'string' && Object.hasOwn(HEADSAILS, v)) {
                p.takeOver();
                p.setHead(v);
            }
            break;
        case 'reef':
            if (v in REEFS && Number.isInteger(v)) {
                p.takeOver();
                p.setReef(v);
            }
            break;
        case 'view':
        case 'seat':
            [...document.getElementsByName(RADIOS[m.do])].filter(e => e.value === v).forEach(e => e.click());
            break;
        case 'look':
            // drag right and down, zoom, and degrees that the phone has turned right and up
            if (!Array.isArray(v) || v.length !== 5 || !v.every(Number.isFinite)) { return; }
            // the tour does not follow the phone
            if (picked('camera') === 'tour') { v[3] = v[4] = 0; }
            this.swipe = this.swipe.map((s, i) => Math.min(Math.max(s + v[i], -900), 900));
            break;
        case 'centre':
            this.still();
            $('recenter').click();
            break;
        case 'wind':
        case 'windDir':
        case 'gust':
        case 'sea':
            if (Number.isFinite(v)) {
                $(m.do).value = v;
                $(m.do).dispatchEvent(new Event('input'));
            }
            break;
        case 'course':
            if (v === 'open') {
                if (!this.course.on) { this.course.open(); }
            } else if (v === 'leave') {
                this.course.leave();
            } else if (v === 'restart' && this.course.on) {
                this.course.restart();
            } else if (Number.isInteger(v)) { this.course.open(v); }
            break;
        case 'pause':
            this.pause();
            break;
        case 'reset':
            this.reset();
            break;
        case 'bye':
            this.stop();
            this.invite();
            break;
        }
    }

    still() { this.swipe = [0, 0, 0, 0, 0]; }

    update(dt) {
        // the swipes arrive in steps, the camera should not
        if (this.swipe.some(s => Math.abs(s) > .02)) {
            // turning the phone moves the drone gently, but the eyes on board at once
            const calm = picked('camera') === 'helm' ? .07 : .35, k = [.07, .07, .07, calm, calm].map(s => 1 - Math.exp(-dt / s)), [dx, dy, z, right, up] = this.swipe.map((s, i) => s * k[i]);
            this.swipe = this.swipe.map((s, i) => s * (1 - k[i]));
            this.look(dx, dy, Math.exp(z / 100));
            this.aim(right * DEG, up * DEG);
        }
        if (!this.on) { return; }
        this.quiet += dt;
        if (this.quiet > SILENCE) { this.lost(); }
        this.wait -= dt;
        if (this.wait > 0) { return; }
        // sparse over the relay, it has a daily quota
        this.wait = this.quiet > SILENCE ? 5 : this.link.direct ? .1 : .3;
        const b = this.boat, c = b.control, f = b.filt || b.out, r = (x, n = 3) => +x.toFixed(n);
        this.link.send({
            u: r(b.u), hdg: r(b.heading), awa: r(f.awa), twa: r(f.twa), twd: r(f.twd), tws: r(f.tws), aws: r(f.aws), heel: r(f.heel), vmg: r(b.out.vmg),
            wheel: r(c.wheel), own: this.steering(), pilot: c.pilot, target: r(c.target, 4), turn: b.turn, head: c.head, reef: REEFS.indexOf(c.reef),
            boom: r(b.boom), reefPos: r(b.reefPos, 2), headType: b.headType, headSet: r(b.headSet, 2), headAngle: r(b.headAngle),
            view: picked('camera'), seat: picked('seat'), paused: this.paused(), ...Object.fromEntries(SLIDERS.map(id => [id, +$(id).value])),
            learn: this.course.on ? this.course.report() : null
        });
    }
}
