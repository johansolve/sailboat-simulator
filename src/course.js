// Sailing school: short exercises with a coach. Each step says what to do, hints while it is not right, and is held for a while.
import { DEG, KN, trimFor, wrap } from './physics.js';
import { Dial, NO_GO, TACKS, pointOfSail, tackSide } from './dial.js';
import { num, tr } from './i18n.js';
import { paint } from './ui.js';

const $ = id => document.getElementById(id), clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const WIND = { tws: 4.5, hs: .2 };
const store = {
    get() { try { return JSON.parse(localStorage.getItem('course')) || []; } catch { return []; } },
    set(v) { try { localStorage.setItem('course', JSON.stringify(v)); } catch { /* not remembered */ } }
};
const between = (x, a, b) => x >= a && x <= b;
const steerHint = (s, a, b) => s.a < a ? 'Fall av: styr bort från vinden' : s.a > b ? 'Lova: styr upp mot vinden' : '';
// the shared sheet says for which wind angle the sails are set. Off the wind they do not luff when eased too far, there it is by feel
const byFeel = s => s.a > 115, slack = s => byFeel(s) ? 20 : 14, trimmed = s => Math.abs(s.off) < slack(s);
const sheetHint = s => s.off > slack(s) ? byFeel(s) ? 'För löst: skota hem lite och känn efter' : 'Seglen fladdrar: skota hem' : s.off < -slack(s) ? 'Skotat för hårt: släpp lite' : '';
const course = (a, b) => ({ test: s => between(s.a, a, b), tip: s => steerHint(s, a, b), show: d => d.steer((a + b) / 2) });
const sailing = (a, b) => ({ test: s => between(s.a, a, b) && trimmed(s), tip: s => steerHint(s, a, b) || sheetHint(s), show: d => { d.steer((a + b) / 2); d.trim(); } });
// the side is named, it is not obvious to a beginner nor after a tack
const leeTip = s => s.side > 0 ? 'Skota focken i lä: babords skot' : 'Skota focken i lä: styrbords skot';
const windTip = s => s.side > 0 ? 'Skota focken i lovart: styrbords skot' : 'Skota focken i lovart: babords skot';
const closeHauled = { test: s => between(s.a, 38, 62) && s.leeJib && s.jib > .6 && s.main > .6 && s.u > 2.8, tip: s => !s.leeJib ? leeTip(s) : s.jib <= .6 ? 'Skota hem focken' : s.main <= .6 ? 'Skota hem storen' : steerHint(s, 40, 60) || 'Bra, vänta på farten', show: d => { d.steer(48); d.lee(); d.main(.85); } };
const tackTip = s => !s.swapped ? 'Ratten mot vinden och håll i, hela vägen genom vindögat' : !s.leeJib || s.jib <= .6 ? 'Nu: skota focken på andra sidan' : s.a > 65 ? 'Lova lite, du föll av för långt' : s.a < 38 ? 'Fortsätt svänga tills pilen är ute ur det röda' : 'Räta upp ratten och få upp farten';
// swapped: on the other tack than when the step began
const tack = { redo: { from: [50, 4.5] }, enter: s => { s.tack = s.side; }, hold: 2, test: s => s.swapped && between(s.a, 36, 70) && s.leeJib && s.jib > .6 && s.u > 1.5, tip: tackTip,
    show: d => { if (d.s.swapped) { d.steer(50, d.s.side); } else { d.wheel(d.s.side * .75); } if (d.s.swapped || d.s.a < 12) { d.lee(1, -d.s.tack); } } };
// only with speed enough to get through
const fastTack = { ...tack, test: s => s.fast && tack.test(s), enter: s => { s.tack = s.side; s.fast = false; }, tip: s => s.fast ? tackTip(s) : 'Skaffa fart först, minst tre knop',
    show: d => { if (d.s.fast) { tack.show(d); } else { d.steer(50); d.lee(); } } };
// what keeps her from it is always said, or the learner waits for nothing
const abackTip = s => !s.back ? windTip(s) : s.jib < .75 ? 'Skota hem focken mer i lovart' : !between(s.main, .2, .62) ? 'Storskotet till ungefär hälften' : '';
const hove = s => !abackTip(s) && s.wheel > .9 && s.u < 2.6 && between(s.a, 38, 108);
// too slow to turn through the wind: she has to pick up speed and start over
const slowed = s => {
    s.dead = !s.swapped && (s.dead ? s.u < 3.3 : s.slow && s.u < .8 && s.a > 12);
    s.slow = !s.dead && (s.slow || s.u < 3);
};
// one who knows how goes straight for it, jib aback and helm to windward
const going = s => s.back && s.wheel > .6;
const ahead = { to: 3, test: s => going(s) && !abackTip(s) && s.u < 3.5 };

// levers: none (she trims herself), both (one sheet for both sails), split (mainsheet, and the jib to either side)
// pilot: the autopilot steers. from: wind angle and knots, for the lesson or for a step that always starts there,
// lock: the wheel can be locked. ahead: when the learner is already on a later step, and which. redo: the same when a step is done over, with the sheets and the wheel if they matter
export const LESSONS = [
    { name: 'Vindögat och kurserna', levers: 'none', from: [60, 4], steps: [
        { say: 'Den blå pilen är vinden. Styr med ratten så att den kommer rakt från sidan: halvvind. Släpper du ratten går den sakta tillbaka mot mitten.', hold: 5, ...course(78, 102) },
        { say: 'Lova, alltså styr upp mot vinden, till bidevind. Håll pilen strax utanför det röda.', redo: { from: [90, 4] }, hold: 5, ...course(42, 64) },
        { say: 'Lova tills pilen är inne i det röda. Det är vindögat, dit kan ingen segelbåt segla: seglen fladdrar och farten dör.', hold: 3, test: s => s.a < NO_GO - 5 && s.u < 3, tip: s => s.a < NO_GO - 5 ? 'Håll kvar och se på farten' : 'Lova mer, längre in i det röda', show: d => d.point(20) },
        { say: 'Fall av, alltså styr bort från vinden, till halvvind och få upp farten igen.', redo: { from: [22, 1.5] }, hold: 3, test: s => between(s.a, 72, 112) && s.u > 3, tip: s => steerHint(s, 75, 110) || 'Bra, vänta på farten', show: d => d.steer(90) },
        { say: 'Fall av mer, så att vinden kommer snett bakifrån: slör.', hold: 5, ...course(118, 150) },
        { say: 'Prova själv: segla bidevind igen.', solo: true, redo: { from: [135, 4] }, hold: 8, ...course(42, 64) }] },
    { name: 'Skota', levers: 'both', pilot: true, from: [110, 4], steps: [
        { say: 'Autopiloten styr, du skotar. Skotet är linan som bestämmer hur långt ut seglet får gå. Släpp på det tills seglen fladdrar och se på farten: släppta skot är din broms.', hold: 3, test: s => s.off > 35, tip: () => 'Släpp mer skot', show: d => d.sheet(.05) },
        { say: 'Skota hem precis så mycket att de slutar fladdra. Där drar de bäst.', redo: { sheet: .1 }, hold: 5, test: trimmed, tip: sheetHint, show: d => d.trim() },
        { say: 'Skota för hårt och se vad som händer med farten. Seglen står stilla och ser rätt ut, men båten bromsar.', hold: 7, test: s => s.off < -36, tip: () => 'Skota hem mer', show: d => d.sheet(1) },
        { say: 'Hitta rätt läge igen: släpp tills det fladdrar, skota hem tills det slutar.', redo: { sheet: .95 }, hold: 5, test: trimmed, tip: sheetHint, show: d => d.trim() },
        { say: 'Prova själv: båten faller av till slör. Här fladdrar seglen inte om du släpper för mycket, så gå på känsla: släpp ut långt och leta upp läget där farten är bäst.', solo: true, twa: 145, hold: 6, test: s => s.a > 132 && trimmed(s), tip: sheetHint, show: d => d.trim() }] },
    { name: 'Lova och falla av', levers: 'both', from: [60, 4], steps: [
        { say: 'Nu styr och skotar du. Hitta halvvind med rätt skotade segel.', hold: 5, ...sailing(75, 105) },
        { say: 'Lova till bidevind och skota hem medan du svänger.', redo: { from: [90, 4] }, hold: 5, ...sailing(42, 64) },
        { say: 'Fall av till slör och släpp på skotet medan du svänger. Med vinden snett bakifrån fladdrar seglen inte, så där skotar du på känsla och efter farten.', hold: 5, ...sailing(118, 150) },
        { say: 'Prova själv: lova hela vägen från slör till bidevind med farten kvar.', solo: true, redo: { from: [130, 4] }, hold: 8, ...sailing(42, 64) }] },
    { name: 'Slå', levers: 'split', from: [80, 4], steps: [
        { say: 'Segla bidevind med fart, för utan fart blir det inget slag. Focken, det främre seglet, har nu egna skot, ett på varje sida. Skota den i lä, sidan dit vinden blåser, och skota hem storseglet.', hold: 5, ...closeHauled },
        { say: 'Slå: ratten mot vinden. När fören gått genom vindögat skotar du focken på andra sidan, det gamla skotet släpps av sig självt. Räta upp ratten när pilen är ute ur det röda.', ...tack },
        { say: 'Få upp farten till minst tre knop och slå sedan tillbaka. Lagom roder: för lite och du fastnar, för mycket och du bromsar.', ...fastTack },
        { say: 'Nu har du fastnat i vindögat. Skota focken hårt åt ena sidan så att den står back, med vinden på fel sida. Då trycker vinden runt fören.', from: [0, 0], loose: true, hold: 1, test: s => s.a > 45, tip: s => s.jib < .6 ? 'Skota focken hårt åt ena sidan' : 'Bra, fören faller av. Vänta', show: d => { d.jib(.95); d.wheel(0); } },
        { say: 'Skota om focken till lä och segla igång.', redo: { from: [55, .5], back: true }, enter: s => { s.stuck = false; }, hold: 2, test: s => s.leeJib && s.jib > .5 && s.u > 2 && s.a > 40, tip: s => !s.leeJib || s.jib <= .5 ? leeTip(s) : steerHint(s, 50, 90) || (s.u < 1 && s.jib > .7 ? 'Släpp lite på skoten så att hon kommer igång' : 'Bra, vänta på farten'),
            // hauled in hard she makes little way: sheets eased until she moves
            show: d => { d.s.stuck = d.s.u < 1 && d.s.a > 88 || d.s.stuck && d.s.u < 1.8 && d.s.a > 65; d.steer(d.s.stuck ? 75 : 60); d.main(d.s.stuck ? .5 : .7); d.lee(d.s.stuck ? .3 : 1); } },
        { say: 'Prova själv: skaffa fart, minst tre knop, och gör ett slag till.', solo: true, ...fastTack }] },
    { name: 'Ligga bi', extra: true, lock: true, levers: 'split', wind: { tws: 7, hs: .6 }, from: [75, 4.5], intro: 'Alla båtar ligger bi på sitt eget sätt. Här lär du dig principen.',
        outro: 'Prova på din egen båt en lugn dag med gott om plats i lä. Börja med focken back, storen lite släppt och ratten mot lovart (har du rorkult: rorkulten mot lä), och justera tills hon ligger lugnt med vinden snett förifrån och bara driver sakta. En del båtar vill ha mer eller mindre stor, och några ligger inte bi alls.', steps: [
        { say: 'Ligga bi är att parkera båten till havs. Segla först bidevind med fart.', hold: 3, ahead, ...closeHauled, tip: s => going(s) ? abackTip(s) || 'Vänta ut farten' : closeHauled.tip(s) },
        { say: 'Styr upp i vindögat och håll båten där tills farten är under tre knop. Fortsätt sedan styra över till andra bogen, så att vinden kommer in från andra sidan. Rör inte fockskotet, så hamnar focken back i lovart, sidan vinden kommer från.', redo: { from: [50, 5] }, enter: s => { s.tack = s.side; s.slow = s.dead = false; }, hold: 1, ahead, test: s => { slowed(s); return s.swapped && s.back && s.a > 30; }, tip: s => s.swapped ? s.back ? 'Låt focken stå back' : windTip(s) : s.dead ? 'För lite fart för att komma igenom: fall av och få upp farten först' : s.slow ? 'Nu: fortsätt styra över till andra bogen' : s.a > 25 ? 'Styr upp i vindögat, rör inte focken' : 'Vänta, farten ska under tre knop', show: d => { if (d.s.swapped) { d.steer(55, d.s.side); } else if (d.s.dead) { d.steer(60); } else if (d.s.slow) { d.wheel(d.s.side * .75); } else { d.point(15); } } },
        { say: 'Släpp på storskotet till ungefär hälften och låt farten dö ut.', redo: { from: [55, 4], back: true }, hold: 2, test: s => !abackTip(s) && s.u < 3.5, tip: s => abackTip(s) || (s.a > 75 ? 'Lova lite' : 'Vänta ut farten'), show: d => { d.steer(55, d.s.side); d.main(.4); } },
        { say: 'Vrid ratten fullt mot lovart och lås rodret där. Gör sedan ingenting på en halv minut.', redo: { from: [58, 2], back: true, main: .4 }, hold: 30, test: hove, tip: s => abackTip(s) || (s.wheel <= .9 ? 'Ratten fullt mot lovart' : !s.locked ? 'Lås rodret' : hove(s) && s.slick > .6 ? 'Ser du virvlarna i lovart? Nu ligger du bi.' : 'Vänta, båten lugnar sig'), show: d => { d.wheel(d.s.side); d.main(.4); } },
        { say: 'Segla vidare: räta upp ratten så faller båten av och tar fart. Det går fortare med focken skotad i lä.', redo: { from: [62, 1], back: true, main: .4, wheel: 1 }, hold: 2, test: s => s.wheel < .4 && s.u > 2.5, tip: s => s.wheel > .25 || s.wheel < -.5 && !s.leeJib ? 'Räta upp ratten' : s.main > .5 && s.a > 90 && s.u < 2.5 ? 'Släpp på storskotet' : !s.leeJib ? leeTip(s) : s.jib <= .4 ? 'Skota hem focken' : s.a < NO_GO ? steerHint(s, NO_GO, 180) : 'Bra, vänta på farten', show: d => { d.steer(52, d.s.side); d.lee(); d.main(.85); } }] }
];

export class Course {
    // act: enter(), leave(), place(), fresh(), sea(tws, hs), say(text)
    constructor(boat, env, act) {
        Object.assign(this, { boat, env, act, on: false, intro: false, lesson: -1, step: 0, demo: false, done: false, prog: 0, tip: '', sheet: 1, clock: 0, passed: store.get(), locked: false, s: {} });
        this.dial = new Dial($('cDial'), d => this.nudge('wheel', d), () => !this.steered);
        // in the panel, and on the big picture when the panel is folded away
        this.lists = [...document.querySelectorAll('.lessons')];
        const list = LESSONS.map((l, i) => `<button type="button" data-lesson="${i}"><b></b><span>${tr(l.name)}${l.extra ? ` <small>${tr('frivillig')}</small>` : ''}</span></button>`).join('');
        for (const el of this.lists) {
            el.innerHTML = list;
            el.addEventListener('click', e => {
                const b = e.target.closest('button');
                if (b) {
                    this.start(+b.dataset.lesson);
                    b.blur();
                }
            });
        }
        $('course').addEventListener('click', () => { if (this.on) { this.leave(); } else { this.open(); } });
        // space is for the wheel after a click on a button
        for (const id of ['cShow', 'cAgain', 'cNext', 'cLock']) { $(id).addEventListener('click', e => { if (e.detail) { $(id).blur(); } }); }
        $('cShow').addEventListener('click', () => this.show());
        $('cAgain').addEventListener('click', () => this.again());
        $('cLock').addEventListener('click', () => this.lock());
        $('cRestart').addEventListener('click', () => $('restartBox').showModal());
        $('restartNo').addEventListener('click', () => $('restartBox').close());
        $('restartYes').addEventListener('click', () => {
            $('restartBox').close();
            this.restart();
        });
        for (const id of ['cNext', 'cStart']) { $(id).addEventListener('click', () => this.next()); }
        for (const id of ['cSheet', 'cMain']) { $(id).addEventListener('input', () => this.set(id.slice(1).toLowerCase(), $(id).value / 100)); }
        // taking in one jib sheet lets go the other
        for (const [id, side] of [['cPort', -1], ['cStbd', 1]]) { $(id).addEventListener('input', () => this.set('jib', side * $(id).value / 100)); }
        // the arrow keys go back to the wheel once a slider has been dragged
        $('school').addEventListener('pointerup', e => { if (e.target.type === 'range') { e.target.blur(); } });
        this.marks();
    }

    // at a lesson, or at the introduction
    open(i) {
        if (this.on) {
            if (i in LESSONS) { this.start(i); } else { this.welcome(); }
            return;
        }
        this.on = true;
        this.before = { tws: this.env.tws, hs: this.env.hs, gust: this.env.gust };
        document.body.classList.add('learn');
        $('course').setAttribute('aria-pressed', true);
        this.act.enter();
        if (i in LESSONS) { this.start(i); } else { this.welcome(); }
    }

    // what it is about, while the autopilot sails
    welcome() {
        this.start(0);
        this.intro = true;
        Object.assign(this.boat.control, { pilot: 'twa', target: 90 * DEG });
        this.marks();
        document.body.classList.add('welcome');
        $('cStart').focus({ preventScroll: true });
    }

    leave() {
        if (!this.on) { return; }
        this.on = this.demo = this.intro = false;
        document.body.classList.remove('learn', 'welcome');
        $('miniName').textContent = tr('Fart');
        $('course').setAttribute('aria-pressed', false);
        Object.assign(this.boat.control, { jibSide: 0, pilot: 'awa' });
        this.act.sea(this.before.tws, this.before.hs, this.before.gust);
        this.act.leave();
    }

    start(i) {
        const l = LESSONS[i], w = l.wind || WIND;
        Object.assign(this, { lesson: i, step: 0, done: false, skipped: false, intro: false });
        this.act.fresh();
        this.act.sea(w.tws, w.hs, 0);
        this.begin(true);
        if (l.intro) { this.act.say(tr(l.intro)); }
        this.marks();
    }

    get now() { return LESSONS[this.lesson].steps[this.step]; }

    begin(place) {
        const l = LESSONS[this.lesson], st = this.now, c = this.boat.control, re = place && st.redo || {}, from = st.from || re.from || place && l.from;
        Object.assign(this, { demo: false, held: 0, early: 0, prog: 0, tip: '', wait: 0 });
        if (from) { this.place(from, st.loose, re); }
        c.pilot = l.pilot ? 'twa' : 'manual';
        if (l.pilot) { c.target = (Math.sign(this.boat.out.twa) || 1) * (st.twa || l.from[0]) * DEG; }
        this.look();
        if (st.enter) { st.enter(this.s); }
        this.look();
    }

    // on the spot, at a wind angle and a speed, sails set for it
    place([a, kn], loose, { back, sheet, ...own }) {
        const b = this.boat, c = b.control, { n, e } = b, l = LESSONS[this.lesson], t = trimFor(loose ? 30 : this.aheadOf(a));
        Object.assign(c, { reef: 0, head: 'jib', autoTrim: l.levers === 'none', wheel: 0, pilot: 'manual', traveller: 0, kicker: .6, jibSide: l.levers === 'split' ? -1 : 0, ...t });
        if (loose) { Object.assign(c, { headSheet: .05, mainSheet: .5 }); }
        if (back) { Object.assign(c, { jibSide: 1, headSheet: 1 }); }
        if ('main' in own) { c.mainSheet = own.main; }
        if ('wheel' in own) { c.wheel = own.wheel; }
        b.reset(wrap(this.env.twd - a * DEG));
        Object.assign(b, { n, e, u: kn * KN, reefPos: 0 });
        this.locked = false;
        this.sheet = sheet || clamp((180 - this.aheadOf(a)) / 155, 0, 1);
        this.act.place();
    }

    // rough apparent wind angle at a true one
    aheadOf(a) { return Math.atan2(Math.sin(a * DEG), Math.cos(a * DEG) + .42) / DEG; }

    // the boat as the steps see her: angles in degrees off the wind, knots, wheel positive towards the wind
    look() {
        const b = this.boat, c = b.control, s = this.s, f = b.filt || b.out, side = Math.sign(f.twa) || 1;
        Object.assign(s, { a: Math.abs(f.twa) / DEG, side, u: b.u / KN, off: 180 - 155 * this.sheet - Math.abs(f.awa) / DEG, main: c.mainSheet, jib: c.headSheet, leeJib: c.jibSide === -side, back: c.jibSide === side, wheel: c.wheel * side, locked: this.locked || this.demo, slick: b.slick });
        s.swapped = side !== s.tack && s.a < 120;
        if (s.u > 3) { s.fast = true; }
        return s;
    }

    // by the autopilot, the wheel is not the learner's
    get steered() { return this.on && (this.intro || !!LESSONS[this.lesson].pilot); }

    // the learner takes over from the demonstration
    take() {
        if (!this.on || !this.demo) { return false; }
        this.again();
        this.act.say(tr('Nu är det din tur'));
        return true;
    }

    // what there is to handle in this exercise
    may(what) {
        if (!this.on || this.intro) { return false; }
        return what === 'wheel' ? !this.steered : LESSONS[this.lesson].levers === (what === 'sheet' ? 'both' : 'split');
    }

    // from a slider, a key or the phone
    set(what, v) {
        if (!this.may(what)) { return; }
        this.take();
        const c = this.boat.control;
        if (what === 'wheel') {
            c.pilot = 'manual';
            c.wheel = clamp(v, -1, 1);
            this.locked = false;
        } else if (what === 'sheet') {
            this.sheet = clamp(v, 0, 1);
        } else if (what === 'main') {
            c.mainSheet = clamp(v, 0, 1);
        } else {
            c.headSheet = Math.min(Math.abs(v), 1);
            c.autoTrim = false;
            c.jibSide = Math.sign(v) || c.jibSide;
        }
    }

    // from where it is; the touch that ends the demonstration does nothing more, its settings are not the learner's
    nudge(what, d) {
        if (!this.may(what) || this.take()) { return; }
        const c = this.boat.control;
        this.set(what, { wheel: c.wheel, sheet: this.sheet, main: c.mainSheet }[what] + d);
    }

    // takes in the jib sheet on one side, -1 port and 1 starboard, or eases it
    haul(side, d) {
        if (!this.may('jib') || this.take()) { return; }
        const c = this.boat.control, own = c.jibSide === side;
        if (own || d > 0) { this.set('jib', side * clamp((own ? c.headSheet : 0) + d, 0, 1)); }
    }

    jib() { const c = this.boat.control; return c.headSheet * (c.jibSide || 1); }

    show() {
        if (this.done || this.demo || this.intro) { return; }
        this.begin(true);
        this.demo = true;
    }

    // where it stands, until someone turns it
    lock() {
        if (!this.on || this.intro || this.demo || !LESSONS[this.lesson].lock) { return; }
        this.locked = !this.locked;
        this.boat.control.pilot = 'manual';
        this.dial.w = 0;
    }

    again() {
        if (this.intro) { return; }
        if (this.done) { this.start(this.lesson); } else { this.begin(true); }
    }

    // from the introduction, with nothing passed
    restart() {
        this.passed = [];
        store.set(this.passed);
        this.welcome();
    }

    next() {
        if (this.intro) {
            // the first one not passed
            this.start(Math.max(LESSONS.findIndex((l, i) => !l.extra && !this.passed.includes(i)), 0));
        } else if (this.done) { this.start((this.lesson + 1) % LESSONS.length); } else { this.pass(true); }
    }

    // a step skipped leaves the boat anywhere, so the next one is set up for her
    pass(skip = false) {
        if (this.step + 1 < LESSONS[this.lesson].steps.length) {
            this.step++;
            this.begin(skip);
            return;
        }
        this.done = true;
        this.skipped = skip;
        this.tip = '';
        this.prog = 1;
    }

    // what the demonstration does with the controls
    hands(dt) {
        const b = this.boat, c = b.control, s = this.s, go = (x, t, r) => x + clamp(t - x, -r * dt, r * dt);
        const d = {
            s,
            steer: (a, side = s.side) => {
                if (this.steered) { return; }
                c.pilot = 'twa';
                c.target = side * a * DEG;
            },
            wheel: v => {
                c.pilot = 'manual';
                c.wheel = go(c.wheel, v, .6);
            },
            // by hand, the autopilot will not go that high
            point: a => d.wheel(s.side * clamp((s.a - a) * .03, -.6, .6)),
            sheet: v => { this.sheet = go(this.sheet, v, .25); },
            trim: () => d.sheet((180 - Math.abs(b.filt.awa) / DEG) / 155),
            main: v => { c.mainSheet = go(c.mainSheet, v, .2); },
            jib: v => { c.headSheet = go(c.headSheet, v, .5); },
            lee: (v = 1, side = s.side) => {
                // let go on the old side before taking it in on the new one
                if (c.jibSide !== -side) {
                    d.jib(0);
                    if (c.headSheet < .05) { c.jibSide = -side; }
                } else { d.jib(v); }
            }
        };
        this.now.show(d);
    }

    tick(dt) {
        if (!this.on || !this.boat.filt) { return; }
        const l = LESSONS[this.lesson], c = this.boat.control, s = this.look();
        if (this.demo) { this.hands(dt); }
        if (l.levers === 'both') { Object.assign(c, trimFor(180 - 155 * this.sheet)); }
        if (this.done || this.intro) { return; }
        const st = this.now, ok = st.test(s);
        // a short slip costs a little, not everything
        this.held = ok ? this.held + dt : Math.max(this.held - 2 * dt, 0);
        this.early = st.ahead && !this.demo && st.ahead.test(s) ? this.early + dt : 0;
        if (this.early > 2) {
            this.step = st.ahead.to;
            this.begin(false);
            return;
        }
        this.prog = Math.min(this.held / (st.hold || 2), 1);
        this.wait -= dt;
        if (this.wait <= 0) {
            // one hint at a time, long enough to read
            const tip = st.solo && !this.demo ? '' : st.tip(s) || (ok ? 'Bra, håll kvar' : '');
            if (tip !== this.tip) { this.wait = 1.5; }
            this.tip = tip;
        }
        if (this.prog < 1) { return; }
        if (this.demo) {
            this.begin(true);
            this.act.say(tr('Nu är det din tur'));
            return;
        }
        const last = this.step + 1 === l.steps.length;
        this.pass();
        if (last && !this.passed.includes(this.lesson)) {
            this.passed.push(this.lesson);
            store.set(this.passed);
            this.marks();
        }
    }

    marks() {
        for (const el of this.lists) {
            [...el.children].forEach((b, i) => {
                b.firstChild.textContent = this.passed.includes(i) ? '✓' : LESSONS[i].extra ? '+' : i + 1;
                b.classList.toggle('passed', this.passed.includes(i));
                b.setAttribute('aria-pressed', !this.intro && i === this.lesson);
            });
        }
    }

    // for the phone and the texts on screen; Swedish, translated where it is shown
    report() {
        const l = LESSONS[this.lesson], list = { at: this.intro ? -1 : this.lesson, passed: this.passed };
        if (this.intro) { return { ...list, drift: null, levers: 'none', pilot: true, intro: true, name: 'Seglarkurs', n: 0, of: 0, say: 'Läs introduktionen på stora skärmen och tryck sedan på Börja här.', tip: '', prog: 0, demo: false, done: false, sheet: 0, main: 0, jib: 0 }; }
        // hove to, what matters is how fast she drifts
        return { ...list, drift: this.boat.slick > .5 ? +this.boat.out.sog.toFixed(3) : null, levers: l.levers, pilot: !!l.pilot, lock: !!l.lock, locked: this.locked, name: l.name, n: this.step + 1, of: l.steps.length, say: this.skipped ? 'Överhoppat, övningen är inte avklarad.' : this.done ? l.outro || 'Klart! Du kan gå vidare till nästa övning.' : this.now.say, tip: this.tip, prog: +this.prog.toFixed(2), demo: this.demo, done: this.done, sheet: +this.sheet.toFixed(3), main: +this.boat.control.mainSheet.toFixed(3), jib: +this.jib().toFixed(3) };
    }

    update(dt) {
        if (!this.on || !this.boat.filt) { return; }
        this.clock += dt;
        const r = this.report(), set = (id, t) => { if ($(id).textContent !== t) { $(id).textContent = t; } };
        document.body.classList.toggle('welcome', this.intro);
        $('cDial').classList.toggle('locked', this.steered);
        this.dial.draw(this.boat, Math.sin(this.clock * 16));
        const tack = tackSide(this.boat.filt.twa);
        set('cPoint', tr(pointOfSail(this.boat.filt.twa)));
        set('cTack', tr(TACKS[tack]));
        $('cTack').dataset.side = tack;
        const name = tr(r.drift === null ? 'Fart' : 'Drift'), speed = num(Math.max(r.drift === null ? this.boat.u : r.drift, 0) / KN, 1);
        set('cSpeedName', name);
        set('cSpeed', speed);
        set('miniName', name);
        set('bspMini', speed);
        set('cAngle', Math.round(this.s.a) + '°');
        $('cAngleBox').hidden = this.lesson < 3;
        set('coachName', `${tr(r.name)} ${r.done ? '' : `${r.n}/${r.of}`}`);
        set('coachSay', tr(r.say));
        set('coachTip', r.demo ? tr('Visar') + (r.tip ? ': ' + tr(r.tip) : '') : tr(r.tip));
        $('coachBar').style.scale = `${r.prog} 1`;
        $('cShow').disabled = r.demo || r.done || this.intro;
        $('cAgain').disabled = this.intro;
        $('cLock').hidden = this.intro || !LESSONS[this.lesson].lock;
        $('cLock').disabled = r.demo;
        $('cLock').setAttribute('aria-pressed', this.locked);
        set('cNext', tr(this.intro ? 'Börja' : r.done ? 'Nästa övning' : 'Hoppa över'));
        $('cNext').classList.toggle('go', r.done || this.intro);
        $('bothRow').hidden = r.levers !== 'both';
        $('splitRow').hidden = r.levers !== 'split';
        for (const [id, v] of [['cSheet', r.sheet], ['cMain', r.main], ['cPort', Math.max(-r.jib, 0)], ['cStbd', Math.max(r.jib, 0)]]) {
            if (document.activeElement !== $(id) || r.demo) { $(id).value = v * 100; }
            paint($(id));
        }
    }
}
