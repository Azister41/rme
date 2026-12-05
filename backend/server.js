/**
 * RME Klinik CarePlus — backend (kerangka)
 * Lokasi di repo: backend/server.js
 *
 * Jalankan dari folder backend:
 *   npm install
 *   node server.js        (atau: npm start)
 *
 * Frontend (index.html) harus isi:
 *   var API = "http://localhost:3001";   // lokal
 *   var API = "https://alamat-backend-kamu.com"; // produksi (Render/Railway/VPS)
 *
 * Endpoint yang dipakai frontend (RME-Klinik-CarePlus.html):
 *   POST /login, GET /state, PUT /state,
 *   GET /users, POST /users,
 *   GET /master/poli | /master/dokter | /master/icd10?q= | /master/icd9?q=
 *   POST /master/:jenis  (body: { csv: "kode,nama\n..." })
 *   GET /rev/:n, POST /sep, GET /peserta/:no
 *
 * CATATAN PRODUKSI:
 * - Ini kerangka file JSON (data.json). Untuk pasien nyata ganti ke database
 *   (PostgreSQL/MySQL) + bcrypt + HTTPS + audit log beneran.
 * - /sep dan /peserta di bawah masih SIMULASI. Ganti dengan call ke
 *   BPJS VClaim / PCare (butuh cons_id, secret, user_key, dll).
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3001;
const DATA_FILE = path.join(__dirname, 'data.json');

// Izinkan frontend di GitHub Pages / localhost. Di produksi, isi FRONTEND_URL
// dengan domain frontend kamu, misal https://username.github.io
app.use(cors({
  origin: process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(',') : true,
  credentials: true
}));
app.use(express.json({ limit: '2mb' }));

// ---------- Penyimpanan (file JSON, untuk kerangka) ----------
function defaultData() {
  const hash = (p) => sha(p);
  return {
    state: { v: [], n: 0 }, // v = daftar kunjungan, n = counter nomor kunjungan
    rev: 0,                 // versi state, untuk deteksi konflik (optimistic locking)
    log: [],                // [{ t, u, a }]
    users: [
      { u: 'admin',  p: hash('admin123'),  r: 'admin' },
      { u: 'dokter', p: hash('dokter123'), r: 'dokter' },
      { u: 'kasir',  p: hash('kasir123'),  r: 'kasir' },
    ],
    master: {
      poli: [], dokter: [],
      icd10: [
        { kode: 'A09',    nama: 'Diare dan gastroenteritis' },
        { kode: 'J06.9',  nama: 'ISPA' },
        { kode: 'I10',    nama: 'Hipertensi esensial' },
        { kode: 'E11.9',  nama: 'Diabetes melitus tipe 2' },
        { kode: 'K29.7',  nama: 'Gastritis' },
      ],
      icd9: [
        { kode: '89.7',  nama: 'Pemeriksaan umum' },
        { kode: '86.59', nama: 'Penjahitan luka' },
      ],
    },
    revs: {}, // { "123": [{ at, by, med }] } — riwayat revisi per kunjungan (n)
  };
}

let DB = null;
function load() {
  try {
    if (fs.existsSync(DATA_FILE)) DB = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) { console.error('Gagal baca data.json, pakai data awal:', e.message); }
  if (!DB || !DB.state) DB = defaultData();
  if (!DB.master) DB.master = defaultData().master;
  if (!DB.revs) DB.revs = {};
  save();
}
function save() {
  fs.writeFileSync(DATA_FILE, JSON.stringify(DB, null, 2));
}
load();

// ---------- Helper ----------
function sha(p) {
  // Kerangka: SHA-256 + salt. Produksi: ganti ke bcrypt (npm i bcrypt).
  return crypto.createHash('sha256').update(String(p) + (process.env.PASSWORD_SALT || 'careplus-dev-salt')).digest('hex');
}
function nowWIB() {
  return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' }).slice(0, 16);
}
function pushLog(u, a) {
  DB.log.push({ t: nowWIB(), u: u || '-', a });
  if (DB.log.length > 200) DB.log.shift();
}

// Token login sederhana (in-memory). Restart server = semua token hangus.
// Produksi: pakai JWT + expiry + refresh token.
const tokens = new Map(); // token -> { u, r }
function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const user = tokens.get(token);
  if (!user) return res.status(401).json({ ok: false, msg: 'Sesi habis, masuk lagi.' });
  req.user = user;
  next();
}
function needAdmin(req, res, next) {
  if (req.user.r !== 'admin') return res.status(403).json({ ok: false, msg: 'Hanya admin.' });
  next();
}

// ---------- Health check ----------
app.get('/', (req, res) => res.json({ ok: true, service: 'rme-klinik-careplus-backend' }));

// ---------- Auth ----------
app.post('/login', (req, res) => {
  const { u, p } = req.body || {};
  const found = DB.users.find((x) => x.u === String(u || '').trim());
  if (!found || found.p !== sha(p || '')) {
    return res.json({ ok: false, msg: 'Kata sandi salah.' });
  }
  const token = crypto.randomBytes(32).toString('hex');
  tokens.set(token, { u: found.u, r: found.r });
  pushLog(found.u, 'Masuk'); save();
  res.json({ ok: true, token, u: found.u, r: found.r });
});

// ---------- State (data kunjungan utama) ----------
// Frontend: pull() -> GET /state, push() -> PUT /state
app.get('/state', auth, (req, res) => {
  res.json({ state: DB.state, rev: DB.rev, log: DB.log });
});

app.put('/state', auth, (req, res) => {
  const { state, rev, note } = req.body || {};
  // Optimistic locking: kalau rev tidak cocok, ada yang ubah duluan.
  if (rev !== undefined && rev !== DB.rev) {
    return res.json({ ok: false, msg: 'Data diubah pengguna lain. Memuat ulang.' });
  }
  if (!state || !Array.isArray(state.v)) {
    return res.json({ ok: false, msg: 'State tidak valid.' });
  }
  DB.state = { v: state.v, n: state.n || 0 };
  DB.rev += 1;
  if (note) pushLog(req.user.u, note);
  save();
  res.json({ ok: true, rev: DB.rev, log: DB.log });
});

// ---------- Users ----------
// Frontend: ulist() -> GET /users, uop() -> POST /users { op: add|pw|del }
app.get('/users', auth, (req, res) => {
  res.json({ users: DB.users.map((x) => ({ u: x.u, r: x.r })) });
});

app.post('/users', auth, needAdmin, (req, res) => {
  const { op, u, p, r } = req.body || {};
  const name = String(u || '').trim();
  const found = DB.users.find((x) => x.u === name);

  if (op === 'add') {
    if (!/^[a-z0-9_.]{3,20}$/.test(name)) return res.json({ ok: false, msg: 'Nama pengguna 3-20 karakter: huruf kecil, angka, titik, atau garis bawah.' });
    if (!p || p.length < 8) return res.json({ ok: false, msg: 'Kata sandi minimal 8 karakter.' });
    if (found) return res.json({ ok: false, msg: 'Nama pengguna sudah ada.' });
    if (!['admin', 'dokter', 'kasir'].includes(r)) return res.json({ ok: false, msg: 'Peran tidak valid.' });
    DB.users.push({ u: name, p: sha(p), r });
    pushLog(req.user.u, 'Tambah pengguna ' + name); save();
    return res.json({ ok: true });
  }
  if (op === 'pw') {
    if (!found) return res.json({ ok: false, msg: 'Pengguna tidak ditemukan.' });
    if (!p || p.length < 8) return res.json({ ok: false, msg: 'Kata sandi minimal 8 karakter.' });
    found.p = sha(p);
    pushLog(req.user.u, 'Ganti sandi ' + name); save();
    return res.json({ ok: true });
  }
  // op === 'del'
  if (!found) return res.json({ ok: false, msg: 'Pengguna tidak ditemukan.' });
  if (name === req.user.u) return res.json({ ok: false, msg: 'Akun ini tidak bisa dihapus.' });
  if (found.r === 'admin' && DB.users.filter((x) => x.r === 'admin').length < 2) {
    return res.json({ ok: false, msg: 'Akun ini tidak bisa dihapus.' });
  }
  DB.users = DB.users.filter((x) => x.u !== name);
  pushLog(req.user.u, 'Hapus pengguna ' + name); save();
  res.json({ ok: true });
});

// ---------- Master data ----------
// Frontend: loadMaster() -> GET /master/poli & /master/dokter
//            icdq()      -> GET /master/icd10?q= & /master/icd9?q=
//            doImport()  -> POST /master/:jenis { csv }
app.get('/master/:jenis', auth, (req, res) => {
  const jenis = req.params.jenis;
  if (!['poli', 'dokter', 'icd10', 'icd9'].includes(jenis)) {
    return res.json({ ok: false, msg: 'Jenis master tidak dikenal.' });
  }
  let items = DB.master[jenis] || [];
  const q = (req.query.q || '').toLowerCase();
  if (q) items = items.filter((x) => (x.kode + ' ' + x.nama).toLowerCase().includes(q));
  res.json({ items });
});

app.post('/master/:jenis', auth, needAdmin, (req, res) => {
  const jenis = req.params.jenis;
  if (!['poli', 'dokter', 'icd10', 'icd9'].includes(jenis)) {
    return res.json({ ok: false, msg: 'Jenis master tidak dikenal.' });
  }
  // Format CSV: satu baris per item, "kode,nama" — impor mengganti seluruh daftar jenis itu.
  const lines = String(req.body.csv || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items = [];
  for (const line of lines) {
    const [kode, ...rest] = line.split(',');
    if (kode && rest.join(',').trim()) items.push({ kode: kode.trim(), nama: rest.join(',').trim() });
  }
  if (!items.length) return res.json({ ok: false, msg: 'Tidak ada baris valid. Format: kode,nama' });
  DB.master[jenis] = items;
  pushLog(req.user.u, 'Impor master ' + jenis + ' (' + items.length + ' baris)'); save();
  res.json({ ok: true, n: items.length });
});

// ---------- Revisi pemeriksaan ----------
// Frontend: revs(n) -> GET /rev/:n  mengharap { items: [{ at, by, med }] }
// Kerangka ini belum menyimpan revisi otomatis — simpan dari PUT /state
// kalau kamu mau histori revisi penuh, tambahkan pencatatan di PUT /state.
app.get('/rev/:n', auth, (req, res) => {
  res.json({ items: DB.revs[String(req.params.n)] || [] });
});

// ---------- SEP (SIMULASI — ganti ke BPJS VClaim di produksi) ----------
// Frontend: step() -> POST /sep dengan body = objek kunjungan (v)
// Mengharap: { ok: true, sep: "0301R001..." } atau { ok: false, msg }
app.post('/sep', auth, (req, res) => {
  const v = req.body || {};
  // TODO PRODUKSI: di sini panggil BPJS VClaim /insert SEP dengan
  // cons_id, secret, user_key, tglSep, ppkPelayanan, jnsPelayanan, dll.
  // Kalau BPJS menolak, balas { ok: false, msg: "SEP ditolak BPJS: ..." }.
  const prefix = v.pen === 'tk' ? 'JKK' : '0301R001';
  const sep = prefix + new Date().toISOString().slice(2, 10).replace(/-/g, '') + 'V' + String(v.n || 0).padStart(6, '0');
  pushLog(req.user.u, 'SEP ' + (v.id || '')); save();
  res.json({ ok: true, sep });
});

// ---------- Cek peserta (SIMULASI — ganti ke BPJS di produksi) ----------
// Frontend: doCheck() -> GET /peserta/:no  (hanya untuk BPJS Kesehatan, 13 digit)
// Mengharap: { ok, msg }
app.get('/peserta/:no', auth, (req, res) => {
  const no = String(req.params.no || '');
  if (!/^\d{13}$/.test(no)) return res.json({ ok: false, msg: 'No. kartu JKN (13 digit) tidak valid.' });
  // TODO PRODUKSI: panggil BPJS endpoint peserta di sini.
  if (no.endsWith('0')) return res.json({ ok: false, msg: 'Kepesertaan tidak aktif. Minta pasien cek status ke BPJS.' });
  const kelas = (Number(no.slice(-1)) % 3) + 1;
  res.json({ ok: true, msg: 'Aktif, hak kelas ' + kelas + '.' });
});

app.listen(PORT, () => console.log('RME backend jalan di http://localhost:' + PORT));
