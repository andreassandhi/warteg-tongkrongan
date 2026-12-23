// Pembungkus PeerJS. Host adalah sumber kebenaran; Client hanya mengirim permintaan.
import { PEER_PREFIX, KODE_PANJANG } from './config.js';

const HURUF = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // tanpa 0/O/1/I biar gak salah ketik
const PING_MS = 3000;
const TIMEOUT_MS = 15000;

export function buatKode() {
  let kode = '';
  for (let i = 0; i < KODE_PANJANG; i++) kode += HURUF[Math.floor(Math.random() * HURUF.length)];
  return kode;
}

function pastikanPeer() {
  if (typeof window.Peer !== 'function') {
    throw new Error('Library PeerJS gagal dimuat. Cek koneksi internet lalu muat ulang.');
  }
}

/**
 * Buka room. Mengembalikan Promise berisi { kode, send, broadcast, kick, close }.
 * handlers: onMessage(peerId, msg), onLeave(peerId), onStatus(teks)
 */
export function bukaRoom(handlers, percobaan = 0) {
  return new Promise((resolve, reject) => {
    pastikanPeer();
    const kode = buatKode();
    const peer = new window.Peer(PEER_PREFIX + kode, { debug: 1 });
    const conns = new Map(); // peerId -> { conn, terakhir }
    let terbuka = false;
    let watchdog = null;

    const lepas = (peerId) => {
      const c = conns.get(peerId);
      if (!c) return;
      conns.delete(peerId);
      try { c.conn.close(); } catch { /* sudah tertutup */ }
      handlers.onLeave(peerId);
    };

    const api = {
      kode,
      send(peerId, msg) {
        const c = conns.get(peerId);
        if (c && c.conn.open) c.conn.send(msg);
      },
      broadcast(msg) {
        for (const { conn } of conns.values()) if (conn.open) conn.send(msg);
      },
      kick: lepas,
      close() {
        clearInterval(watchdog);
        api.broadcast({ t: 'bye' });
        peer.destroy();
      },
    };

    const timeout = setTimeout(() => {
      if (!terbuka) { peer.destroy(); reject(new Error('Server PeerJS tidak merespons. Coba lagi.')); }
    }, 12000);

    peer.on('open', () => {
      if (terbuka) return; // reconnect ke broker memicu 'open' lagi
      terbuka = true;
      clearTimeout(timeout);
      watchdog = setInterval(() => {
        const now = Date.now();
        for (const [id, c] of conns) if (now - c.terakhir > TIMEOUT_MS) lepas(id);
      }, PING_MS);
      resolve(api);
    });

    peer.on('connection', (conn) => {
      conn.on('open', () => conns.set(conn.peer, { conn, terakhir: Date.now() }));
      conn.on('data', (msg) => {
        const c = conns.get(conn.peer);
        if (!c || !msg || typeof msg !== 'object') return;
        c.terakhir = Date.now();
        if (msg.t === 'ping') return;
        handlers.onMessage(conn.peer, msg);
      });
      conn.on('close', () => lepas(conn.peer));
      conn.on('error', () => lepas(conn.peer));
    });

    // Putus dari server sinyal tidak memutus P2P, tapi pemain baru butuh server itu.
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => !peer.destroyed && peer.reconnect(), 1500); });

    peer.on('error', (err) => {
      if (!terbuka) {
        clearTimeout(timeout);
        peer.destroy();
        if (err.type === 'unavailable-id' && percobaan < 4) {
          bukaRoom(handlers, percobaan + 1).then(resolve, reject);
        } else {
          reject(new Error('Gagal buka room: ' + err.type));
        }
      } else {
        handlers.onStatus?.('Jaringan: ' + err.type);
      }
    });
  });
}

/**
 * Gabung ke room. Mengembalikan Promise berisi { send, close }.
 * handlers: onMessage(msg), onClose()
 */
export function gabungRoom(kode, handlers) {
  return new Promise((resolve, reject) => {
    pastikanPeer();
    const peer = new window.Peer({ debug: 1 });
    let ping = null;
    let tersambung = false;
    let selesai = false;

    const gagal = (pesan) => {
      if (tersambung) return;
      clearTimeout(timeout);
      peer.destroy();
      reject(new Error(pesan));
    };
    const putus = () => {
      if (selesai || !tersambung) return;
      selesai = true;
      clearInterval(ping);
      peer.destroy();
      handlers.onClose();
    };
    const timeout = setTimeout(() => gagal('Waktu habis. Cek kode room atau jaringan (coba satu WiFi).'), 15000);

    peer.on('open', () => {
      if (tersambung) return;
      const conn = peer.connect(PEER_PREFIX + kode, { reliable: true, serialization: 'json' });
      conn.on('open', () => {
        tersambung = true;
        clearTimeout(timeout);
        ping = setInterval(() => conn.open && conn.send({ t: 'ping' }), PING_MS);
        resolve({
          send: (msg) => { if (conn.open) conn.send(msg); },
          close: () => { selesai = true; clearInterval(ping); peer.destroy(); },
        });
      });
      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'bye') { putus(); return; }
        handlers.onMessage(msg);
      });
      conn.on('close', putus);
      conn.on('error', putus);
    });

    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') gagal(`Warteg dengan kode ${kode} tidak ditemukan.`);
      else gagal('Gagal terhubung: ' + err.type);
    });
  });
}
