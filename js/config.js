// Data menu, event acak, dan konstanta game. Ubah angka di sini untuk menyetel keseimbangan.

export const MENU = [
  { id: 'nasi',   nama: 'Nasi Putih',   emoji: '🍚', harga: 4000,  hpp: 2000, stok: 15, kenyang: 30, lauk: false },
  { id: 'orek',   nama: 'Orek Tempe',   emoji: '🥜', harga: 3000,  hpp: 1500, stok: 10, kenyang: 15, lauk: true },
  { id: 'telur',  nama: 'Telur Dadar',  emoji: '🍳', harga: 5000,  hpp: 2500, stok: 8,  kenyang: 25, lauk: true },
  { id: 'ayam',   nama: 'Ayam Goreng',  emoji: '🍗', harga: 9000,  hpp: 5500, stok: 6,  kenyang: 40, lauk: true },
  { id: 'rendang',nama: 'Rendang',      emoji: '🥩', harga: 12000, hpp: 7500, stok: 4,  kenyang: 45, lauk: true },
  { id: 'sop',    nama: 'Sayur Sop',    emoji: '🍲', harga: 4000,  hpp: 2000, stok: 8,  kenyang: 20, lauk: true },
  { id: 'kerupuk',nama: 'Kerupuk',      emoji: '🍘', harga: 2000,  hpp: 500,  stok: 12, kenyang: 5,  lauk: false },
  { id: 'esteh',  nama: 'Es Teh Manis', emoji: '🧋', harga: 4000,  hpp: 1000, stok: 15, kenyang: 10, lauk: false },
];

export const MENU_BY_ID = Object.fromEntries(MENU.map((m) => [m.id, m]));

// uang: rentang uang saku per pembeli.
// targetProfit: profit yang harus dikumpulkan Penjual per pembeli di ronde itu.
export const EVENTS = [
  {
    id: 'tua', nama: 'Tanggal Tua', emoji: '🪙',
    desc: 'Dompet tipis: uang saku cuma Rp8.000 - Rp15.000.',
    uang: [8000, 15000], targetProfit: 3000, bonusKenyang: {},
  },
  {
    id: 'hujan', nama: 'Hujan Deras', emoji: '🌧️',
    desc: 'Sayur Sop & Es Teh Manis +15% kenyang.',
    uang: [10000, 25000], targetProfit: 5000, bonusKenyang: { sop: 0.15, esteh: 0.15 },
  },
  {
    id: 'gajian', nama: 'Gajian', emoji: '💸',
    desc: 'Uang melimpah Rp18.000 - Rp30.000, target profit Penjual naik.',
    uang: [18000, 30000], targetProfit: 9000, bonusKenyang: {},
  },
];

export const CONFIG = {
  totalRonde: 3,
  durasi: { prep: 10000, trade: 45000, recap: 5000 },
  hargaStep: 1000,
  hargaMin: 1000,
  hargaMax: 25000,
  maxPembeli: 5,
  targetKenyang: [50, 70],          // rentang target kenyang (%), dibatasi oleh kemampuan dompet
  flashSale: { diskon: 2000, jumlahMenu: 2, durasi: 10000 },
  kuahHabis: { pengurangan: 0.3, durasi: 10000 },
  skor: { kenyang: 100, uangPas: 150, hemat: 50, batasHemat: 2000 },
};

export const PEER_PREFIX = 'warteg-tongkrongan-v1-';
export const KODE_PANJANG = 4;

export const rupiah = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
