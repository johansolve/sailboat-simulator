// Manoeuvres: tack, gybe, sheets eased, waves
import { Boat, DEG, HEADSAILS, KN } from '../src/physics.js';
const g = 9.81;
const env = { wind: () => ({ speed: 7, dir: 0 }), hs: .7, t: 0, height(n, e) { let h = 0; for (const [L, A, d] of [[18, .25, .2], [11, .12, -.3], [27, .16, 0]]) { const k = 2 * Math.PI / L; h += A * Math.cos(k * (n * Math.cos(d) + e * Math.sin(d)) + Math.sqrt(g * k) * this.t); } return h; } };
const b = new Boat();
const go = (T, lab) => { for (let i = 0; i < T * 60; i++) { b.step(1 / 60, env); env.t += 1 / 60; if (i % 180 === 0) { console.log(lab, env.t.toFixed(0).padStart(4), 'awa', (b.out.awa / DEG).toFixed(0), 'twa', (b.out.twa / DEG).toFixed(0), 'kn', (b.u / KN).toFixed(1), 'heel', (b.heel / DEG).toFixed(0), 'pitch', (b.pitch / DEG).toFixed(1), 'rud', (b.rudder / DEG).toFixed(0), 'boom', (b.boom / DEG).toFixed(0), 'head', (b.headAngle / DEG).toFixed(0), 'luff', b.out.mainLuff.toFixed(1), b.out.headLuff.toFixed(1)); } } };
b.reset(-45 * DEG); go(24, 'beat');
b.startTurn('tack'); go(24, 'tack');
b.control.pilot = 'twa'; b.control.target = Math.sign(b.out.twa) * 145 * DEG; b.control.head = HEADSAILS.gennaker ? 'gennaker' : 'jib'; go(36, 'bear');
b.startTurn('gybe'); go(30, 'gybe');
b.control.autoTrim = false; b.control.mainSheet = 0; b.control.headSheet = 0; b.control.head = 'jib'; b.control.target = Math.sign(b.out.twa) * 50 * DEG; go(24, 'eased');
