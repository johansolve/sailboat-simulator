// Introduces a simulator to one phone and passes messages between them until they have a direct line
import { DurableObject } from 'cloudflare:workers';

const TOO_MUCH = 4001, NO_HOST = 4004, REPLACED = 4008, BUSY = 4009, FULL = 4029;
const TOKEN = /^[\w-]{22}$/, MAX_SIZE = 8192, MAX_RATE = 80, KEEP = 12 * 3600e3;

const roomOf = async key => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))).slice(0, 16)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const refuse = code => {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    server.close(code);
    return new Response(null, { status: 101, webSocket: client });
};

export class Room extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.rate = new Map();
        ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }

    live(role) { return this.ctx.getWebSockets(role).filter(ws => ws.readyState === 1); }

    async fetch(request) {
        const query = new URL(request.url).searchParams, role = query.has('host') ? 'host' : 'phone', id = query.get(role);
        const [client, server] = Object.values(new WebSocketPair());
        if (role === 'phone') {
            if (!this.live('host').length) { return refuse(NO_HOST); }
            // the first phone keeps the room, also while it is away
            const owner = await this.ctx.storage.get('phone');
            if (owner && owner !== id) { return refuse(BUSY); }
            if (!owner) {
                await this.ctx.storage.put('phone', id);
                await this.ctx.storage.setAlarm(Date.now() + KEEP);
            }
        }
        for (const old of this.live(role)) { old.close(REPLACED); }
        this.ctx.acceptWebSocket(server, [role]);
        const others = this.live(role === 'host' ? 'phone' : 'host');
        for (const ws of others) { ws.send('{"peer":true}'); }
        server.send(JSON.stringify({ peer: others.length > 0 }));
        return new Response(null, { status: 101, webSocket: client });
    }

    webSocketMessage(ws, message) {
        const second = Math.floor(Date.now() / 1000), seen = this.rate.get(ws), n = seen && seen[0] === second ? seen[1] + 1 : 1;
        this.rate.set(ws, [second, n]);
        if (typeof message !== 'string' || message.length > MAX_SIZE || n > MAX_RATE) {
            ws.close(TOO_MUCH);
            return;
        }
        const [role] = this.ctx.getTags(ws);
        for (const other of this.live(role === 'host' ? 'phone' : 'host')) { other.send(message); }
    }

    webSocketClose(ws) {
        this.rate.delete(ws);
        const [role] = this.ctx.getTags(ws);
        // not when the same side has come back on a new socket
        if (this.live(role).some(other => other !== ws)) { return; }
        for (const other of this.live(role === 'host' ? 'phone' : 'host')) { other.send('{"peer":false}'); }
    }

    webSocketError(ws) { this.webSocketClose(ws); }

    async alarm() {
        if (this.ctx.getWebSockets().length) {
            await this.ctx.storage.setAlarm(Date.now() + KEEP);
        } else {
            await this.ctx.storage.deleteAll();
        }
    }
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url), origin = request.headers.get('Origin');
        if (!(env.ORIGINS || '').split(' ').includes(origin)) { return new Response(null, { status: 403 }); }
        if (url.pathname === '/up') {
            return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } });
        }
        const room = url.pathname.slice(3), host = url.searchParams.get('host'), id = host ?? url.searchParams.get('phone');
        if (!url.pathname.startsWith('/r/') || !TOKEN.test(room) || !TOKEN.test(id) || host !== null && await roomOf(host) !== room) { return new Response(null, { status: 404 }); }
        if (request.headers.get('Upgrade') !== 'websocket') { return new Response(null, { status: 426 }); }
        try {
            return await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
        } catch (e) {
            // rooms have a daily quota of their own, which runs out before the one for this function
            console.error(e);
            return refuse(FULL);
        }
    }
};
