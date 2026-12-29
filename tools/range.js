// Boat speed over apparent wind angle for every headsail
import { Boat, DEG, HEADSAILS, KN } from '../src/physics.js';
const tws = +(process.argv[2] || 7), env = { wind: () => ({ speed: tws, dir: 0 }), height: () => 0, hs: 0 };
for (const head of ['jib', 'code0', 'gennaker'].filter(h => HEADSAILS[h])) {
    const row = [];
    for (const awa of [30, 38, 45, 60, 75, 90, 100, 110, 120, 130, 145, 160, 170]) {
        const b = new Boat();
        Object.assign(b.control, { head, pilot: 'awa', target: awa * DEG });
        b.reset(-Math.min(awa * 1.25, 172) * DEG);
        for (let i = 0; i < 100 * 60; i++) { b.step(1 / 60, env); }
        row.push(`${(b.out.awa / DEG).toFixed(0)}(${(b.out.twa / DEG).toFixed(0)}): ${(b.u / KN).toFixed(1)}${b.out.headLuff > .3 ? 'L' : ''} h${Math.abs(b.heel / DEG).toFixed(0)}`);
    }
    console.log(head.padEnd(9), row.join(' | '));
}
