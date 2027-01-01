import { DEG, KN, REEFS, HEADSAILS, BOOM_MAX, RUDDER_MAX, polar, boomLimit, headLimit, bellySide } from './physics.js';
import { lang, tr, num } from './i18n.js';

const $ = id => document.getElementById(id);
const deg = r => Math.round(r / DEG);
const compass = r => String(((deg(r) % 360) + 360) % 360).padStart(3, '0') + '°';

// coloured part of a slider track: from the left end, or from the middle on sliders with two sides
export const paint = e => {
    const p = (e.value - e.min) / (e.max - e.min) * 100, from = +e.min < 0 ? 50 : 0;
    e.style.setProperty('--from', Math.min(from, p) + '%');
    e.style.setProperty('--to', Math.max(from, p) + '%');
    e.classList.toggle('neg', p < from);
};
const PAL = { app: '#4fb4ff', tru: '#ffd23e', port: '#ff5a52', stbd: '#35d07f', text: '#e8eef2', dim: '#93a3af', line: '#33414c', card: '#141b21', accent: '#f29a2e' };

// storage throws when the browser blocks it
const store = {
    get() { try { return localStorage.getItem('windUnit'); } catch { return null; } },
    set(v) { try { localStorage.setItem('windUnit', v); } catch { /* not remembered */ } }
};

export class Panel {
    constructor(boat, env, act) {
        this.boat = boat;
        this.env = env;
        this.dirty = 0;
        const c = boat.control, radio = (name, fn) => document.querySelectorAll(`input[name="${name}"]`).forEach(e => e.addEventListener('change', () => fn(e.value)));
        const range = (id, fn) => $(id).addEventListener('input', () => fn(+$(id).value));
        // only the headsails the boat has, with their names
        document.querySelectorAll('input[name="head"]').forEach(e => {
            const h = HEADSAILS[e.value];
            e.parentElement.hidden = !h;
            if (h) { e.nextElementSibling.textContent = tr(h.name); }
        });
        radio('camera', act.camera);
        radio('seat', act.seat);
        this.act = act;
        this.takeOver = act.takeOver;
        radio('pilot', v => this.setPilot(v));
        radio('reef', v => {
            this.takeOver();
            this.setReef(+v);
        });
        radio('head', v => {
            this.takeOver();
            this.setHead(v);
        });
        const manual = () => {
            this.takeOver();
            c.autoTrim = false;
            $('autotrim').checked = false;
        };
        for (const id of ['mainSheet', 'traveller', 'kicker']) {
            range(id, v => {
                manual();
                c[id] = v / 100;
            });
        }
        // the jib is sheeted to one side or the other, with both sheets loose in the middle
        range('headSheet', v => {
            manual();
            c.headSheet = Math.abs(v) / 100;
            if (c.head === 'jib') { c.jibSide = Math.sign(v) || c.jibSide; }
        });
        $('autotrim').addEventListener('change', () => {
            this.takeOver();
            c.autoTrim = $('autotrim').checked;
        });
        range('wheel', v => {
            this.setPilot('manual');
            c.wheel = v / 100;
        });
        range('wind', v => {
            env.tws = v;
            env.hs = Math.min(Math.round(.0165 * Math.pow(v, 1.88) * 10) / 10, 3);
            $('sea').value = env.hs;
            paint($('sea'));
            act.sea();
        });
        range('windDir', v => {
            env.twd = v * DEG;
            act.sea();
        });
        range('gust', v => { env.gust = v / 100; });
        range('sea', v => {
            env.hs = v;
            act.sea();
        });
        document.querySelectorAll('[data-turn]').forEach(b => b.addEventListener('click', () => this.adjust(+b.dataset.turn)));
        $('tack').addEventListener('click', () => this.turn('tack'));
        $('gybe').addEventListener('click', () => this.turn('gybe'));
        $('recenter').addEventListener('click', act.recenter);
        $('reset').addEventListener('click', act.reset);
        $('pause').addEventListener('click', act.pause);
        document.querySelectorAll('input[type="range"]').forEach(e => {
            e.addEventListener('input', () => paint(e));
            paint(e);
        });
        const saved = store.get();
        this.setWindUnit(['kn', 'm/s'].includes(saved) ? saved : lang === 'sv' ? 'm/s' : 'kn');
        const swap = e => {
            // keep the label from handing the click to the slider
            e.preventDefault();
            this.setWindUnit(this.windUnit === 'kn' ? 'm/s' : 'kn');
            store.set(this.windUnit);
        };
        for (const id of ['aws', 'tws']) { $(id).parentElement.addEventListener('click', swap); }
        $('windOut').title = tr('Byt vindenhet');
        $('windOut').addEventListener('click', swap);
        this.ctx = $('sailsteer').getContext('2d');
        // text keeps its size on screen when the dial shrinks
        this.zoom = 1;
        new window.ResizeObserver(([e]) => { this.zoom = Math.max(356 / (e.contentRect.width || 356), 1); }).observe($('sailsteer'));
        this.smooth = null;
    }

    setWindUnit(unit) {
        this.windUnit = unit;
        this.dirty = .1;
        document.querySelectorAll('.wu').forEach(e => { e.textContent = unit; });
    }

    weather(tws, hs, gust) {
        Object.assign(this.env, { tws, hs, gust });
        for (const [id, v] of [['wind', tws], ['sea', hs], ['gust', gust * 100]]) {
            $(id).value = v;
            paint($(id));
        }
        this.act.sea();
    }

    check(name, value) {
        const e = document.querySelector(`input[name="${name}"][value="${value}"]`);
        if (e) { e.checked = true; }
    }

    setReef(i) {
        this.boat.control.reef = REEFS[i];
        this.check('reef', i);
    }

    setHead(v) {
        const h = HEADSAILS[v];
        this.boat.control.head = v;
        this.check('head', v);
        if (h.awa) { this.say(`${tr(h.name)}: AWA ${h.awa[0]}–${h.awa[1]}°`); }
    }

    // from here on, setPilot, adjust and turn are the user steering
    setPilot(mode) {
        this.takeOver();
        const c = this.boat.control, f = this.boat.filt || this.boat.out;
        if (mode !== c.pilot) {
            c.pilot = mode;
            this.boat.turn = 0;
            c.target = mode === 'compass' ? this.boat.heading : f.awa;
            c.target = Math.round(c.target / DEG) * DEG;
        }
        this.check('pilot', mode);
    }

    // positive turns to starboard, whatever the reference
    adjust(d) {
        this.takeOver();
        const c = this.boat.control;
        if (c.pilot === 'manual') { this.setPilot('compass'); }
        const s = c.pilot === 'compass' ? d : -d;
        c.target = Math.atan2(Math.sin(c.target + s * DEG), Math.cos(c.target + s * DEG));
    }

    turn(kind) {
        this.takeOver();
        if (this.boat.control.pilot === 'manual') { this.setPilot('awa'); }
        this.sail(kind);
    }

    sail(kind) {
        const c = this.boat.control;
        this.boat.startTurn(kind);
        this.check('pilot', c.pilot);
        this.say(tr(kind === 'tack' ? 'Slår!' : 'Gippar!'));
    }

    say(t) {
        $('message').textContent = t;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => { $('message').textContent = ''; }, 2600);
    }

    update(dt, view) {
        this.dirty += dt;
        if (this.dirty < .1) { return; }
        const b = this.boat, o = b.out, c = b.control, k = 1 - Math.exp(-this.dirty / .55);
        this.dirty = 0;
        const now = { awa: o.awa, twa: o.twa, twd: o.twd, cog: o.cog, hdg: b.heading, aws: o.aws, tws: o.tws, bsp: b.u / KN, sog: o.sog / KN, vmg: o.vmg / KN, heel: b.heel, lee: o.leeway, rud: c.wheel * RUDDER_MAX };
        const ang = ['awa', 'twa', 'twd', 'cog', 'hdg'];
        if (!this.smooth) { this.smooth = { ...now }; }
        const s = this.smooth;
        for (const q in now) { s[q] += (ang.includes(q) ? Math.atan2(Math.sin(now[q] - s[q]), Math.cos(now[q] - s[q])) : now[q] - s[q]) * k; }
        for (const q of ang) { s[q] = Math.atan2(Math.sin(s[q]), Math.cos(s[q])); }
        const set = (id, t) => { if ($(id).textContent !== t) { $(id).textContent = t; } };
        const side = r => Math.abs(deg(r)) + '°' + (deg(r) === 0 ? '' : tr(r < 0 ? ' BB' : ' SB'));
        const mark = (id, r) => { $(id).dataset.side = !r ? '' : r < 0 ? 'port' : 'stbd'; };
        set('awa', side(s.awa));
        set('twa', side(s.twa));
        const wind = v => num(this.windUnit === 'kn' ? v / KN : v, 1);
        set('aws', wind(s.aws));
        set('tws', wind(s.tws));
        set('bsp', num(s.bsp, 2));
        set('bspMini', num(s.bsp, 2));
        set('vmg', num(s.vmg, 2));
        set('sog', num(s.sog, 1));
        set('heel', side(s.heel));
        set('twd', compass(s.twd));
        set('cog', compass(s.cog));
        set('leeway', num(Math.abs(s.lee) / DEG, 1) + '°');
        set('rudder', side(s.rud));
        const p = polar(s.tws / KN, s.twa / DEG);
        set('polar', p > .5 && Math.abs(s.twa) > 35 * DEG && !b.turn ? Math.round(s.bsp / p * 100) + tr(' %') : '–');
        set('log', num(view.log / 1852, 2));
        set('target', c.pilot === 'manual' ? tr('Hand') : c.pilot === 'compass' ? compass(c.target) : side(c.target));
        $('autorow').classList.toggle('off', c.pilot === 'manual');
        const act = document.activeElement;
        const put = (id, v) => { if (act !== $(id) || c.autoTrim || id === 'wheel' && c.pilot !== 'manual' || id === 'headSheet' && !c.jibSide) { $(id).value = v; } paint($(id)); };
        put('wheel', c.wheel * 100);
        put('mainSheet', c.mainSheet * 100);
        const jib = c.head === 'jib', led = c.jibSide || -Math.sign(b.headAngle) || 1, sheet = $('headSheet');
        if (jib !== +sheet.min < 0) {
            sheet.min = jib ? -100 : 0;
            sheet.classList.toggle('sides', jib);
        }
        put('headSheet', c.headSheet * 100 * (jib ? led : 1));
        put('traveller', c.traveller * 100);
        put('kicker', c.kicker * 100);
        set('wheelOut', Math.round(Math.abs(c.wheel) * 100) + tr(' %') + (Math.abs(c.wheel) < .005 ? '' : tr(c.wheel < 0 ? ' BB' : ' SB')));
        mark('wheelOut', Math.abs(c.wheel) < .005 ? 0 : c.wheel);
        mark('heel', deg(s.heel));
        mark('rudder', deg(s.rud));
        mark('target', c.pilot === 'awa' ? deg(c.target) : 0);
        const hs = v => v > .985 ? tr('hemskotat') : v < .015 ? tr('släppt') : Math.round(v * 100) + tr(' %');
        set('mainSheetOut', hs(c.mainSheet) + tr(', bom ') + Math.abs(deg(b.boom)) + '°');
        set('headSheetOut', c.head === 'none' ? '–' : hs(c.headSheet) + (jib && c.headSheet > .015 ? tr(led < 0 ? ' BB' : ' SB') : ''));
        set('travellerOut', Math.abs(c.traveller) < .03 ? tr('midskepps') : Math.round(Math.abs(c.traveller) * 100) + tr(c.traveller > 0 ? ' % lä' : ' % lovart'));
        set('kickerOut', Math.round(c.kicker * 100) + tr(' %'));
        set('windOut', wind(this.env.tws) + ' ' + this.windUnit);
        set('windDirOut', compass(this.env.twd));
        set('gustOut', Math.round(this.env.gust * 100) + tr(' %'));
        set('seaOut', num(this.env.hs, 1) + ' m');
        $('headSheet').disabled = c.head === 'none';
        this.hint('mainHint', c.reef > .9 ? null : o.mainAlpha, o.mainLuff, boomLimit(c.mainSheet, 0) > BOOM_MAX - 2, o.awa, c.mainSheet, b);
        this.hint('headHint', c.head === 'none' ? null : o.headAlpha, o.headLuff, headLimit(c.head, c.headSheet) > HEADSAILS[c.head].d1 - 1, o.awa, c.headSheet, b);
        if (jib && c.jibSide && c.jibSide * o.awa > 0 && c.headSheet > .5) {
            $('headHint').textContent = tr('Back: focken står i lovart');
            $('headHint').className = 'hint bad';
        }
        const h = HEADSAILS[c.head], a = Math.abs(s.awa) / DEG;
        if (h.awa && !b.turn && (a < h.awa[0] - 4 || a > h.awa[1] + 4)) {
            $('headHint').textContent = a < h.awa[0] ? tr('För högt: fall av till ') + h.awa[0] + '°' : tr('För lågt: lova till ') + h.awa[1] + '°';
            $('headHint').className = 'hint bad';
        }
        this.draw(s, c);
    }

    hint(id, alpha, luff, full, awa, sheet, b) {
        let t = '', cls = '';
        const run = Math.abs(awa) > 115 * DEG, flat = id === 'mainHint' ? 1.6 : 3.2;
        if (alpha === null) {
            t = '';
        } else if (luff > .45) {
            t = sheet > .985 ? 'För högt i vinden: fall av' : 'Fladdrar: skota hem';
            cls = 'bad';
        } else if (run) {
            t = full || alpha < flat ? 'Drar platt läns' : 'Släpp mer skot';
            cls = full || alpha < flat ? 'good' : 'bad';
        } else if (alpha < .62) {
            t = 'Lite löst: skota hem';
        } else if (alpha > 1.55) {
            t = full ? 'Fullt utsläppt' : 'Överskotat: släpp skot';
            cls = full ? 'good' : 'bad';
        } else if (alpha > 1.25) {
            t = full ? 'Fullt utsläppt' : 'Lite hårt: släpp lite';
        } else {
            t = 'Bra trim';
            cls = 'good';
        }
        if (id === 'mainHint' && cls !== 'bad' && Math.abs(b.filt ? b.filt.heel : 0) > 27 * DEG) {
            t = 'Överriggad: släpp eller reva';
            cls = 'bad';
        }
        const e = $(id);
        t = tr(t);
        if (e.textContent !== t) { e.textContent = t; }
        e.className = 'hint ' + cls;
    }

    // SailSteer style: heading up, wind arrows on the rim, laylines from the boat
    draw(s, c) {
        const g = this.ctx, k = this.zoom, W = 720, C = W / 2, R = 292, up = c.head === 'jib' || c.head === 'none' || c.head === 'code0';
        g.clearRect(0, 0, W, W);
        g.save();
        g.translate(C, C + 6);
        const at = (a, r) => [Math.sin(a) * r, -Math.cos(a) * r];
        const arc = (a0, a1, r, col, w) => {
            g.beginPath();
            g.arc(0, 0, r, a0 - Math.PI / 2, a1 - Math.PI / 2);
            g.strokeStyle = col;
            g.lineWidth = w;
            g.stroke();
        };
        g.beginPath();
        g.arc(0, 0, R + 22, 0, 7);
        g.fillStyle = PAL.card;
        g.fill();
        // compass rose turns under the lubber line
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        for (let d = 0; d < 360; d += 10) {
            const a = d * DEG - s.hdg, big = d % 30 === 0;
            g.beginPath();
            g.moveTo(...at(a, R + 20));
            g.lineTo(...at(a, R + (big ? 4 : 11)));
            g.strokeStyle = big ? PAL.text : PAL.dim;
            g.lineWidth = big ? 3 : 2;
            g.stroke();
            if (big) {
                const t = { 0: 'N', 90: 'Ö', 180: 'S', 270: 'V' }[d];
                g.save();
                g.translate(...at(a, R + 2 - 18 * k));
                g.rotate(a);
                g.fillStyle = t ? PAL.text : PAL.dim;
                g.font = `${t ? 700 : 500} ${(t ? 28 : 21) * k}px "Avenir Next", system-ui, sans-serif`;
                g.fillText(t ? tr(t) : d / 10, 0, 0);
                g.restore();
            }
        }
        // no-go band, red to port and green to starboard
        arc(-60 * DEG, -20 * DEG, R - 26 - 18 * k, PAL.port, 10);
        arc(20 * DEG, 60 * DEG, R - 26 - 18 * k, PAL.stbd, 10);
        // laylines: headings on either tack, course over ground side of the true wind
        const la = Math.abs(s.twa) < Math.PI / 2 ? 43 * DEG : (up ? 160 : 145) * DEG;
        for (const [sg, col] of [[-1, PAL.stbd], [1, PAL.port]]) {
            const a = s.twa + sg * la;
            g.beginPath();
            g.moveTo(0, 0);
            g.lineTo(...at(a, R - 40));
            g.setLineDash([14, 9]);
            g.strokeStyle = col;
            g.lineWidth = 4;
            g.stroke();
            g.setLineDash([]);
        }
        // boat
        g.beginPath();
        g.moveTo(0, -122);
        g.bezierCurveTo(46, -62, 56, 20, 42, 112);
        g.lineTo(-42, 112);
        g.bezierCurveTo(-56, 20, -46, -62, 0, -122);
        g.fillStyle = '#25313b';
        g.fill();
        g.strokeStyle = PAL.text;
        g.lineWidth = 3;
        g.stroke();
        // sails
        const sail = (x, y, a, l, col, side = Math.sign(a)) => {
            const ex = x + Math.sin(a) * l, ey = y + Math.cos(a) * l, nx = Math.cos(a) * side * l * .16, ny = -Math.sin(a) * side * l * .16;
            g.beginPath();
            g.moveTo(x, y);
            g.quadraticCurveTo((x + ex) / 2 + nx, (y + ey) / 2 + ny, ex, ey);
            g.strokeStyle = col;
            g.lineWidth = 5;
            g.stroke();
        };
        if (this.boat.reefPos < .95) { sail(0, -34, -this.boat.boom, 92, PAL.text); }
        if (this.boat.headSet > .1) { sail(0, -116, -this.boat.headAngle, { jib: 80, code0: 118, gennaker: 128, none: 0 }[this.boat.headType], this.boat.headType === 'gennaker' ? PAL.accent : PAL.dim, -bellySide(this.boat.headType, this.boat.headAngle, (this.boat.filt || this.boat.out).awa)); }
        // rudder
        g.save();
        g.translate(0, 112);
        g.rotate(-s.rud);
        g.fillStyle = PAL.accent;
        g.fillRect(-4, 0, 8, 40);
        g.restore();
        // course over ground
        const cg = s.cog - s.hdg;
        g.save();
        g.translate(...at(cg, R + 8));
        g.rotate(cg);
        g.beginPath();
        g.moveTo(0, -11);
        g.lineTo(9, 0);
        g.lineTo(0, 11);
        g.lineTo(-9, 0);
        g.closePath();
        g.strokeStyle = PAL.accent;
        g.lineWidth = 4;
        g.stroke();
        g.restore();
        const arrow = (a, col, t, len, w) => {
            g.save();
            g.rotate(a);
            g.translate(0, -R - 8);
            g.beginPath();
            g.moveTo(0, (52 + len) * (k + 1) / 2);
            g.lineTo(-w * k, 0);
            g.lineTo(0, 14 * k);
            g.lineTo(w * k, 0);
            g.closePath();
            g.fillStyle = col;
            g.strokeStyle = '#0b1014';
            g.lineWidth = 4;
            g.stroke();
            g.fill();
            g.translate(0, 33 * k);
            g.rotate(-a);
            g.fillStyle = '#0b1014';
            g.scale(k, k);
            g.font = '800 26px "Avenir Next", system-ui, sans-serif';
            g.fillText(t, 0, 1);
            g.restore();
        };
        arrow(s.twa, PAL.tru, 'T', 66, 30);
        arrow(s.awa, PAL.app, 'A', 66, 30);
        // autopilot target
        if (c.pilot !== 'manual') {
            const a = c.pilot === 'compass' ? c.target - s.hdg : s.awa - c.target;
            g.save();
            g.rotate(a);
            g.fillStyle = PAL.accent;
            g.beginPath();
            g.moveTo(0, -R + 2);
            g.lineTo(-13, -R - 22);
            g.lineTo(13, -R - 22);
            g.fill();
            g.restore();
        }
        // heading box
        g.translate(0, 49);
        g.scale(k, k);
        g.fillStyle = '#0b1014';
        g.strokeStyle = PAL.line;
        g.lineWidth = 3;
        g.beginPath();
        g.roundRect(-72, -31, 144, 62, 10);
        g.fill();
        g.stroke();
        g.fillStyle = PAL.text;
        g.font = '700 44px "Avenir Next", system-ui, sans-serif';
        g.fillText(compass(s.hdg), 4, 2);
        g.restore();
    }
}
