// Beating in a seaway: the boat must keep steerage way over the wind range
import { Boat, DEG, KN } from '../src/physics.js';
const g = 9.81;
for (const [tws, reef, head] of [[5, 0, 'jib'], [7, 0, 'jib'], [10, 0, 'jib'], [12, .13, 'jib'], [14, .13, 'jib'], [14, .27, 'jib'], [17, .27, 'jib'], [7, 1, 'jib'], [7, 0, 'none']]) {
    const hs = Math.min(.0165 * Math.pow(tws, 1.88), 3), tp = 3.2 * Math.sqrt(hs) + .8, waves = [];
    for (let i = 0; i < 24; i++) {
        const w = 2 * Math.PI / tp * (.75 + i * .065), k = w * w / g;
        waves.push([Math.min(hs / 4 * Math.sqrt(2 / 24), .1 / k), k, (i * 7 % 11 - 5) * .11, i * 2.4, w]);
    }
    const env = { wind: () => ({ speed: tws, dir: 0 }), hs, t: 0, height(n, e) { return waves.reduce((h, [A, k, d, p, w]) => h + A * Math.cos(k * (n * Math.cos(d) + e * Math.sin(d)) + w * this.t + p), 0); } };
    const b = new Boat(), run = T => {
        let u = 0, heel = 0, min = 9, peak = 0;
        for (let i = 0; i < T * 60; i++) {
            b.step(1 / 60, env);
            env.t += 1 / 60;
            u += b.u / T / 60;
            heel += Math.abs(b.heel) / T / 60;
            min = Math.min(min, b.u);
            peak = Math.max(peak, Math.abs(b.heel));
        }
        return `${(u / KN).toFixed(2)} kn (min ${(min / KN).toFixed(1)}) heel ${(heel / DEG).toFixed(0)} max ${(peak / DEG).toFixed(0)} awa ${(b.out.awa / DEG).toFixed(0)}`;
    };
    Object.assign(b.control, { reef, head });
    b.reset(-45 * DEG);
    run(40);
    const beat = run(60);
    b.startTurn('tack');
    const tack = run(25), after = run(30);
    console.log(tws, reef, head, '| beat', beat, '| tack', tack, '| after', after);
}
