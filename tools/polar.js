// Steady-state speeds from the simulator, against the boat's polar if it has one.
import { Boat, DEG, HEADSAILS, KN, polar } from '../src/physics.js';
export function run(tws, twa, head, reef = 0, pilot = 'twa', T = 110) {
    const b = new Boat();
    Object.assign(b.control, { head, reef, pilot, target: twa * DEG });
    b.reset(-Math.max(twa, 35) * DEG);
    const env = { wind: () => ({ speed: tws, dir: 0 }), height: () => 0, hs: 0 };
    const m = { v: 0, heel: 0, rud: 0, lee: 0, awa: 0, twa: 0, k: 0, ms: 0, hs: 0, tr: 0 };
    for (let i = 0; i < T * 60; i++) {
        b.step(1 / 60, env);
        if (i > (T - 25) * 60) {
            m.k++; m.v += b.u / KN; m.heel += b.heel / DEG; m.rud += b.rudder / DEG; m.lee += b.out.leeway / DEG; m.awa += b.out.awa / DEG; m.twa += b.out.twa / DEG;
            m.ms += b.control.mainSheet; m.hs += b.control.headSheet; m.tr += b.control.traveller;
        }
    }
    for (const k in m) { if (k !== 'k') { m[k] /= m.k; } }
    return m;
}
const f = (x, n = 1) => x.toFixed(n).padStart(6);
if (process.argv[1].endsWith('polar.js')) {
    console.log('Upwind, main + jib, 7 m/s');
    for (const a of [22, 24, 26, 28, 30, 32, 34, 38]) {
        const m = run(7, a, 'jib', 0, 'awa');
        console.log('awa', a, 'twa', f(m.twa), 'kn', f(m.v), 'vmg', f(m.v * Math.cos(m.twa * DEG), 2), 'heel', f(m.heel), 'rud', f(m.rud), 'lee', f(m.lee), 'sheets', f(m.ms, 2), f(m.hs, 2), f(m.tr, 2));
    }
    for (const [head, reefs, angles] of [['jib', { 14: .13, 17: .27 }, [45, 60, 90, 120, 150, 178]], ['gennaker', {}, [100, 120, 140, 160]], ['code0', {}, [55, 70, 90, 110]]]) {
        if (!HEADSAILS[head]) { continue; }
        console.log(head, 'sim kn / polar if any (heel, rudder)');
        for (const t of [3, 5, 7, 10, 14]) {
            if (head !== 'jib' && t > 10) { continue; }
            console.log(String(t).padStart(3) + ' m/s ' + angles.map(a => {
                const m = run(t, a, head, reefs[t] || 0), p = polar(t / KN, a);
                return a + ':' + f(m.v) + (p ? '/' + p.toFixed(1) : '') + ' (' + m.heel.toFixed(0) + ',' + m.rud.toFixed(0) + ')';
            }).join('  '));
        }
    }
}
