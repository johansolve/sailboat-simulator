// The link between the simulator and a phone. It starts over the relay and moves to a direct
// connection when the two can reach each other, so that the relay only has to introduce them.
const ICE = { iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] };
// closed by the relay for good, see relay/src/index.js
export const TOO_MUCH = 4001, NO_HOST = 4004, REPLACED = 4008, BUSY = 4009, FULL = 4029;

const base64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const secret = () => base64(crypto.getRandomValues(new Uint8Array(16)));
// the room is a hash of the simulator's key: whoever scans the code can not pose as the simulator
export const roomOf = async key => base64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))).slice(0, 16));

export const available = async () => {
    if (!RELAY) { return false; }
    try { return (await fetch(RELAY + '/up')).ok; } catch { return false; }
};

export class Link {
    // on.message(data), on.peer(connected), on.ready(), on.closed(code, final)
    constructor(role, room, id, on) {
        Object.assign(this, { role, on, url: `${RELAY.replace(/^http/, 'ws')}/r/${room}?${role}=${id}`, tries: 0, there: false, relayed: false, queue: Promise.resolve() });
        this.connect();
        this.pulse = setInterval(() => this.ping(), 25000);
    }

    get direct() { return !!this.channel && this.channel.readyState === 'open'; }

    connect() {
        clearTimeout(this.timer);
        const ws = this.ws = new WebSocket(this.url);
        let ready = false;
        this.waiting = false;
        ws.onmessage = e => {
            this.waiting = false;
            if (ws !== this.ws || e.data === 'pong') { return; }
            const m = JSON.parse(e.data);
            if ('peer' in m) {
                this.relayed = m.peer;
                ready = true;
                if (this.on.ready) { this.on.ready(); }
                this.attempts = this.tries = 0;
                // a new offer every time: the other side may have been reloaded, and a direct line is slow to notice
                if (m.peer && this.role === 'phone') { this.offer(); }
                this.check();
            } else if (m.rtc) {
                this.queue = this.queue.then(() => this.negotiate(m.rtc)).catch(() => this.drop());
            } else {
                this.on.message(m);
            }
        };
        ws.onclose = e => {
            if (ws !== this.ws) { return; }
            this.ws = null;
            this.relayed = false;
            const final = [TOO_MUCH, REPLACED, BUSY].includes(e.code);
            if (final) { this.drop(); }
            this.check();
            // over the quota for the whole relay it does not even answer
            this.on.closed(e.code === 1006 && !ready && this.tries > 1 ? FULL : e.code, final);
            if (!final && !this.ended) { this.timer = setTimeout(() => this.connect(), Math.min(1000 * 2 ** this.tries++, { [NO_HOST]: 60e3, [FULL]: 300e3 }[e.code] || 15e3)); }
        };
    }

    // the relay answers without waking up; no answer since the last time means a dead line
    ping() {
        if (!this.ws || this.ws.readyState !== 1) { return; }
        if (this.waiting) {
            this.renew();
            return;
        }
        this.waiting = true;
        this.ws.send('ping');
    }

    renew() {
        const old = this.ws;
        this.relayed = false;
        this.connect();
        if (old) { old.close(); }
        this.check();
    }

    check() {
        const there = this.direct || this.relayed;
        if (there !== this.there) {
            this.there = there;
            this.on.peer(there);
        }
    }

    send(m) {
        const via = this.direct ? this.channel : this.ws && this.ws.readyState === 1 && this.relayed ? this.ws : null;
        if (via) { via.send(JSON.stringify(m)); }
    }

    close() {
        this.ended = true;
        clearTimeout(this.timer);
        clearInterval(this.pulse);
        const ws = this.ws;
        this.ws = null;
        this.drop();
        if (ws) { ws.close(1000); }
    }

    // --- direct connection
    signal(m) {
        if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify({ rtc: { ...m, call: this.call } })); }
    }

    open(call) {
        this.drop();
        this.call = call;
        const pc = this.pc = new RTCPeerConnection(ICE);
        pc.onicecandidate = e => { if (e.candidate && pc === this.pc) { this.signal({ candidate: e.candidate }); } };
        pc.ondatachannel = e => this.use(e.channel);
        pc.onconnectionstatechange = () => {
            if (pc === this.pc && ['failed', 'disconnected', 'closed'].includes(pc.connectionState)) { this.drop(); }
        };
        return pc;
    }

    use(channel) {
        this.channel = channel;
        channel.onopen = () => {
            this.attempts = 0;
            this.check();
        };
        channel.onclose = () => { if (channel === this.channel) { this.drop(); } };
        channel.onmessage = e => { if (channel === this.channel) { this.on.message(JSON.parse(e.data)); } };
    }

    async offer() {
        if (!window.RTCPeerConnection) { return; }
        try {
            const pc = this.open(secret());
            this.use(pc.createDataChannel('sim'));
            await pc.setLocalDescription();
            this.signal({ description: pc.localDescription });
        } catch { this.drop(); }
    }

    async negotiate({ call, description, candidate }) {
        if (!window.RTCPeerConnection) { return; }
        if (description && description.type === 'offer') {
            const pc = this.open(call);
            await pc.setRemoteDescription(description);
            await pc.setLocalDescription();
            this.signal({ description: pc.localDescription });
        } else if (this.pc && call === this.call) {
            await (description ? this.pc.setRemoteDescription(description) : this.pc.addIceCandidate(candidate));
        }
    }

    // back to the relay, with a few more attempts at a direct line
    drop() {
        const { pc, channel } = this;
        this.pc = this.channel = null;
        if (channel) { channel.close(); }
        if (pc) { pc.close(); }
        this.check();
        if (pc && this.role === 'phone' && !this.ended && this.attempts++ < 3) {
            clearTimeout(this.again);
            this.again = setTimeout(() => { if (this.relayed && !this.pc && !this.ended) { this.offer(); } }, 4000);
        }
    }
}
