# Tradsfin — Product Requirements Document

*Versi 0.1 · 6 Desember 2026 · Track: Trading & Financial Markets with CoinGecko Data (Superteam Earn × CoinGecko API). Dokumen ini berbahasa Indonesia; UI, README, dan video demo berbahasa Inggris.*

## 1. Ringkasan

**Tradsfin** adalah alat valuasi portofolio Solana berbasis likuiditas. Tracker biasa menampilkan harga × jumlah, padahal harga itu tidak bisa didapat saat posisi besar dijual. Tradsfin menampilkan tiga angka untuk setiap posisi dan untuk seluruh portofolio:

- **Mark Value**: harga × jumlah.
- **Exit Value**: perkiraan hasil jika dijual sekarang setelah price impact dan fee, ditampilkan sebagai rentang.
- **Days to Exit**: hari yang dibutuhkan untuk menjual 90% nilai posisi pada tingkat partisipasi volume tertentu.

Pembeda utama: Tradsfin **mengaudit dirinya sendiri** lewat *Model Report Card* (estimasi impact dibandingkan dengan trade besar historis nyata), memberi *Confidence Grade* A–D, dan menolak menampilkan angka (**“Insufficient data”**) ketika data tidak layak dipercaya.

Tagline: *The price on screen isn’t the price you get.*

**Status verifikasi:** nama endpoint, field, dan batas plan CoinGecko di dokumen ini adalah kandidat. Semuanya wajib diverifikasi di dokumentasi resmi atau Docs MCP pada Hari 0 (lihat bagian 14).

## 2. Masalah dan peluang

- Nilai treasury sering dilaporkan memakai harga spot. Untuk token long-tail, nilai itu menyesatkan karena menjual posisi besar menggeser harga.
- Slippage biasanya baru terlihat saat swap sudah akan dieksekusi, bukan saat pelaporan atau perencanaan ukuran posisi.
- Hipotesis (perlu dicek lewat scan kompetitor 30 menit): sebagian besar tool menampilkan satu angka tanpa asumsi dan tidak mengatakan kapan datanya lemah.

Konsep days-to-liquidate dan liquidity-adjusted valuation sudah lama ada di TradFi. Klaim Tradsfin bukan penemuan metrik baru, melainkan penerapannya pada aset long-tail Solana dengan kejujuran penuh soal ketidakpastian.

## 3. Pengguna dan skenario

- **Kontributor treasury DAO / small fund (utama):** melapor berkala, treasury berisi token tipis, butuh angka yang bisa dipertanggungjawabkan.
- **Trader dengan bag long-tail (sekunder):** ingin tahu ukuran yang masih aman dijual dan berapa hari untuk keluar.
- **Juri hackathon:** harus bisa menjalankan proyek dari README dalam hitungan menit.

User stories:

1. Sebagai kontributor treasury, saya menempel alamat treasury dan melihat Mark Value dibanding Exit Value agar laporan tidak terlalu optimistis.
2. Sebagai trader, saya melihat ukuran maksimum yang bisa dijual dengan impact ≤ 2% dan jumlah hari untuk keluar.
3. Sebagai pengguna skeptis, saya melihat seberapa sering model meleset pada trade nyata.
4. Sebagai juri, saya menjalankan demo tanpa API key dan tanpa dana.

## 4. Tujuan, non-tujuan, dan metrik

**Tujuan**

- G1. Angka yang benar dan dapat diaudit: setiap angka punya sumber, timestamp, formula, dan asumsi.
- G2. Risiko terlihat: rentang, grade, dan penolakan angka saat data lemah.
- G3. Dapat dijalankan juri tanpa API key dan tanpa dana.
- G4. Cerita demo 3 menit yang jelas.

**Non-tujuan (v1)**

- Eksekusi trade atau swap, custody, atau permintaan private key / seed phrase.
- Prediksi harga, rekomendasi beli/jual, atau klaim profit.
- Deteksi wash trading dan kedalaman per-tick pool concentrated liquidity. Keduanya dinyatakan sebagai keterbatasan di UI dan README.
- Multi-chain dan aplikasi mobile native.

**Metrik keberhasilan (hackathon)**

| Metrik | Target |
| --- | --- |
| Waktu juri dari clone sampai hasil di demo mode | < 5 menit, ≤ 3 perintah |
| Angka yang punya provenance (sumber, timestamp, asumsi) | 100% |
| Unit test dengan kasus hitung manual | ≥ 10 kasus, semua lulus |
| Analisis wallet 30 posisi | live < 20 dtk; demo mode < 3 dtk |
| Token yang gagal gerbang data tampil “Insufficient data”, bukan angka tebakan | 100% |
| Rahasia (API key, RPC key) di repo | 0 |
| Jumlah token berbeda dengan Report Card di demo | ≥ 5 |

## 5. Lingkup dan prioritas

- **P0 (MVP, wajib):** wallet atau portofolio manual → saldo → harga → Mark, Exit, Days to Exit → asumsi, gerbang data, provenance, demo mode.
- **P1:** Confidence Grade, Model Report Card, koreksi grade oleh Report Card, wallet connect read-only, ekspor laporan.
- **P2 (stretch, hanya jika P0 dan P1 selesai):** flag “Reference market closed”, Valuation Attestation via Memo, cross-check Jupiter.

Urutan pemotongan bila waktu habis: Memo → Jupiter → flag pasar → ekspor → wallet connect → Report Card (dipotong paling akhir karena ini pembeda).

## 6. Persyaratan fungsional

| ID | Prio | Kebutuhan | Kriteria penerimaan |
| --- | --- | --- | --- |
| FR-01 | P0 | Input alamat wallet (read-only) atau portofolio manual (mint + jumlah) | Alamat base58 divalidasi; tidak pernah meminta seed/private key; mode manual berlabel “Hypothetical holdings” |
| FR-02 | P0 | Baca saldo SOL, SPL, dan Token-2022 lewat RPC | Desimal benar tanpa galat floating-point (string/BigInt); NFT dan dust dipisahkan |
| FR-03 | P0 | Petakan mint ke token CoinGecko (network `solana`) dan ambil harga | Setiap harga punya timestamp; mint tanpa data masuk daftar Unvalued dengan reason code |
| FR-04 | P0 | Pilih pool layak per token | Pool di bawah ambang likuiditas dibuang; pool yang dipakai terlihat di drill-down |
| FR-05 | P0 | Hitung Mark Value, Exit Value (rentang), Days to Exit, dan ukuran maksimum pada impact ≤ I\_max | Cocok dengan kasus TC-01 dan kasus manual lain; Exit ≤ Mark selalu |
| FR-06 | P0 | Panel asumsi: p, I\_max, fee, k, jendela volume, haircut | Slider menghitung ulang di klien tanpa memanggil API lagi; nilai default tertulis di UI |
| FR-07 | P0 | Gerbang “Insufficient data” | Jika gerbang gagal, Exit Value dan Days to Exit tidak ditampilkan; alasan ditulis |
| FR-08 | P0 | Provenance dan atribusi | Setiap angka punya popover (sumber, timestamp, formula, asumsi); atribusi CoinGecko di setiap layar berisi data |
| FR-09 | P0 | Demo mode dengan snapshot data nyata | Jalan tanpa API key dan tanpa dana; banner menampilkan captured\_at; tidak ada nilai ditulis tangan |
| FR-10 | P1 | Confidence Grade A–D | Rincian skor bisa dibuka; ambang tertulis di README |
| FR-11 | P1 | Model Report Card per token | Menampilkan n, median error, P90, dan % kasus model terlalu optimistis; bila n < 20 tampil “Not enough large trades” |
| FR-12 | P1 | Grade dikoreksi oleh Report Card | Median error > 3 poin persentase atau Report Card tidak ada → grade turun satu tingkat, dengan penjelasan |
| FR-13 | P1 | Wallet connect read-only | Hanya mengambil public key; tidak ada permintaan tanda tangan |
| FR-14 | P1 | Ekspor laporan JSON/CSV | Berisi input, parameter, timestamp, dan versi model |
| FR-15 | P2 | Flag “Reference market closed” untuk aset tokenisasi | Memakai kalender pasar kecil yang berlabel; tidak butuh harga acuan eksternal |
| FR-16 | P2 | Valuation Attestation: hash snapshot ditulis ke Memo program | Pengguna menandatangani sendiri; halaman verifikasi menghitung ulang hash; disclaimer: membuktikan integritas data, bukan kebenaran valuasi |
| FR-17 | P2 | Cross-check kuotasi Jupiter | Berlabel sumber eksternal; tidak memengaruhi angka utama |

## 7. Metodologi perhitungan

**Notasi.** Q = nilai posisi dalam USD (mark). L = likuiditas USD gabungan pool layak (reserve sisi token ≈ L/2). f = fee. σ = volatilitas harian (standar deviasi log-return harian dari OHLCV 30 hari). V = median volume harian USD 30 hari dari pool layak (median, bukan rata-rata, agar tidak terdongkrak lonjakan). p = partisipasi volume. I\_max = batas impact.

**Model A: constant-product.** s\_A = Q / (L/2 + Q). Ini slippage rata-rata untuk menjual seluruh Q sekaligus, di luar fee. Asumsi: semua pool layak diperlakukan sebagai constant-product dan Q dibagi proporsional ke likuiditas tiap pool, sehingga setara dengan satu pool berlikuiditas L gabungan. Untuk pool concentrated liquidity (Orca Whirlpools, Raydium CLMM, Meteora DLMM), L dari TVL tidak mencerminkan kedalaman di sekitar harga, sehingga estimasi bisa meleset ke dua arah. Keterbatasan ini ditampilkan.

**Model B: square-root law.** s\_B = k · σ · √(Q / V), dibatasi maksimum 100%. k default 1,0, adalah parameter yang belum dikalibrasi untuk DEX Solana; Report Card menunjukkan seberapa jauh model meleset.

**Exit Value.** s\* = max(s\_A, s\_B) (konservatif). Exit Value = Q × (1 − min(1, s\*) − f), minimum 0. Batas bawah rentang memakai s\*, batas atas memakai min(s\_A, s\_B). Angka utama (headline) adalah batas bawah. Fee default 0,25% dan bisa diubah, bila fee pool tidak tersedia dari API.

**Days to Exit.** (0,9 × Q) / (p × V × (1 − h)), dengan p default 10% dan haircut volume h default 0%. Tampilkan “< 1 day” bila kurang dari sehari dan “> 1 year” bila lebih dari 365 hari. Pada level portofolio, Days to Exit adalah nilai maksimum antarposisi (asumsi semua posisi dijual paralel).

**Ukuran maksimum pada impact ≤ I\_max.** Q\_A = I\_max · (L/2) / (1 − I\_max) dan Q\_B = V · (I\_max / (k·σ))². Yang ditampilkan adalah min(Q\_A, Q\_B).

**Agregasi portofolio.** Exit Value portofolio = jumlah Exit Value tiap posisi. Ini mengabaikan korelasi dan berarti tiap posisi dijual terpisah; asumsi ini ditulis di UI.

**Aturan data dan kasus tepi**

| Kasus | Perlakuan |
| --- | --- |
| SOL native dan stablecoin (daftar mint dikurasi manual dan diverifikasi) | Dinilai sebagai aset likuid acuan; risiko depeg tidak dimodelkan dan dinyatakan |
| LST (mSOL, JitoSOL, dll.) | Diperlakukan seperti token biasa lewat pool-nya |
| Token-2022 | Didukung; bila ekstensi transfer fee terdeteksi, diberi flag “transfer fee not modeled” |
| NFT (desimal 0, jumlah 1) | Dikecualikan dan dihitung di ringkasan |
| Dust (Mark < $1, dapat diubah) | Digabung dalam satu baris Dust |
| Tanpa pool, tanpa harga, likuiditas di bawah ambang, harga kedaluwarsa | Unvalued dengan reason code: NO\_POOL, NO\_PRICE, BELOW\_MIN\_LIQ, STALE; tidak pernah diam-diam dihitung nol |
| Rasio volume harian terhadap likuiditas ekstrem (heuristik, default > 10×) | Flag “volume anomaly (heuristic)”; tidak mengubah angka |

**Confidence Grade (P1).** Gerbang keras: jika salah satu gagal, tampil “Insufficient data”. Gerbangnya: tidak ada pool dengan likuiditas ≥ $1.000 (konfigurasi), riwayat OHLCV < 7 hari, umur harga > 15 menit pada mode live, atau σ dan V tidak bisa dihitung. Selain itu skor 0–100 dengan bobot awal berikut:

- Kedalaman likuiditas dan jumlah pool: 25
- Cakupan dan stabilitas volume (koefisien variasi volume harian): 20
- Panjang riwayat harga: 15
- Kesegaran data: 10
- Konsentrasi holder: 15
- Flag keamanan token: 15

Bila data holder atau keamanan tidak tersedia di plan, bobotnya dibagi ulang dan UI mencatat “holder/security data unavailable”. Pool bertipe tidak diketahui atau CLMM membatasi grade maksimum pada B. Grade: A ≥ 80, B 65–79, C 50–64, D < 50. Semua ambang bersifat awal, diuji pada ≥ 10 token berkarakter berbeda, lalu dibekukan dan ditulis di README. Semua konstanta berada di satu file konfigurasi.

## 8. Model Report Card (P1, pembeda utama)

Tujuan: menunjukkan seberapa akurat estimator Tradsfin pada trade nyata, termasuk saat hasilnya buruk.

1. Ambil trade terbaru pool utama token (jendela dan batas jumlah mengikuti API; diverifikasi di Hari 0).
2. Pilih trade besar: di atas persentil 90 ukuran trade pool tersebut dan minimal $500 (konfigurasi). Butuh minimal 20 trade; bila kurang, tampil “Not enough large trades”.
3. Realized impact tiap trade = |harga eksekusi − harga acuan pra-trade| / harga acuan. Harga acuan = median harga trade kecil (di bawah median ukuran) dalam 5 menit sebelum trade.
4. Prediksi: s\_A dan s\_B untuk ukuran trade itu memakai L, σ, dan V saat ini.
5. Output: n, median selisih (poin persentase), P90 selisih, persentase trade yang realisasinya lebih buruk dari prediksi (model terlalu optimistis), semuanya per model.

Keterbatasan yang wajib dinyatakan di UI: likuiditas historis pada saat trade tidak tersedia sehingga L saat ini dipakai; realized impact mengandung noise pergerakan pasar; hasil adalah indikator, bukan bukti akurasi. Hasil ditampilkan apa adanya, tidak pernah disaring agar tampak bagus.

## 9. UX

Layar:

1. **Input:** kolom alamat, tombol Try demo, Manual portfolio, dan Connect wallet (read-only).
2. **Portfolio Summary:** tiga angka besar, selisih Mark dikurangi Exit (“liquidity haircut”), distribusi grade, banner mode data (Live atau Snapshot dengan captured\_at), dan daftar Unvalued.
3. **Positions table:** token, Mark, Exit (rentang), Days, grade, flag. Urut default berdasarkan haircut terbesar.
4. **Position drill-down:** kurva impact terhadap ukuran (Model A dan B) dengan garis ukuran posisi, pool yang dipakai, grafik OHLCV ringkas, Report Card, rincian grade, sumber dan timestamp.
5. **Assumptions panel:** slider parameter, dengan nilai default terlihat.
6. **Export:** JSON/CSV (dan attestation bila P2 selesai).

Prinsip: setiap angka punya popover “How is this calculated?”. Tidak memakai hijau/merah seolah untung/rugi karena ini bukan P&L. Footer berisi disclaimer “not financial advice” dan atribusi CoinGecko sesuai attribution guide.

## 10. Arsitektur

```
Browser (Next.js UI)
   → Next.js Route Handlers (proxy; API key hanya di server)
        → CoinGecko API (REST)
        → Solana RPC (getBalance, getTokenAccountsByOwner)
   cache: in-memory LRU (opsional KV)
core/ : fungsi murni TypeScript tanpa I/O (model, grade, gerbang, konfigurasi) ← vitest
```

Struktur repo: `src/core`, `src/lib/coingecko` (klien, rate limiter, cache, skema zod), `src/lib/solana`, `src/app`, `fixtures` (snapshot dengan captured\_at), `tests`, `docs`, `README.md`, `.env.example`.

Prinsip: semua angka berasal dari `core`; UI tidak menghitung sendiri. Respons API dari luar divalidasi dengan zod sebelum dipakai.

Rate limit dan cache: token bucket ≤ 6 permintaan/detik (di bawah 500 RPM), concurrency 6, retry eksponensial pada 429, memakai endpoint multi-token bila ada. TTL awal: harga 60 detik, daftar pool 10 menit, OHLCV harian 1 jam, trades 5 menit. Analisis dibatasi pada 50 posisi teratas berdasarkan Mark; sisanya ditandai “not analyzed”. Estimasi jumlah panggilan per analisis wallet 30 posisi adalah 100–200 dan harus diukur.

Stack: Next.js (App Router) + TypeScript, `@solana/web3.js` atau `@solana/kit`, wallet-adapter (read-only), zod, vitest, Tailwind, Recharts, deploy ke Vercel.

## 11. Pemanfaatan CoinGecko API dan Solana

| Data (endpoint kandidat, verifikasi) | Dipakai untuk |
| --- | --- |
| Harga token onchain multi-alamat, network `solana` | Mark Value |
| Info token dan top pools token | L, pemilihan pool, tipe pool bila tersedia |
| Pool OHLCV (harian; menit bila perlu) | σ, V, riwayat harga |
| Pool trades | Model Report Card |
| Data holder dan keamanan token (bila tersedia di plan) | Confidence Grade |
| Endpoint RWA / kategori aset tokenisasi | Flag pasar acuan tutup (P2) |

Penggunaan Solana: baca saldo SOL dan token (SPL dan Token-2022) dari alamat wallet lewat RPC, wallet connect read-only, dan petakan mint on-chain ke data CoinGecko. Stretch: hash snapshot valuasi ke Memo program. Bagian ini menjadi dasar section “How CoinGecko API is used” dan “How Solana is used” di README.

## 12. Keamanan, privasi, dan keandalan

- API key dan RPC key hanya di server. Tidak ada variabel `NEXT_PUBLIC` berisi key. gitleaks sebagai pre-commit dan CI.
- Tidak pernah meminta private key atau seed phrase. Alamat yang dianalisis adalah data publik; tidak ada log yang menyimpan alamat di luar kebutuhan cache.
- Validasi input (base58, panjang, jumlah posisi), rate limit pada proxy sendiri per IP.
- Degradasi yang jelas: bila API gagal, tampilkan error spesifik atau snapshot yang berlabel, tidak pernah angka kosong yang diam-diam dianggap nol.
- Aksesibilitas dasar: kontras cukup, angka tidak hanya dibedakan lewat warna.

## 13. Pengujian dan validasi

- **Unit test (≥ 10 kasus hitung manual).** Contoh TC-01: L = $200.000, Q = $10.000, f = 0,25%, σ = 5%, V = $50.000, k = 1, p = 10%, I\_max = 2%. Hasil yang diharapkan: s\_A = 9,09%; s\_B = 2,24%; s\* = 9,09%; Exit batas bawah ≈ $9.065,91; batas atas ≈ $9.751,39; Days to Exit = 1,8 hari; Q\_A ≈ $2.040,82; Q\_B = $8.000; ukuran maksimum ≈ $2.040,82.
- **Property test:** impact naik monoton terhadap Q; Exit ≤ Mark; Days naik terhadap Q; s\_A menuju 0 saat L menuju tak hingga.
- **Fixture test** dari snapshot data nyata; parsing saldo untuk Token-2022, NFT, dan dust.
- **Honesty test:** UI tidak pernah merender Exit atau Days bila gerbang gagal; setiap angka punya provenance.
- **E2E:** demo mode di CI; satu smoke test live manual sebelum submit; uji dari mesin bersih mengikuti README.

## 14. Pertanyaan terbuka (jawab di Hari 0)

1. Tanggal dan format deadline submit di halaman Superteam Earn.
2. Apakah data pool menyebut tipe pool atau versi DEX (CLMM vs AMM biasa)?
3. Jendela waktu, batas jumlah trade per panggilan, serta field harga eksekusi dan ukuran USD pada endpoint trade.
4. Resolusi, kedalaman historis, dan biaya panggilan OHLCV.
5. Endpoint multi-token untuk harga dan info; batas alamat per panggilan.
6. Apakah data holder dan keamanan token tersedia di plan Analyst, dan dalam format apa.
7. Apakah fee tier pool tersedia dari API?
8. Cara mengidentifikasi aset tokenisasi dan atribut jam pasar acuannya.
9. Teks dan aturan atribusi persis dari attribution guide.
10. Apakah plan gratis bisa mengakses endpoint onchain yang dipakai? Penting untuk juri, karena key Analyst berakhir 31 Des.
11. Scan kompetitor 30 menit; catat di `docs/competitors.md`.
12. Pilih 2–3 alamat treasury publik untuk demo, diverifikasi sendiri di explorer.

## 15. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Pool concentrated liquidity: L dari TVL tidak mencerminkan kedalaman nyata | Tinggi | Dua model, Report Card, batas grade B untuk tipe pool CLMM/tidak diketahui, keterbatasan ditulis di UI dan README, Jupiter cross-check (stretch) |
| Endpoint atau field berbeda dari dugaan, atau butuh plan lebih tinggi | Tinggi | Verifikasi Hari 0 lewat Docs MCP; modul terisolasi sehingga fitur terkait bisa dipotong |
| Rate limit atau kuota (500 RPM, 500k panggilan) | Sedang | Token bucket, cache, batch, batas 50 posisi per analisis |
| API key bocor | Fatal | Hanya di server, `.env.example`, gitleaks, tidak ada key di bundle |
| Key Analyst berakhir 31 Des, juri menjalankan setelahnya | Tinggi | Demo mode berbasis snapshot sebagai jalur utama; live mode memakai key sendiri; README menjelaskan keduanya |
| Report Card berisik (pergerakan pasar, likuiditas historis tak tersedia) | Sedang | Label noise, trade besar saja, tampilkan n dan sebaran bukan satu angka |
| Scope creep | Tinggi | P2 tidak dimulai sebelum P0 dan README selesai; urutan pemotongan di bagian 5 |
| Dianggap memberi nasihat keuangan | Sedang | Disclaimer; tidak ada rekomendasi beli/jual |
| RPC publik lambat atau dibatasi | Sedang | RPC URL lewat env, retry, cache saldo singkat |
| Klaim kebaruan berlebihan | Rendah | Framing: penerapan dan kejujuran ketidakpastian, bukan metrik baru |

## 16. Rencana kerja

Asumsi 7 hari dimulai Minggu, 6 Des. Geser sesuai deadline submit yang sebenarnya. Tenggat penting lain: form API key paling lambat 12 Des 23:59 UTC, pengumuman pemenang 22 Des, akses key berakhir 31 Des.

| Hari | Pekerjaan | Definition of Done |
| --- | --- | --- |
| 0 (6 Des) | Isi form API key; pasang MCP dan Agent Skill; buat repo; jawab pertanyaan terbuka 2–10; scan kompetitor; simpan fixture mentah pertama | Satu panggilan nyata per endpoint inti berhasil dan terdokumentasi |
| 1 | Saldo Solana (SOL, SPL, Token-2022); klien CoinGecko (proxy, limiter, cache, zod); Mark Value | Wallet nyata menghasilkan daftar posisi dan Mark Value |
| 2 | Pool discovery, OHLCV, σ dan V, gerbang data; kerangka demo mode dan fixture | Setiap posisi punya status valued atau Unvalued dengan alasan |
| 3 | Core model (A, B, Exit, Days, ukuran maksimum) dan unit test | Semua tes hijau, TC-01 lulus, UI minimal menampilkan tiga angka |
| 4 | UI risk-first: summary, tabel, drill-down kurva impact, panel asumsi, popover provenance, atribusi | Semua angka punya popover; slider menghitung ulang tanpa panggilan API |
| 5 | Confidence Grade, Report Card, koreksi grade; wallet connect read-only | Report Card jalan pada ≥ 5 token; grade bisa dijelaskan |
| 6 | Deploy, README, `.env.example`, screenshot/GIF, fixture final, gitleaks, uji dari mesin bersih | Orang lain bisa menjalankan demo mode dalam < 5 menit |
| 7 | Video 3 menit, post X (tag @coingecko\_api dan @superteam), submit, buffer; P2 hanya bila semuanya selesai | Submit sebelum deadline dengan semua deliverable |

## 17. Kepatuhan hackathon

- Data CoinGecko menjadi inti produk; ada penggunaan Solana yang bermakna.
- Dibangun sejak 1 Des; README mencatatnya. Satu proyek untuk satu track.
- Tidak ada API key di repo. Tidak ada hasil fabrikasi; semua data demo adalah snapshot nyata yang berlabel.
- Bukan sekadar skin dari recipe Builder Kit.
- Deliverable: link demo live, repo GitHub publik, video ≤ 3 menit yang dapat dilihat siapa saja dengan link, README (setup, `.env.example`, “How CoinGecko API is used”, “How Solana is used”, 2–4 screenshot atau GIF), dan atribusi CoinGecko di setiap tampilan data.

## 18. Skrip demo 3 menit

- **0:00–0:20** Sebuah wallet tampak bernilai $X di tracker biasa, tetapi Exit Value Tradsfin hanya $Y. Mengapa?
- **0:20–2:20** Tempel alamat; tunjukkan tiga angka; drill-down ke posisi dengan haircut terbesar; geser slider asumsi; tunjukkan satu token yang ditolak dengan “Insufficient data”.
- **2:20–3:00** Tunjukkan Model Report Card (error model yang ditampilkan jujur), sumber dan atribusi CoinGecko, serta cara Solana dipakai.

## Lampiran: kerangka README

1. Apa itu Tradsfin dan tiga angkanya
2. Quick start demo mode (tanpa key) dan live mode (key sendiri)
3. How CoinGecko API is used
4. How Solana is used
5. Metodologi dan keterbatasan (termasuk CLMM dan sifat noise Report Card)
6. Cara menjalankan tes
7. Screenshot atau GIF (2–4)
8. Yang dibangun sejak 1 Des
9. Atribusi dan disclaimer
