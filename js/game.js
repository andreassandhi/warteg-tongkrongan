// State machine & aturan game. Murni logika (tanpa DOM / PeerJS) supaya bisa diuji di Node.
import { MENU, MENU_BY_ID, EVENTS, CONFIG, rupiah } from './config.js';

export const FASE = { LOBBY: 'lobby', PREP: 'prep', TRADE: 'trade', RECAP: 'recap', END: 'end' };

/** Nilai kenyang satu porsi, sudah termasuk bonus event dan efek Kuah Habis. */
export function kenyangItem(id, eventId, kuahHabis) {
  const m = MENU_BY_ID[id];
  const ev = EVENTS.find((e) => e.id === eventId);
  let k = m.kenyang * (1 + (ev?.bonusKenyang[id] ?? 0));
  if (kuahHabis && m.lauk) k *= 1 - CONFIG.kuahHabis.pengurangan;
  return Math.round(k);
}

/** Kenyang tertinggi yang bisa dicapai dengan uang segini (knapsack kecil). */
export function kenyangMaksimal(uang, harga, stok, eventId) {
  const slot = Math.floor(uang / 1000);
  const best = new Array(slot + 1).fill(0);
  for (const m of MENU) {
    const biaya = harga[m.id] / 1000;
    for (let n = 0; n < stok[m.id]; n++) {
      for (let s = slot; s >= biaya; s--) {
        best[s] = Math.max(best[s], best[s - biaya] + kenyangItem(m.id, eventId, false));
      }
    }
  }
  return best[slot];
}

export function hitungSkor(kenyang, target, sisa) {
  if (kenyang < target) return { poin: 0, label: 'Laper Lagi' };
  const s = CONFIG.skor;
  if (sisa === 0) return { poin: s.kenyang + s.uangPas, label: 'Anak Kos Legend!' };
  if (sisa <= s.batasHemat) return { poin: s.kenyang + s.hemat, label: 'Hemat Pol!' };
  return { poin: s.kenyang, label: 'Kenyang' };
}

export function nilaiPenjual(profit, target) {
  const r = target > 0 ? profit / target : 0;
  if (r >= 1.3) return { grade: 'S', menang: true, teks: 'Juragan Warteg! Siap buka cabang.' };
  if (r >= 1) return { grade: 'A', menang: true, teks: 'Target tembus. Dapur ngebul!' };
  if (r >= 0.6) return { grade: 'B', menang: false, teks: 'Lumayan, tapi belum nutup setoran.' };
  return { grade: 'C', menang: false, teks: 'Sepi... etalasenya cuma dilihatin.' };
}

export class WartegGame {
  constructor({ rng = Math.random, now = () => Date.now() } = {}) {
    this.rng = rng;
    this.now = now;
    this.players = new Map(); // id -> pemain
    this.events = [];         // notifikasi yang menunggu dikirim
    this.reset();
  }

  /** Kembali ke lobby; pemain yang tersambung tetap ada. */
  reset() {
    this.fase = FASE.LOBBY;
    this.ronde = 0;
    this.eventId = null;
    this.deadline = 0;
    this.total = { omzet: 0, modal: 0 };
    this.targetProfit = 0;
    this.#resetDapur();
    for (const [id, p] of this.players) {
      if (!p.connected) this.players.delete(id);
      else Object.assign(p, { skor: 0, uang: 0, target: 0, bayar: null, hasil: null, txId: null, ronde: 0 });
    }
  }

  #resetDapur() {
    this.harga = Object.fromEntries(MENU.map((m) => [m.id, m.harga]));
    this.stok = Object.fromEntries(MENU.map((m) => [m.id, m.stok]));
    this.flash = null;   // { ids, sampai }
    this.kuah = 0;       // timestamp berakhirnya Kuah Habis
    this.skillDipakai = false;
  }

  #notif(teks, extra = {}) { this.events.push({ teks, ...extra }); }
  ambilNotif() { return this.events.splice(0); }

  hargaEfektif(id) {
    const diskon = this.flash?.ids.includes(id) ? CONFIG.flashSale.diskon : 0;
    return Math.max(CONFIG.hargaMin, this.harga[id] - diskon);
  }

  kuahAktif() { return this.kuah > this.now(); }

  pembeliAktif() { return [...this.players.values()].filter((p) => p.connected); }

  addPlayer(id, nama) {
    const bersih = String(nama ?? '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Anonim';
    const lama = this.players.get(id);
    if (lama) {
      lama.connected = true;
      // Balik di ronde yang beda: bagikan uang & target baru, struk lama dibuang.
      if ((this.fase === FASE.PREP || this.fase === FASE.TRADE) && lama.ronde !== this.ronde) this.#bagiUang(lama);
      this.#notif(`${lama.nama} balik lagi ke warteg.`);
      return { ok: true, player: lama };
    }
    if (this.pembeliAktif().length >= CONFIG.maxPembeli) {
      return { ok: false, reason: `Warteg penuh (maksimal ${CONFIG.maxPembeli} pembeli).` };
    }
    // Buang kursi pemain yang sudah pergi kalau butuh tempat.
    if (this.players.size >= CONFIG.maxPembeli) {
      for (const [pid, p] of this.players) if (!p.connected) { this.players.delete(pid); break; }
    }
    const dipakai = new Set([...this.players.values()].map((p) => p.nama.toLowerCase()));
    let unik = bersih;
    for (let i = 2; dipakai.has(unik.toLowerCase()); i++) unik = `${bersih} ${i}`;
    const player = { id, nama: unik, connected: true, skor: 0, uang: 0, target: 0, bayar: null, hasil: null, txId: null };
    this.players.set(id, player);
    if (this.fase === FASE.PREP || this.fase === FASE.TRADE) this.#bagiUang(player);
    this.#notif(`${unik} ikut nongkrong!`);
    return { ok: true, player };
  }

  disconnect(id) {
    const p = this.players.get(id);
    if (!p || !p.connected) return;
    p.connected = false;
    this.#notif(`${p.nama} cabut dari warteg.`);
    if (this.fase === FASE.LOBBY) this.players.delete(id);
  }

  mulai() {
    if (this.fase !== FASE.LOBBY || this.pembeliAktif().length < 1) return false;
    this.#mulaiRonde(1);
    return true;
  }

  #acak(min, max) { return min + Math.floor(this.rng() * (max - min + 1)); }

  #bagiUang(p) {
    const ev = EVENTS.find((e) => e.id === this.eventId);
    p.uang = this.#acak(ev.uang[0] / 1000, ev.uang[1] / 1000) * 1000;
    const [lo, hi] = CONFIG.targetKenyang;
    const ingin = this.#acak(lo / 5, hi / 5) * 5;
    const bisa = kenyangMaksimal(p.uang, this.harga, this.stok, this.eventId);
    p.target = Math.min(ingin, Math.floor((bisa * 0.9) / 5) * 5);
    p.bayar = null;
    p.hasil = null;
    p.txId = null;
    p.ronde = this.ronde;
    this.targetProfit += ev.targetProfit;
  }

  #mulaiRonde(ronde) {
    this.ronde = ronde;
    this.fase = FASE.PREP;
    this.#resetDapur();
    this.eventId = EVENTS[Math.floor(this.rng() * EVENTS.length)].id;
    this.deadline = this.now() + CONFIG.durasi.prep;
    for (const p of this.players.values()) {
      if (p.connected) this.#bagiUang(p);
      else Object.assign(p, { uang: 0, target: 0, bayar: null, hasil: null, txId: null });
    }
    const ev = EVENTS.find((e) => e.id === this.eventId);
    this.#notif(`Ronde ${ronde}: ${ev.emoji} ${ev.nama}!`, { key: 'event' });
  }

  /** Dipanggil berkala oleh host. Mengembalikan true jika state berubah. */
  tick() {
    const now = this.now();
    let berubah = false;
    if (this.flash && now >= this.flash.sampai) {
      this.flash = null;
      this.#notif('Flash Sale selesai.', { key: 'skill' });
      berubah = true;
    }
    if (this.kuah && now >= this.kuah) {
      this.kuah = 0;
      this.#notif('Kuah sudah dimasak lagi.', { key: 'skill' });
      berubah = true;
    }
    if (this.fase === FASE.LOBBY || this.fase === FASE.END || now < this.deadline) return berubah;

    if (this.fase === FASE.PREP) {
      this.fase = FASE.TRADE;
      this.deadline = now + CONFIG.durasi.trade;
    } else if (this.fase === FASE.TRADE) {
      this.fase = FASE.RECAP;
      this.deadline = now + CONFIG.durasi.recap;
      this.flash = null;
      this.kuah = 0;
      for (const p of this.players.values()) {
        if (!p.hasil && p.uang) p.hasil = { poin: 0, label: 'Laper Lagi', kenyang: 0, sisa: p.uang };
      }
    } else if (this.ronde < CONFIG.totalRonde) {
      this.#mulaiRonde(this.ronde + 1);
    } else {
      this.fase = FASE.END;
      this.deadline = 0;
    }
    return true;
  }

  ubahHarga(id, arah) {
    if (!MENU_BY_ID[id] || (this.fase !== FASE.PREP && this.fase !== FASE.TRADE)) return false;
    const baru = Math.min(CONFIG.hargaMax, Math.max(CONFIG.hargaMin, this.harga[id] + Math.sign(arah) * CONFIG.hargaStep));
    if (baru === this.harga[id]) return false;
    this.harga[id] = baru;
    const kata = arah > 0 ? 'naik' : 'turun';
    this.#notif(`${MENU_BY_ID[id].nama} ${kata} jadi ${rupiah(this.hargaEfektif(id))}!`, { key: 'harga-' + id });
    return true;
  }

  pakaiSkill(skill) {
    if (this.fase !== FASE.TRADE || this.skillDipakai) return false;
    if (skill === 'flash') {
      const ids = MENU.filter((m) => this.stok[m.id] > 0)
        .sort((a, b) => this.harga[b.id] - this.harga[a.id])
        .slice(0, CONFIG.flashSale.jumlahMenu)
        .map((m) => m.id);
      if (!ids.length) return false;
      this.flash = { ids, sampai: this.now() + CONFIG.flashSale.durasi };
      this.#notif(`⚡ Flash Sale! ${ids.map((i) => MENU_BY_ID[i].nama).join(' & ')} diskon ${rupiah(CONFIG.flashSale.diskon)}!`, { key: 'skill' });
    } else if (skill === 'kuah') {
      this.kuah = this.now() + CONFIG.kuahHabis.durasi;
      this.#notif('🥣 Kuah habis! Kenyang semua lauk berkurang sebentar.', { key: 'skill' });
    } else return false;
    this.skillDipakai = true;
    return true;
  }

  /**
   * Validasi & proses pembayaran. Semua lolos atau tidak sama sekali.
   * req: { txId, ronde, kuah, items: [{ id, qty, harga }] }
   */
  bayar(playerId, req) {
    const p = this.players.get(playerId);
    const tolak = (reason) => ({ ok: false, txId: req?.txId, reason });
    if (!p) return tolak('Kamu belum terdaftar di warteg ini.');
    if (req?.txId && p.txId === req.txId) return { ok: true, txId: req.txId, struk: p.bayar, ulang: true };
    if (this.fase !== FASE.TRADE || this.now() >= this.deadline) return tolak('Bukan waktunya transaksi.');
    if (req.ronde !== this.ronde) return tolak('Ronde sudah ganti.');
    if (p.bayar) return tolak('Kamu sudah bayar ronde ini.');
    if (!Array.isArray(req.items) || !req.items.length) return tolak('Piring masih kosong.');
    if (Boolean(req.kuah) !== this.kuahAktif()) return tolak('Nilai kenyang baru saja berubah, cek piring lagi.');

    let total = 0, modal = 0, kenyang = 0;
    const dilihat = new Set();
    for (const it of req.items) {
      const m = MENU_BY_ID[it?.id];
      if (!m || !Object.hasOwn(this.stok, it.id) || dilihat.has(it.id) || !Number.isInteger(it.qty) || it.qty < 1) {
        return tolak('Pesanan tidak valid.');
      }
      dilihat.add(it.id);
      if (it.qty > this.stok[it.id]) return tolak(`${m.nama} tinggal ${this.stok[it.id]}!`);
      const harga = this.hargaEfektif(it.id);
      if (it.harga !== harga) return tolak(`Harga ${m.nama} berubah jadi ${rupiah(harga)}. Cek lagi!`);
      total += harga * it.qty;
      modal += m.hpp * it.qty;
      kenyang += kenyangItem(it.id, this.eventId, this.kuahAktif()) * it.qty;
    }
    if (total > p.uang) return tolak('Uangmu kurang!');

    for (const it of req.items) {
      this.stok[it.id] -= it.qty;
      if (it.qty >= 2 || this.stok[it.id] === 0) {
        this.#notif(`${p.nama} baru saja memborong ${MENU_BY_ID[it.id].nama}!`);
      }
    }
    this.total.omzet += total;
    this.total.modal += modal;
    const sisa = p.uang - total;
    const skor = hitungSkor(kenyang, p.target, sisa);
    p.skor += skor.poin;
    p.txId = req.txId;
    p.bayar = { total, sisa, kenyang, items: req.items.map(({ id, qty }) => ({ id, qty })) };
    p.hasil = { ...skor, kenyang, sisa };
    this.#notif(`${p.nama} sudah bayar ${rupiah(total)}.`, { key: 'bayar-' + p.id, suara: 'koin' });
    return { ok: true, txId: req.txId, struk: p.bayar };
  }

  /** Foto state untuk dikirim ke semua layar. Waktu dikirim sebagai sisa ms agar beda jam HP tidak masalah. */
  snapshot() {
    const now = this.now();
    return {
      fase: this.fase,
      ronde: this.ronde,
      eventId: this.eventId,
      sisaMs: this.deadline ? Math.max(0, this.deadline - now) : 0,
      harga: Object.fromEntries(MENU.map((m) => [m.id, this.hargaEfektif(m.id)])),
      stok: { ...this.stok },
      flash: this.flash ? { ids: this.flash.ids, sisaMs: Math.max(0, this.flash.sampai - now) } : null,
      kuahMs: Math.max(0, this.kuah - now),
      skillDipakai: this.skillDipakai,
      omzet: this.total.omzet,
      modal: this.total.modal,
      targetProfit: this.targetProfit,
      players: [...this.players.values()].map(({ txId, ...p }) => p),
    };
  }
}
