// Render layar & sambungan antara game (host), jaringan, dan suara.
import { MENU, MENU_BY_ID, EVENTS, CONFIG, rupiah } from './config.js';
import { WartegGame, FASE, kenyangItem, nilaiPenjual } from './game.js';
import { bukaRoom, gabungRoom } from './network.js';
import { suara, aktifkanSuara } from './audio.js';

const app = document.getElementById('app');
const toastBox = document.getElementById('toasts');
const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const set = (sel, teks) => { const el = $(sel); if (el && el.textContent !== String(teks)) el.textContent = teks; };

const S = {
  peran: null,       // 'host' | 'client'
  layar: '',
  net: null,
  snap: null,
  diterima: 0,       // kapan snapshot terakhir tiba (performance.now), acuan timer
  hidup: 0,          // acuan watchdog koneksi klien
  fase: null,
  ronde: 0,
  // host
  game: null,
  peers: new Map(),  // peerId -> idPemain
  token: new Map(),  // token rahasia klien -> idPemain
  nomor: 0,
  loop: null,
  kirimTerakhir: 0,
  // client
  kode: '',
  nama: '',
  id: null,
  piring: {},
  pending: null,     // { txId, sampai }
  txId: null,
  yakin: 0,
  pantau: null,
};

/* ---------- util ---------- */

function toast(teks, key) {
  if (key) toastBox.querySelector(`[data-key="${key}"]`)?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = teks;
  if (key) el.dataset.key = key;
  toastBox.append(el);
  while (toastBox.children.length > 1) toastBox.firstChild.remove();
  setTimeout(() => el.remove(), 2600);
}

let wakeLock = null;
async function jagaLayar() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* tidak didukung / ditolak */ }
}

async function salin(teks, pesan) {
  try { await navigator.clipboard.writeText(teks); toast(pesan); }
  catch { toast(teks); }
}

function tokenKlien() {
  let t = sessionStorage.getItem('warteg-token');
  if (!t) {
    t = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem('warteg-token', t);
  }
  return t;
}

/** Sisa milidetik dihitung lokal sejak snapshot diterima. */
const sisa = (ms) => Math.max(0, ms - (performance.now() - S.diterima));

/* ---------- layar awal ---------- */

function layarAwal(pesan = '') {
  S.layar = 'awal';
  const kodeUrl = (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4);
  app.innerHTML = `
    <section class="awal">
      <div class="plang">
        <span class="plang-emoji">🍛</span>
        <h1>Anak Tongkrongan<br>di Warteg</h1>
        <p>1 Penjual vs 5 Anak Kos</p>
      </div>
      <p class="galat" role="alert">${esc(pesan)}</p>
      <button class="btn besar hijau" id="jadiHost">🏪 Buka Warteg<small>Host / Penjual</small></button>
      <button class="btn besar kuning" id="jadiJoin">🧢 Jadi Anak Tongkrongan<small>Join / Pembeli</small></button>
      <form class="kartu form-join" id="formJoin" hidden>
        <label>Nama panggilan<input id="inNama" maxlength="14" autocomplete="off" required placeholder="Budi"></label>
        <label>Kode room<input id="inKode" maxlength="4" autocomplete="off" autocapitalize="characters" required placeholder="ABCD" class="in-kode"></label>
        <button class="btn hijau" type="submit">Masuk Warteg</button>
      </form>
    </section>`;
  const form = $('#formJoin');
  const bukaForm = () => { form.hidden = false; $('#inNama').focus(); };
  $('#jadiHost').onclick = mulaiHost;
  $('#jadiJoin').onclick = bukaForm;
  $('#inNama').value = S.nama;
  if (kodeUrl) { $('#inKode').value = kodeUrl; bukaForm(); }
  form.onsubmit = (e) => {
    e.preventDefault();
    const nama = $('#inNama').value.trim();
    const kode = $('#inKode').value.trim().toUpperCase();
    if (!nama || kode.length !== 4) return toast('Isi nama dan kode 4 karakter.');
    mulaiKlien(nama, kode, form.querySelector('button'));
  };
}

/* ---------- HOST ---------- */

async function mulaiHost() {
  const tombol = $('#jadiHost');
  tombol.disabled = true;
  set('.galat', 'Membuka warteg...');
  try {
    S.net = await bukaRoom({
      onMessage: pesanDariKlien,
      onLeave: (peerId) => {
        const id = S.peers.get(peerId);
        if (!id) return;
        S.peers.delete(peerId);
        S.game.disconnect(id);
        kirim();
      },
      onStatus: (t) => toast(t, 'jaringan'),
    });
  } catch (e) {
    return layarAwal(e.message);
  }
  S.peran = 'host';
  S.game = new WartegGame();
  S.loop = setInterval(() => {
    const berubah = S.game.tick();
    // Denyut tiap 2 detik supaya klien tahu host masih hidup & timer tetap sinkron.
    if (berubah || performance.now() - S.kirimTerakhir > 2000) kirim();
    else gambarTimer();
  }, 200);
  jagaLayar();
  kirim();
}

function pesanDariKlien(peerId, msg) {
  const g = S.game;
  if (msg.t === 'join') {
    const token = String(msg.token ?? '').slice(0, 64);
    if (!token || S.peers.has(peerId)) return;
    let id = S.token.get(token);
    // Sambungan lama dari HP yang sama (belum sempat timeout) diganti yang baru.
    for (const [lain, pid] of S.peers) if (pid === id) { S.peers.delete(lain); S.net.kick(lain); }
    id ??= 'p' + ++S.nomor;
    const hasil = g.addPlayer(id, msg.nama);
    if (!hasil.ok) return S.net.send(peerId, { t: 'ditolak', reason: hasil.reason });
    S.token.set(token, id);
    S.peers.set(peerId, id);
    S.net.send(peerId, { t: 'welcome', id });
    kirim();
  } else if (msg.t === 'bayar') {
    const id = S.peers.get(peerId);
    if (!id || !msg.req) return;
    const hasil = g.bayar(id, msg.req);
    S.net.send(peerId, { t: 'hasilBayar', ...hasil });
    kirim();
  }
}

/** Kirim notifikasi + state terbaru ke semua layar, lalu gambar ulang layar host. */
function kirim() {
  for (const n of S.game.ambilNotif()) {
    toast(n.teks, n.key);
    if (n.suara) suara[n.suara]();
    S.net.broadcast({ t: 'toast', teks: n.teks, key: n.key });
  }
  const state = S.game.snapshot();
  S.net.broadcast({ t: 'state', state });
  S.kirimTerakhir = performance.now();
  terimaState(state);
}

/* ---------- CLIENT ---------- */

async function mulaiKlien(nama, kode, tombol) {
  S.nama = nama;
  S.kode = kode;
  if (tombol) tombol.disabled = true;
  set('.galat', 'Menuju warteg...');
  try {
    S.net?.close();
    S.peran = 'client';
    S.net = await gabungRoom(kode, { onMessage: pesanDariHost, onClose: koneksiPutus });
  } catch (e) {
    S.peran = null;
    return layarAwal(e.message);
  }
  S.snap = null;
  S.diterima = S.hidup = performance.now();
  S.net.send({ t: 'join', token: tokenKlien(), nama });
  clearInterval(S.pantau);
  S.pantau = setInterval(() => {
    // Host kirim denyut tiap 2 detik; kalau lama sunyi berarti putus.
    if (document.visibilityState === 'visible' && performance.now() - S.hidup > 10000) {
      S.net.close();
      koneksiPutus();
    } else gambarTimer();
  }, 200);
  jagaLayar();
}

function pesanDariHost(msg) {
  if (msg.t === 'welcome') S.id = msg.id;
  else if (msg.t === 'ditolak') { keluar(msg.reason); }
  else if (msg.t === 'state') terimaState(msg.state);
  else if (msg.t === 'toast') toast(msg.teks, msg.key);
  else if (msg.t === 'hasilBayar') {
    S.pending = null;
    if (msg.ok) {
      suara.koin();
      S.piring = {};
      S.txId = null;
    } else {
      S.txId = null;
      toast('❌ ' + msg.reason, 'tolak');
    }
    gambar();
  }
}

function keluar(pesan) {
  clearInterval(S.pantau);
  S.net?.close();
  S.net = null;
  S.peran = null;
  S.snap = null;
  S.fase = null;
  S.piring = {};
  S.pending = null;
  layarAwal(pesan);
}

function koneksiPutus() {
  clearInterval(S.pantau);
  S.layar = 'putus';
  S.fase = null;
  app.innerHTML = `
    <section class="awal">
      <div class="kartu tengah">
        <h2>🔌 Koneksi terputus</h2>
        <p>Warteg <b>${esc(S.kode)}</b> tidak menjawab. Mungkin layar HP terkunci atau Penjual menutup halamannya.</p>
        <p class="galat"></p>
        <button class="btn hijau" id="sambung">Sambung lagi</button>
        <button class="btn" id="keluar">Ke menu awal</button>
      </div>
    </section>`;
  $('#sambung').onclick = () => mulaiKlien(S.nama, S.kode, $('#sambung'));
  $('#keluar').onclick = () => keluar('');
}

/* ---------- state -> layar ---------- */

function terimaState(state) {
  const lama = S.fase;
  S.snap = state;
  S.diterima = S.hidup = performance.now();

  if (state.ronde !== S.ronde || state.fase === FASE.LOBBY) {
    S.piring = {};
    S.pending = null;
    S.txId = null;
    S.ronde = state.ronde;
  }
  if (lama && lama !== state.fase) {
    if (state.fase === FASE.PREP || state.fase === FASE.TRADE) suara.bel();
    if (state.fase === FASE.RECAP) suara.buzzer();
  }
  S.fase = state.fase;
  gambar();
}

function gambar() {
  const s = S.snap;
  if (!s) return;
  const nama = s.fase === FASE.LOBBY ? 'lobby' : s.fase === FASE.END ? 'akhir' : S.peran === 'host' ? 'penjual' : 'pembeli';
  if (S.layar !== nama) {
    S.layar = nama;
    ({ lobby: bangunLobby, akhir: bangunAkhir, penjual: bangunPenjual, pembeli: bangunPembeli })[nama]();
    window.scrollTo(0, 0);
  }
  ({ lobby: isiLobby, akhir: isiAkhir, penjual: isiPenjual, pembeli: isiPembeli })[nama]();
  gambarTimer();
}

function gambarTimer() {
  const s = S.snap;
  if (!s) return;
  const el = $('#timer');
  if (el) {
    const detik = Math.ceil(sisa(s.sisaMs) / 1000);
    set('#timer', detik);
    el.classList.toggle('genting', s.fase === FASE.TRADE && detik <= 10);
  }
  if (s.flash) set('#infoSkill', `⚡ Flash Sale ${Math.ceil(sisa(s.flash.sisaMs) / 1000)}s`);
  else if (s.kuahMs) set('#infoSkill', `🥣 Kuah Habis ${Math.ceil(sisa(s.kuahMs) / 1000)}s`);
  else set('#infoSkill', '');
}

const eventKini = () => EVENTS.find((e) => e.id === S.snap.eventId);
const namaFase = { prep: 'Persiapan', trade: 'Transaksi', recap: 'Rekap' };

function barisEvent() {
  return `<div class="event"><b id="evNama"></b><span id="evDesc"></span><em id="infoSkill"></em></div>`;
}
function isiEvent() {
  const ev = eventKini();
  if (!ev) return;
  set('#evNama', `${ev.emoji} ${ev.nama}`);
  set('#evDesc', ev.desc);
}

function peringkat() {
  return [...S.snap.players].sort((a, b) => b.skor - a.skor);
}

/* ---------- lobby ---------- */

function bangunLobby() {
  const host = S.peran === 'host';
  app.innerHTML = `
    <section class="lobby">
      <div class="kartu tengah">
        <p>Kode Room</p>
        <div class="kode">${esc(host ? S.net.kode : S.kode)}</div>
        ${host ? `<div class="dua"><button class="btn" id="salinKode">📋 Salin kode</button><button class="btn" id="salinLink">🔗 Salin link</button></div>` : ''}
      </div>
      <div class="kartu">
        <h2>Anak Tongkrongan <span id="jumlah"></span></h2>
        <ul id="daftar" class="daftar"></ul>
      </div>
      ${host
        ? `<button class="btn besar hijau" id="mulai">▶ Mulai Main</button>`
        : `<p class="tunggu">Menunggu Penjual membuka warteg... ☕</p>`}
    </section>`;
  if (!host) return;
  $('#salinKode').onclick = () => salin(S.net.kode, 'Kode disalin!');
  $('#salinLink').onclick = () => salin(`${location.origin}${location.pathname}?room=${S.net.kode}`, 'Link disalin!');
  $('#mulai').onclick = () => { if (S.game.mulai()) kirim(); };
}

function isiLobby() {
  const ps = S.snap.players;
  set('#jumlah', `(${ps.length}/${CONFIG.maxPembeli})`);
  $('#daftar').innerHTML = ps.length
    ? ps.map((p) => `<li>🧢 ${esc(p.nama)}${p.id === S.id ? ' <small>(kamu)</small>' : ''}</li>`).join('')
    : '<li class="kosong">Belum ada yang datang...</li>';
  const mulai = $('#mulai');
  if (mulai) mulai.disabled = !ps.some((p) => p.connected);
}

/* ---------- layar penjual ---------- */

function bangunPenjual() {
  app.innerHTML = `
    <section class="penjual">
      <header class="bar">
        <div><small>Room</small><b>${esc(S.net.kode)}</b></div>
        <div><small id="ronde"></small><b id="fase"></b></div>
        <div class="jam"><b id="timer"></b></div>
      </header>
      ${barisEvent()}
      <div class="ringkas">
        <div><small>Omzet</small><b id="omzet"></b></div>
        <div><small>Modal</small><b id="modal"></b></div>
        <div><small id="labelTarget">Profit</small><b id="profit"></b></div>
        <div><small>Sudah bayar</small><b id="bayar"></b></div>
      </div>
      <div class="grid">
        ${MENU.map((m) => `
          <article class="menu etalase" data-id="${m.id}">
            <div class="judul"><span>${m.emoji}</span> ${m.nama}</div>
            <div class="info"><span class="stok"></span><span>HPP ${rupiah(m.hpp)}</span></div>
            <div class="atur">
              <button class="btn minus" data-arah="-1" aria-label="Turunkan harga ${m.nama}">−1000</button>
              <b class="harga"></b>
              <button class="btn plus" data-arah="1" aria-label="Naikkan harga ${m.nama}">+1000</button>
            </div>
          </article>`).join('')}
      </div>
      <div class="pelanggan" id="pelanggan"></div>
      <div class="dua skill">
        <button class="btn kuning" data-skill="flash">⚡ Flash Sale</button>
        <button class="btn merah" data-skill="kuah">🥣 Kuah Habis</button>
      </div>
      <div class="lapis" id="rekap" hidden></div>
    </section>`;
  $$('.atur button').forEach((b) => {
    b.onclick = () => {
      if (S.game.ubahHarga(b.closest('.menu').dataset.id, Number(b.dataset.arah))) { suara.piring(); kirim(); }
    };
  });
  $$('[data-skill]').forEach((b) => {
    b.onclick = () => { if (S.game.pakaiSkill(b.dataset.skill)) { suara.koin(); kirim(); } };
  });
}

function isiPenjual() {
  const s = S.snap;
  isiEvent();
  set('#ronde', `Ronde ${s.ronde}/${CONFIG.totalRonde}`);
  set('#fase', namaFase[s.fase]);
  set('#omzet', rupiah(s.omzet));
  set('#modal', rupiah(s.modal));
  set('#profit', rupiah(s.omzet - s.modal));
  set('#labelTarget', `Profit / ${rupiah(s.targetProfit)}`);
  const aktif = s.players.filter((p) => p.connected);
  set('#bayar', `${aktif.filter((p) => p.bayar).length}/${aktif.length}`);
  $$('.menu').forEach((el) => {
    const id = el.dataset.id;
    el.querySelector('.stok').textContent = `Stok ${s.stok[id]}`;
    el.querySelector('.harga').textContent = rupiah(s.harga[id]);
    el.classList.toggle('habis', s.stok[id] === 0);
    el.classList.toggle('diskon', !!s.flash?.ids.includes(id));
  });
  $$('.atur button').forEach((b) => { b.disabled = s.fase === FASE.RECAP; });
  $$('[data-skill]').forEach((b) => { b.disabled = s.fase !== FASE.TRADE || s.skillDipakai; });
  $('#pelanggan').innerHTML = s.players.map((p) =>
    `<span class="chip ${p.bayar ? 'lunas' : ''} ${p.connected ? '' : 'pergi'}">${p.bayar ? '✅' : '🧢'} ${esc(p.nama)}</span>`).join('');
  isiRekap();
}

/* ---------- layar pembeli ---------- */

const saya = () => S.snap.players.find((p) => p.id === S.id);

function hitungPiring() {
  const s = S.snap;
  let total = 0, kenyang = 0, porsi = 0;
  for (const [id, qty] of Object.entries(S.piring)) {
    total += s.harga[id] * qty;
    kenyang += kenyangItem(id, s.eventId, s.kuahMs > 0) * qty;
    porsi += qty;
  }
  return { total, kenyang, porsi };
}

function bangunPembeli() {
  app.innerHTML = `
    <section class="pembeli">
      <header class="bar">
        <div><small>Uang di saku</small><b id="uang"></b></div>
        <div><small>Target kenyang</small><b id="target"></b></div>
        <div class="jam"><small id="fase"></small><b id="timer"></b></div>
      </header>
      ${barisEvent()}
      <div class="grid">
        ${MENU.map((m) => `
          <button class="menu etalase pilih" data-id="${m.id}">
            <span class="badge" hidden></span>
            <span class="judul"><span>${m.emoji}</span> ${m.nama}</span>
            <span class="harga"></span>
            <span class="info"><span class="kny"></span><span class="stok"></span></span>
          </button>`).join('')}
      </div>
      <div class="piring">
        <div class="piring-judul"><b>🍽️ Piring Seng</b><span id="sisaUang"></span></div>
        <div class="meter"><i id="isiMeter"></i><u id="garisTarget"></u><span id="teksMeter"></span></div>
        <div class="isi" id="isiPiring"></div>
        <button class="btn besar hijau" id="bayar"></button>
      </div>
      <div class="lapis" id="rekap" hidden></div>
    </section>`;
  $$('.pilih').forEach((b) => { b.onclick = () => tambah(b.dataset.id); });
  $('#isiPiring').onclick = (e) => {
    const chip = e.target.closest('[data-hapus]');
    if (!chip || S.pending) return;
    const id = chip.dataset.hapus;
    if (--S.piring[id] <= 0) delete S.piring[id];
    S.yakin = 0;
    suara.piring();
    gambar();
  };
  $('#bayar').onclick = bayar;
}

function tambah(id) {
  const s = S.snap, me = saya();
  if (!me || me.bayar || S.pending || (s.fase !== FASE.PREP && s.fase !== FASE.TRADE)) return;
  const qty = S.piring[id] || 0;
  if (qty >= s.stok[id]) return toast(`${MENU_BY_ID[id].nama} habis!`, 'stok');
  if (hitungPiring().total + s.harga[id] > me.uang) return toast('Uangmu gak cukup, bos.', 'uang');
  S.piring[id] = qty + 1;
  S.yakin = 0;
  suara.piring();
  gambar();
}

function bayar() {
  const s = S.snap, me = saya();
  if (!me || S.pending) return;
  const { kenyang } = hitungPiring();
  // Belum kenyang? Minta ketuk dua kali.
  if (kenyang < me.target && performance.now() > S.yakin) {
    S.yakin = performance.now() + 3000;
    return gambar();
  }
  S.yakin = 0;
  S.txId ??= Math.random().toString(36).slice(2);
  const req = {
    txId: S.txId,
    ronde: s.ronde,
    kuah: s.kuahMs > 0,
    items: Object.entries(S.piring).map(([id, qty]) => ({ id, qty, harga: s.harga[id] })),
  };
  S.pending = { txId: S.txId };
  S.net.send({ t: 'bayar', req });
  setTimeout(() => {
    if (S.pending?.txId === req.txId) { S.pending = null; toast('Belum ada jawaban, coba bayar lagi.'); gambar(); }
  }, 5000);
  gambar();
}

function isiPembeli() {
  const s = S.snap, me = saya();
  if (!me) return;
  isiEvent();
  // Stok bisa berkurang diborong teman: pangkas isi piring.
  for (const [id, qty] of Object.entries(S.piring)) {
    if (qty > s.stok[id] && !S.pending) {
      if (s.stok[id]) S.piring[id] = s.stok[id];
      else delete S.piring[id];
      toast(`Keduluan! ${MENU_BY_ID[id].nama} di piringmu berkurang.`, 'keduluan');
    }
  }
  const { total, kenyang, porsi } = hitungPiring();
  const bayarnya = me.bayar;
  set('#uang', rupiah(bayarnya ? bayarnya.sisa : me.uang));
  set('#target', `${me.target}%`);
  set('#fase', namaFase[s.fase]);

  $$('.pilih').forEach((el) => {
    const id = el.dataset.id;
    const harga = s.harga[id];
    const dasar = MENU_BY_ID[id].harga;
    const elHarga = el.querySelector('.harga');
    const teks = rupiah(harga) + (harga > dasar ? ' ▲' : harga < dasar ? ' ▼' : '');
    if (elHarga.textContent && elHarga.textContent !== teks) {
      el.classList.remove('kedip');
      void el.offsetWidth; // ulang animasi
      el.classList.add('kedip');
    }
    elHarga.textContent = teks;
    elHarga.className = 'harga' + (harga > dasar ? ' naik' : harga < dasar ? ' turun' : '');
    el.querySelector('.kny').textContent = `💪 ${kenyangItem(id, s.eventId, s.kuahMs > 0)}%`;
    el.querySelector('.stok').textContent = s.stok[id] ? `Sisa ${s.stok[id]}` : 'HABIS';
    const badge = el.querySelector('.badge');
    badge.hidden = !S.piring[id];
    badge.textContent = `×${S.piring[id] || 0}`;
    el.classList.toggle('habis', s.stok[id] === 0);
    el.classList.toggle('diskon', !!s.flash?.ids.includes(id));
    el.disabled = !!bayarnya || s.stok[id] === 0 || s.fase === FASE.RECAP;
  });

  const kny = bayarnya ? bayarnya.kenyang : kenyang;
  $('#isiMeter').style.width = `${Math.min(100, kny)}%`;
  $('#garisTarget').style.left = `${Math.min(100, me.target)}%`;
  $('#isiMeter').classList.toggle('cukup', kny >= me.target);
  set('#teksMeter', `Kenyang ${kny}% / ${me.target}%`);
  set('#sisaUang', bayarnya ? `Total ${rupiah(bayarnya.total)}` : `Total ${rupiah(total)} · sisa ${rupiah(me.uang - total)}`);

  const daftar = bayarnya ? bayarnya.items.map((i) => [i.id, i.qty]) : Object.entries(S.piring);
  const isiHtml = daftar.length
    ? daftar.map(([id, qty]) =>
      `<button class="chip" ${bayarnya ? 'disabled' : `data-hapus="${id}"`}>${MENU_BY_ID[id].emoji} ×${qty}${bayarnya ? '' : ' ✕'}</button>`).join('')
    : '<span class="kosong">Tap menu buat ambil lauk</span>';
  // Hanya ganti kalau berubah, supaya ketukan ✕ tidak hilang saat ada update dari host.
  const elIsi = $('#isiPiring');
  if (elIsi.dataset.html !== isiHtml) { elIsi.innerHTML = isiHtml; elIsi.dataset.html = isiHtml; }

  const tombol = $('#bayar');
  const kurang = total > me.uang;
  let label = `💰 Bayar Sekarang (${rupiah(total)})`;
  if (bayarnya) label = '✅ Sudah bayar, tunggu rekap';
  else if (S.pending) label = 'Mengirim...';
  else if (s.fase === FASE.PREP) label = '⏳ Pilih dulu, kasir buka sebentar lagi';
  else if (kurang) label = 'Uang kurang! Kurangi lauk';
  else if (S.yakin > performance.now()) label = 'Belum kenyang! Tap lagi buat bayar';
  set('#bayar', label);
  tombol.disabled = !!bayarnya || !!S.pending || s.fase !== FASE.TRADE || porsi === 0 || kurang;
  isiRekap();
}

/* ---------- rekap & akhir ---------- */

function isiRekap() {
  const s = S.snap, el = $('#rekap');
  el.hidden = s.fase !== FASE.RECAP;
  if (el.hidden) return;
  const me = S.peran === 'client' ? saya() : null;
  el.innerHTML = `
    <div class="kartu tengah">
      <h2>Rekap Ronde ${s.ronde}</h2>
      ${me?.hasil ? `<p class="cap">${esc(me.hasil.label)}</p><p>+${me.hasil.poin} poin · kenyang ${me.hasil.kenyang}% · sisa ${rupiah(me.hasil.sisa)}</p>` : ''}
      ${S.peran === 'host' ? `<p class="cap">${rupiah(s.omzet - s.modal)}</p><p>Profit bersih sejauh ini (target ${rupiah(s.targetProfit)})</p>` : ''}
      <ol class="daftar">
        ${peringkat().map((p) => `<li><span>${esc(p.nama)} <small>${esc(p.hasil?.label ?? '-')}</small></span><b>${p.skor}</b></li>`).join('')}
      </ol>
    </div>`;
}

function bangunAkhir() {
  app.innerHTML = `
    <section class="lobby">
      <div class="kartu tengah" id="juara"></div>
      <div class="kartu"><h2>🏆 Papan Skor</h2><ol id="skor" class="daftar"></ol></div>
      <div class="kartu tengah" id="penjualNilai"></div>
      ${S.peran === 'host'
        ? `<button class="btn besar hijau" id="lagi">🔁 Main Lagi</button>`
        : `<p class="tunggu">Menunggu Penjual tekan "Main Lagi"... ☕</p>`}
    </section>`;
  const lagi = $('#lagi');
  if (lagi) lagi.onclick = () => { S.game.reset(); kirim(); };
}

function isiAkhir() {
  const s = S.snap;
  const urut = peringkat();
  const top = urut[0]?.skor ?? 0;
  const juara = top > 0 ? urut.filter((p) => p.skor === top) : [];
  $('#juara').innerHTML = juara.length
    ? `<p>Raja Tongkrongan</p><p class="cap">👑 ${juara.map((p) => esc(p.nama)).join(' & ')}</p><p>${top} poin</p>`
    : `<p class="cap">😵 Laper Semua</p><p>Gak ada yang kenyang kali ini.</p>`;
  $('#skor').innerHTML = urut.map((p, i) =>
    `<li><span>${i + 1}. ${esc(p.nama)}${p.id === S.id ? ' <small>(kamu)</small>' : ''}</span><b>${p.skor}</b></li>`).join('');
  const profit = s.omzet - s.modal;
  const n = nilaiPenjual(profit, s.targetProfit);
  $('#penjualNilai').innerHTML = `
    <h2>🏪 Rapor Penjual</h2>
    <p class="cap">Nilai ${n.grade} ${n.menang ? '· MENANG' : ''}</p>
    <p>Profit bersih <b>${rupiah(profit)}</b> dari target ${rupiah(s.targetProfit)}</p>
    <p><small>Omzet ${rupiah(s.omzet)} − modal ${rupiah(s.modal)}</small></p>
    <p>${n.teks}</p>`;
}

/* ---------- mulai ---------- */

document.addEventListener('pointerdown', aktifkanSuara);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !S.peran) return;
  jagaLayar();
  // Beri kesempatan host mengirim denyut sebelum dianggap putus.
  if (S.peran === 'client') S.hidup = Math.max(S.hidup, performance.now() - 6000);
});
window.addEventListener('beforeunload', (e) => {
  if (S.peran === 'host' && S.snap?.players.length) e.preventDefault();
});
window.addEventListener('pagehide', () => S.net?.close());

layarAwal();
