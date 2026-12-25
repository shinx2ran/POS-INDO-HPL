# Known open points at the code freeze (24 Dec 2026)

For builders. These are the findings of the last independent checks (re-check 5b of 23 Dec, narrow check 6 and its re-check of 24 Dec) that were **not** fixed before the first selling day, on purpose: each is rare, loud, or has a way out that the owner's and cashiers' guides describe. They are the work list for after the opening. Severity as the reviewer gave it: S1 wrong money or stock without a warning, S2 a blocker or a loss with a hard way out, S3 a loud stop or a wrong sentence with a simple way out, S4 cosmetic. File paths are relative to the repository root, and line numbers are those of the commit that was checked (5b: 47c2a6b; narrow check 6: d3d4ead; its re-check: 93f2393; the re-checks of the reworked sales-export rule: c169f82 and 5bbf751). Every item, code and name in the scenarios is invented test data. The reviewers' throwaway tests were not kept: each scenario says enough to write the test again.

**Why they were left.** Eight independent checks each found new points (57, 41, 47, 11, 24, 25, 67, then 15 on a diff alone; a ninth, on the security SQL alone, found none), and 12 of the last 15 were caused by the repairs of the round before. More repair rounds before the opening would have traded known, rare problems for unknown ones. The rule used: fix only what is serious and cheap and local; prefer a stop or a visible count over cleverness; everything else is written here and, where a person can work around it, in a guide.

Fixed before the freeze and therefore not listed: k7K-1 to -3, k7D-4, k7L-1, -2, -4 to -7, -9, k7M-2, -5, k7O-1, -2, k7C-1, -2, k7S-1 to -4, k7A-1, -2, -5, -7, -8, -9, n1L-1, n1A-1, n2L-1, n3L-1, n3L-2.


## Till: a sale whose outcome is unknown


### k7K-4 (S2): Two tabs: a sale released with "Masukkan dari awal" in one tab and typed again there is still offered in the first tab as "Nota belum tersimpan. Tekan Proses lagi", which saves it a second time

- **Status:** Partly closed in fd932be: Periksa says when the record was released in another tab. Open: no notice inside the reload path (muatRagu) for the cart's own key.
- **Where:** web/src/hal/Kasir.tsx, muatRagu (about line 458): when the record of the cart's OWN key goes, it only does setRaguSendiri(null). The notice "Hasil simpan nota tadi sudah diketahui. Lihat Riwayat sebelum memasukkannya lagi." is given only for other keys (`raguRef`). periksaNota (line 1643) does not notice that the record is gone either.
- **Scenario:** Tab A: a sale of 95.000 gets no answer, all four tries have ended, and the cart is locked in doubt. The same cashier opens tab B, which is blocked for that sale: Periksa finds nothing, he presses "Masukkan dari awal", types the sale again and saves it. Back in tab A he presses Periksa, then Proses. The test plays tab B by dropping the record through hapusRagu and saving the same sale under a new key. It does not run two browsers.
- **Expected:** Tab A says that this sale was settled or released elsewhere and to look in Riwayat before saving, as the till does for every other key.
- **Actual:** Tab A still reads "Hasil simpan belum diketahui.", then "Nota belum tersimpan. Tekan Proses lagi (kunci yang sama)." Proses gives a second nota of 95.000. The commit's own test covers a record that goes elsewhere followed by one Proses. It does not cover the sale having been entered again.
- **Fix idea (untested):** In muatRagu, when the record of the cart's own key was there and is gone, and this page did not remove it, show the "Lihat Riwayat sebelum memasukkannya lagi" notice for this cart too. Use it in periksaNota instead of "Tekan Proses lagi" when the record went elsewhere.

### k7K-5 (S3): A PC clock that jumps during a send (either way) makes `sampai` worthless: the sale is released while its request is still under way, and two notas follow

- **Where:** web/src/data/ragu.ts, sedangDikirim: `sisa > 0 && sisa <= BATAS_KIRIM_BAWAAN`. A clock set back by more than the time passed since the send started makes sisa too large, and a clock set forward makes it negative. Both count as "nothing under way".
- **Scenario:** A sale of 95.000 hangs in its first try. The cashier signs out and in, and the PC clock is corrected at that moment (1 minute back, or 3 minutes forward), for example by an internet time sync after a power cut. Periksa finds nothing and "Masukkan dari awal" is offered at once. He types the sale again and saves it, then the first request lands. The report admits ignoring a time that is too far away after a power cut, but not that this frees the cart while a send in the same browser is still running. It needs a clock change inside the two-minute window, hence S3 although the result is two notas.
- **Expected:** While the page that sends is still sending, Periksa says to wait, whatever the clock does.
- **Actual:** "Nota itu belum tersimpan. Kirim ulang, atau masukkan dari awal." two seconds after the send began, then two notas. Without a clock change the same steps correctly answer "Nota ini masih dalam pengiriman".
- **Fix idea (untested):** For a send of the same browser tab, keep the keys being sent at module level (as niat.ts does) and treat them as under way whatever the clock says. For a time too far away, wait up to BATAS_KIRIM_BAWAAN from the first Periksa, measured with performance.now(), instead of ignoring it.

## Till: a dus split over two stores, commission


### k7H-1 (S2): Commission still 32.000 too high when the cart holds two split boxes: a typed half whose own partner was removed takes the partner of the OTHER split box and keeps the box as its commission base

- **Where:** web/src/data/kembaran.ts separuhKetik (lines 249-272, `cocok` / `pasangannya`), used by lepasAsalYatim (line 280)
- **Scenario:** Prices: piece 130.000 / 118.000 Tukang, dus of 10 at 1.150.000 / 1.100.000; 4 old pieces; recipient Pak Andi (Tukang). (1) One dus is split 4 + 6 and 130.000 is typed on the 4 old pieces. (2) 4 old pieces come back into stock while the cart is open (in the test the stock of the old item is raised to 8 and the catalogue refreshes; in the shop this could be a Batalkan or Koreksi at another till). (3) The cashier scans one more dus, so the till makes a second 4 + 6. (4) He removes the first CV half with the X. Left in the cart: 4 loose pieces at 130.000 and one dus (4 + 6 at 115.000). I found no way to get two split pairs without old stock growing while the cart is open, so this is rare. That is why it is S2 and not S1 like k5K-2, although the money error is the same.
- **Expected:** Store 2: 4 x (130.000 - 118.000) = 48.000 for the loose pieces, plus 4 x (115.000 - 110.000) = 20.000 for the old half of the dus, together 68.000. No satuan_asal_id on the 130.000 line.
- **Actual:** The 130.000 line pairs with the 6 CV pieces that belong to the second dus, because 4 + 6 = 10. It is sent with satuan_asal_id and earns 80.000. Store 2 books 100.000. Till, fake backend and real database agree, so nothing is refused or shown.
- **Fix idea (untested):** Let one partner line serve only one half. A partner still at the split's own price (hargaBagi) that already has a complete hargaBagi partner in the cart should not be taken by a typed half. Alternatively, give the two halves of a split a shared pair id and match on that instead of on the quantity.

### k7H-2 (S3): The approval for a cheaper price tier is skipped when the till splits the dus: the same sale is refused whole and saved without approval when split

- **Where:** web/src/data/keranjang.ts periksaPersetujuan (`if (!s || b.hargaManual) return false`); db/migrations/0400_aksi_nota.sql step 9 (`CONTINUE WHEN v_x ->> 'sumber' = 'manual'`). Older than 4864025.
- **Scenario:** Customer Umum. The cashier chooses Tingkat harga Tukang and adds 1 dus (Standar 1.150.000, Tukang 1.100.000), then presses Proses. This was run once with 40 old pieces (dus not split) and once with 4 (the till splits it 4 + 6).
- **Expected:** In both cases the sale stops and asks for the tier approval. In a two-store cart the existing text says to choose Sendiri or save per store.
- **Actual:** With 40 old pieces it stops (database: TINGKAT_PERLU_PERSETUJUAN). With 4 it is saved at 1.100.000 with tingkat_harga 'tukang' and persetujuan_tingkat_id null. The halves are sent as typed prices of 110.000, which need no approval. The cashier typed no price: the till worked out the lower price from the tier. Rated S3 because a cashier may type any price without approval anyway (decision 286). I found no text that admits this gap.
- **Fix idea (untested):** In periksaPersetujuan, judge a line that still has hargaBagi by its big unit's price at the chosen tier against the customer's own tier, instead of skipping it as a typed price. The database could make the same comparison for a typed-price line that names satuan_asal_id in a cart with a cheaper tier. Or record the gap as accepted under decision 286.

### k7H-3 (S3): A lone half at the automatic price jumps from 115.000 to 130.000 a piece when any other item is scanned, and no new message says so

- **Where:** web/src/data/kembaran.ts susunPasangan step 1 (a hargaBagi half without its partner goes through lepasBagi); web/src/hal/Kasir.tsx pesanBagi (speaks only for `terbagi` or `sisa`). Older than 4864025; same kind as kN-4, which was repaired only for a pair with a typed price.
- **Scenario:** One dus is split 4 + 6. The buyer takes only the 4 old pieces, so the cashier removes the CV line. The screen says Total Rp 460.000. The buyer adds an unrelated item (HPL-0001, 185.000) and it is scanned.
- **Expected:** The 4 pieces keep the 115.000 shown, or the cashier is told that their price changed. The accepted rule is that a lone half at 115.000 stays at the dus rate.
- **Actual:** The 4 pieces go to 130.000 each: 520.000 instead of 460.000, 60.000 more than was shown. The total becomes 705.000. Their commission goes from 20.000 to 48.000. The only message is the one already on the screen from the first split ('Stok lama tidak cukup; sisanya diambil dari stok CV. Periksa total.'), word for word the same. The new price is visible on the line. So price and commission of the same 4 pieces depend on whether something else is scanned afterwards.
- **Fix idea (untested):** Do one of two things: keep the price of a lone hargaBagi half when its line was not the one edited, or say that its price went back to the list price whenever rapikan drops a hargaBagi price. Dropping it at once when the other half is deleted would also make the price the same in every order.

### k7H-4 (S3): Tahan and Lanjutkan of a lone half at the automatic price drops the tukang's commission from 20.000 to 0, although the held cart does carry the origin unit

- **Where:** web/src/data/keranjang.ts dariMuatan (lines 672-688) does not read `satuan_asal_id`, which muatanNota writes into the held cart
- **Scenario:** One dus is split 4 + 6 and the CV half is removed, so 4 pieces at 115.000 are left and the till shows a commission of 20.000. The cart is held with Tahan, then taken back with Lanjutkan and saved.
- **Expected:** The same cart gives the same commission, 20.000.
- **Actual:** After Lanjutkan the price is still 115.000, but the till says 'Harga jual tidak lebih tinggi dari harga tukang, jadi tidak ada komisi.' The nota is saved with no commission (fake backend and real database). The K5 report lists this as open because the origin 'is not stored there'. That reason is wrong for a held cart: the tahan_nota payload contains satuan_asal_id. The Kasir.tsx comment 'the marks are not stored' is wrong in the same way.
- **Fix idea (untested):** In dariMuatan, put satuan_asal_id back on the line. It cannot come back as satuanAsal, because lepasAsalYatim would drop it for a lone line. It has to come back as hargaBagi, which needs the tier and the big unit's price. Or record the loss as accepted and correct the stated reason.

## Riwayat and held carts


### k7R-1 (S2): A held cart resumed before Kasir has read the catalogue is not split into old stock and CV stock: the whole quantity is sold as old stock of the other store

- **Status:** Cannot write the wrong sale while Toko kedua's Stok minus is Blokir (the readiness check asks for that): the save is then refused for stock. Open: the split itself.
- **Where:** web/src/hal/Kasir.tsx:697 (terimaTitipan calls rapikanKembaran(dari, katalog, ...) once, at the moment of the hand-over); web/src/data/kembaran.ts:221 (`if (!semua.length ...) return tetap`: no pairs are known before the catalogue is read, so nothing is split). Reached through web/src/komponen/DaftarDitahan.tsx useUbahDitahan / DialogDitahan and web/src/komponen/Kerangka.tsx (Kasir is mounted only when first needed). The loader is older than these three commits, but a reload on /ditahan followed by Lanjutkan is exactly the way back that R5 and R6 give the cashier.
- **Scenario:** Item UJI-P is Toko kedua's old stock and its twin UJI is the CV's. A cart of 10 x UJI-P was held while the old stock covered it; now 3 are left. The page is loaded again on /ditahan (F5, restart) and Lanjutkan is pressed before Kasir was opened in that page load. It also happens when the device already has its stored copy of the catalogue (that copy is read asynchronously too), and when F8 > Lanjutkan is pressed while Kasir still says 'Memuat katalog…'. No race is needed on the /ditahan path: Kasir takes the cart in its first effects.
- **Expected:** The same as when Kasir was opened first (control in the same test, passes): 3 x UJI-P (390.000, Toko kedua) + 7 x UJI (931.000, CV, with PPN), with 'Stok berubah; keranjang disesuaikan. Periksa total, lalu tekan Proses lagi.'
- **Actual:** The cart keeps one line of 10 x UJI-P for 1.300.000 with no message, also after the catalogue has loaded. Proses saves one nota of Toko kedua: its stock goes from 3 to -7 and the CV's stock stays 1000. So 7 sheets of the CV are sold as a non-PPN sale of the other store at the wrong price (910.000 instead of 931.000). The only sign is the generic 'Terjual di bawah nol, biaya sementara', set in Kasir after the save while the print view is on show. The test ran on the fake backend with the store setting 'peringatan'. By reading the spec (decision 303, _cek_kembaran_jual), the real database does not refuse it either: it only refuses selling the CV twin while old stock is left. A store set to 'blokir' would refuse for stock.
- **Fix idea (untested):** When the cart arrives before the catalogue copies of the selling stores are there, remember that it still has to be split. Run the same rapikan step (with PESAN_STOK_BERUBAH) once segarkan has finished, and keep Proses off until then. Alternatively, count 'catalogue not read yet' as Kasir not being ready, so Lanjutkan waits. Test both the /ditahan reload and the early F8.

### k7R-2 (S3): Lanjutkan on the Ditahan page silently throws away a paper nota that was started in Kasir (no line yet), which the F8 list refuses

- **Where:** web/src/hal/Kasir.tsx:634 (`sebab` counts sibuk/periksa/pulih, koreksi and lines, but not `kertas`), so Kerangka tells the Ditahan page that Kasir is free; Kasir.tsx:680 (terimaTitipan runs bersih(), which runs matikanKertas()). F8 is blocked for the same state by bisaDitahan (Kasir.tsx:1803).
- **Scenario:** In Kasir press 'Nota kertas' and type the paper number K-123, with no item yet. The F8 button is off, with the title 'Nota kertas tidak bisa memakai nota ditahan'. Go to Ditahan and press Lanjutkan on a cart.
- **Expected:** Refused as in the F8 list (Kasir is in use for a paper nota), or at least a message.
- **Actual:** The held cart lands in Kasir as an ordinary sale. The paper mode and the typed number are gone, and no message is shown. By reading (matikanKertas), the paper date and an approval already given for it go too. The heading and the button ('Proses (F9)' instead of 'Proses nota kertas (F9)') are the only sign. Nothing is saved wrongly by itself. With a line in the paper nota the press is refused correctly (by reading: sebab 'isi').
- **Fix idea (untested):** Let Kasir report the paper-nota mode (with a typed number, date or approval) as unfinished work to Kerangka, so the Ditahan page and 'Koreksi nota' in Riwayat are refused the same way as F8.

## Purchases and Cek faktur pajak


### k7P-1 (S2): Cek faktur pajak: a red (unreadable) PPN or DPP is thrown away when the list is filtered or re-read. The app's own PPN stands in the box again, and the next press saves it.

- **Where:** web/src/hal/CekFaktur.tsx:233 (terpilih = daftar?.find(...)), :279 (the opened row and its faktur form exist only while terpilih is in the list) and :125 (a failed read does setDaftar(null)). The form state `faktur` is kept, but the red text lives only inside InputUang (web/src/komponen/umum.tsx:114-124), so it goes when the box is removed from the screen.
- **Scenario:** Open INV-K7 and press 'Catat faktur diterima'. The PPN box proposes 44.000. Replace it with '45rb': the box turns red and 'Simpan faktur' is refused with MUATAN_TIDAK_VALID. Change the Status filter to 'Cocok' and back to 'Semua' (or press 'Muat ulang' while the connection fails, then again). The form comes back with 44.000 in black. Press 'Simpan faktur'.
- **Expected:** As decided for k5P-1 / kP-2: unreadable text is never replaced by a figure of the app's own, and nothing is saved until the person corrects it.
- **Actual:** The box shows 44.000 with no red mark, and the faktur is saved with PPN 44.000. There is no warning, because 44.000 equals the computed PPN. The DPP box behaves the same way: with 366.667 typed first and '450rb' put over it, the box comes back empty or with the earlier readable amount, no longer red. A readable PPN the person typed does survive the filter change (control test C7).
- **Fix idea (untested):** Do one of: close the form (bukaBaris(null)) when the opened row leaves the list; keep the opened row and its form on screen while the list is read or filtered; or refuse the filter change, tab change and 'Muat ulang' while adaUangSalah(). Keeping the old list on a failed read, instead of setDaftar(null), covers the 'Muat ulang' path.

### k7P-2 (S3): Cek faktur pajak, Ekspedisi tab: a PPN box that starts empty and is never touched is recorded as PPN Rp 0, with no warning and 'Tidak ada selisih'

- **Where:** web/src/hal/CekFaktur.tsx:435 (ppn: Number(r.ppnInvoice), which is 0 when the freight bill has no 'PPN tertera'), sent by web/src/data/cek-faktur.ts:58-62. Database: db/migrations/0450_aksi_pembelian.sql, _catat_faktur step 7, compares the typed PPN with ppn_tertera (0 against 0).
- **Scenario:** A freight bill of 111.000 from a PKP ekspedisi is entered without 'PPN tertera' (the box is optional). Later the faktur arrives with DPP 100.000 and PPN 11.000. The owner opens the bill on the Ekspedisi tab, presses 'Catat faktur diterima', types the number, the date and DPP 100.000, overlooks the empty PPN box and presses 'Simpan faktur'.
- **Expected:** The same rule as the DPP box in commit 3247013: an empty box holds the save back, and only a typed 0 is sent as 0.
- **Actual:** The faktur is saved with dpp 100000 and ppn 0. The screen shows no warning and then says 'Tidak ada selisih.' The real database agrees: OK, peringatan [], ppn_beda false, ada_selisih false, with DPP 100.000 beside PPN 0. The P7 worker's open question says an emptied PPN 'only warns (PPN_FAKTUR_BEDA)'. Here nobody emptied anything, and no warning comes at all, so that admission does not cover this case.
- **Fix idea (untested):** Make the PPN box in IsianFaktur `bolehKosong` too, starting at null when the bill's PPN is 0, and refuse null the way tolakDppKosong does. Alternatively, warn in _catat_faktur when DPP > 0 and PPN = 0.

### k7P-3 (S3): 'Catat faktur diterima' (Cek faktur pajak and purchase detail) starts Tanggal faktur at today's date. Left untouched, the faktur is saved with a date nobody typed, without a warning at the save.

- **Where:** web/src/hal/CekFaktur.tsx:435 and web/src/hal/Pembelian.tsx:446 (tanggal: hari). Pembelian baru proposes the nota date instead (web/src/hal/FormPembelian.tsx:540).
- **Scenario:** A purchase has a nota dated 1 December. On 7 December the owner types the faktur number and the DPP, leaves the date as it stands and presses 'Simpan faktur'.
- **Expected:** The date is a fact read from the faktur, so it should be typed, like the DPP since this repair. At the least it should start from the nota date, as in Pembelian baru.
- **Actual:** tanggal_faktur '2026-12-07' is saved on both screens with no warning at the save. Afterwards only the Cek faktur pajak list marks it 'Setelah invoice'; the purchase detail says nothing. By reading only: spec 8.4 gives the consultant's PpnMasukan query a faktur-date filter ($fakturDari / $fakturSampai), so a December faktur recorded in January would fall in January there. pkp_pembeli_pada_faktur is also taken from this date, which matters around the store's PKP start in January.
- **Fix idea (untested):** Start the date empty and refuse an empty one locally with the focus on the box, or propose the document's own date (r.tanggalDokumen / p.tanggalNota) as Pembelian baru does.

## Cash drawer and closing slip


### k7C-3 (S3): A frozen opening gets no warning when the drawer situation has changed: Kirim ulang opens a second drawer with the morning's float, or closes yesterday's drawer uncounted

- **Status:** Guide line only (cashier guide, cash drawer).
- **Where:** web/src/hal/KasHarian.tsx: bekuDiLaci leaves out 'buka' (`beku !== "buka"`), so the sentence and the switch-off of Kirim ulang never apply to it. The code comment and the C6 report state the exclusion; neither mentions these consequences.
- **Scenario:** (B) In the morning 'Buka laci' with 300.000 gets no answer and is frozen. The other till opens the drawer, takes in 700.000 and closes it with 1.000.000 counted. Here: Muat ulang, Kirim ulang. (C) The same frozen opening, but the other till's drawer is left open overnight. The next day here: Muat ulang, Kirim ulang.
- **Expected:** The banner says that this opening is from before a drawer that has since been opened, or from yesterday, before it can be sent.
- **Actual:** (B) The banner has only the ordinary text. A second drawer of the same day opens with the 300.000 typed that morning, and the notice says only 'Laci dibuka'. (C) Today's drawer opens with yesterday's float, and yesterday's drawer is closed without a count. The general yellow notice about yesterday's drawer is on screen, and the message afterwards does name the automatic closing. The tests pass while showing this; run on the fake backend. By reading, _aksi_buka_sesi_kas accepts both.
- **Fix idea (untested):** Keep the date with a frozen opening. When the date has changed, or a drawer opened later is known, show a sentence of its own and point to Periksa, then 'Buang catatan ini'.

### k7C-4 (S3): The slip of a drawer closed on a phone cannot be printed at the PC: the print list prints a sheet that sends the cashier to Kas harian, which has no reprint

- **Where:** web/src/hal/AntrianCetak.tsx:55 ('Ringkasan kas: buka Kas harian untuk cetak.'); web/src/hal/KasHarian.tsx sends minta_cetak: true when the device is not 'PC kasir'. Older than the two commits of this lane.
- **Scenario:** Device name 'HP kasir': open with 500.000, Tutup laci, Simpan. On 'PC kasir': Daftar cetak shows 'ringkasan_kas'. Press Cetak.
- **Expected:** The PC prints the closing slip, or the slip is not put in the PC's list.
- **Actual:** The print page holds only the line 'Ringkasan kas: buka Kas harian untuk cetak.' On the PC, Kas harian shows the opening form and offers no slip of the closed drawer. If the phone's own print page is left, I found no screen that shows the slip again. The figures stay in the database (the stored answer; _ringkasan_sesi can work them out again).
- **Fix idea (untested):** For the opening: send minta_cetak false for the count, or tell the cashier to print from the phone or close the drawer on the PC. Later: a read that gives the PC the stored summary.

### k7C-5 (S4): After Kirim ulang, a Kas keluar above the free limit is refused and its form disappears when the drawer has changed; the approval is not offered, as it is for Pindah ke kas kantor

- **Where:** web/src/hal/KasHarian.tsx ulangKirim: only `nama === "pindah"` goes on to mintaBilaPerlu; 'keluar' gets no setMinta(true). The form is then cleared because sesiLayar !== sesiIsian.
- **Scenario:** Kas keluar 900.000 (above the limit) is frozen in drawer 1. The other till closes it and opens drawer 2. Here: Muat ulang, Kirim ulang.
- **Expected:** The approval dialog opens, as it does after a first Simpan and as the repair's own test requires for Pindah.
- **Actual:** The screen shows 'Kas keluar di atas batas perlu persetujuan', with no dialog and no form left, so everything must be typed again. Nothing is booked. The test passes while showing this.
- **Fix idea (untested):** In ulangKirim, open the approval for 'keluar' on the payload that was sent, as mintaBilaPerlu does for 'pindah'.

### k7C-6 (S4): The fake lists the full total under 'Tempo hari ini' for a corrected, partly paid tempo nota; the database lists what is still owed

- **Where:** web/src/data/palsu.ts, case tutup_sesi_kas: tempo_hari_ini uses `jumlah: n.total`; _ringkasan_sesi in db/migrations/0410_aksi_kas.sql uses the tempo payment row (b.jumlah)
- **Scenario:** A tempo nota with 30.000 paid in cash is corrected to three sheets with the difference on tempo, then the drawer is closed.
- **Expected:** Database: replacement total 270.000, listed 240.000. The fake case should therefore list 534.000 - 30.000 = 504.000.
- **Actual:** The fake lists 534.000. Only the demo and screen tests are affected. The fake also always answers kas_keluar, koreksi_batal, persetujuan and ongkir_disetujui as empty lists, so a slip printed on the fake can never show them.
- **Fix idea (untested):** In the fake, add up the nota's payments with metode 'tempo' instead of taking n.total.

## Approval dialog and approval page


### k7D-1 (S3): Koreksi repriced behind the approval dialog, answer lost, page reloaded: the doubt record holds the later total, so Periksa says the saved nota is an older cart and tells the cashier to enter the rest as a new nota

- **Where:** web/src/hal/Kasir.tsx, kirimDicatat (`total: totalSemua`, `baris: k.baris.length`, read from the live cart) as called by kirimKoreksi; compared in catatanUntuk, line 1632 (`notas.reduce(...) === dari.total`)
- **Scenario:** Nota Rp 52.000 (LEM-0001, 1) corrected to 2, Tunai. The dialog approves Rp 104.000. While it is open the list price is mistyped as 62.000 and the cart follows (Rp 124.000). The price is put right and the approval lands. The Koreksi is saved but its answer is lost. The till is reloaded (or loses power) and the cashier presses 'Periksa nota ini'. This is what 2ca2855 left behind: the payment is frozen at the press, the record's total is not.
- **Expected:** The record and the block line say Rp 104.000, the total that was sent. Periksa finds INV-...-K at that total and gives no warning.
- **Actual:** The record holds 124.000 beside a payload of 104.000. The block line says 'Koreksi nota ...: 1 baris, total Rp 124.000'. After Periksa, Kasir says the saved nota is the cart before it was changed and that the changes are not saved. Nothing was changed, and the wording invites a second entry of goods already in the books. The saved nota itself is right. In the same page without a reload the warning did not appear in my run, because the cart had read the corrected price again by then.
- **Fix idea (untested):** In kirimKoreksi pass the total and number of lines of the parsed `pengganti` (totalKirim) to kirimDicatat, instead of totalSemua and k.baris.length.

### k7D-2 (S3): The owner's page does not say how the difference of a Koreksi is paid: a phone approval of a new tempo debt looks the same as one paid in cash

- **Where:** web/src/hal/Persetujuan.tsx, angkaPermintaan case "koreksi" (only 'Kurang bayar' / 'Uang kembali' with an amount); web/src/hal/Kasir.tsx:1166, simpanKoreksi (`rincian: { pengganti }` does not carry the method, only the till dialog's `ket` does)
- **Scenario:** A cash nota of a tempo customer (Rp 50.000) is corrected to Rp 100.000 and the cashier chooses Tempo. The till's dialog says 'Cara bayar: Tempo Rp 50.000'. The owner approves on the phone.
- **Expected:** The card and the confirmation name the method, as the till's dialog does. The comment in simpanKoreksi says 'the approver is told how the difference is paid (a debt, or cash in the drawer); another method is asked again'. That is true at the counter only.
- **Actual:** The card and the confirmation say only 'Kurang bayar Rp 50.000'. The owner cannot see that he approves a new debt. By reading, money back by Tunai (from the drawer) or by Transfer is just as unnamed.
- **Fix idea (untested):** Send the method in the request (for example rincian.selisih_metode) and show it beside 'Kurang bayar' / 'Uang kembali' on the card and in the confirmation. Older requests without it show no method.

### k7D-3 (S3): Koreksi and Batalkan: the recorded reason can differ from the reason the approver was shown, and a decided Koreksi approval is reused after the reason is changed

- **Where:** web/src/hal/Kasir.tsx:1102 (kirimKoreksi: `alasan: alasanKoreksi.trim()`, the page's box) and :1158 (the reuse test compares sidik, money back and method, not the reason); web/src/hal/Riwayat.tsx:238 (batalkan); web/src/komponen/Persetujuan.tsx (the reason is an editable copy, `alasanAwal`, never given back to the caller)
- **Scenario:** (a) The page's reason is 'salah qty'. In the dialog the cashier changes it to 'harga khusus pemilik' and asks; that is what the approver reads. (b) Batalkan the same way: 'salah harga' changed to 'pembeli batal'. (c) A Koreksi is approved with 'salah qty' and refused for stock. The cashier rewrites the reason on the page and presses Proses koreksi again.
- **Expected:** The reason recorded with the ended nota is the one that was approved, and another reason asks a new approval.
- **Actual:** (a) and (b): the page's old reason is sent. (c): no dialog opens and the old approval is sent with a reason nobody approved. By reading, _pakai_persetujuan (0440) does not compare the reason, so the database would accept it. The request row keeps its own reason, so the two can be compared later. Penyesuaian.tsx:208 sends its page's reason in the same way (read, not run).
- **Fix idea (untested):** Give the asked reason back with the approval (onDisetujui(id, alasan)) and send that one. Keep it in setujuKoreksi and compare it before reuse. Or make the reason read-only in the dialog when the caller supplies it.

### k7D-5 (S4): Approval dialog: after a lost answer to 'Minta persetujuan', correcting the reason leads only to 'Kunci permintaan sudah dipakai' until the dialog is closed

- **Where:** web/src/komponen/Persetujuan.tsx, minta(): `kunci` is renewed only after an ok answer, while the Alasan box stays editable
- **Scenario:** Batalkan: 'Minta persetujuan' reaches the database but its answer is lost ('Tidak ada koneksi'). The cashier adds a word to the reason and presses again.
- **Expected:** A way on inside the dialog: a new request, or the first one found again.
- **Actual:** Refused with KUNCI_SUDAH_DIPAKAI. By reading, every further press with the changed reason gives the same answer. Ways out: put the exact old reason back, or Batal and ask again. The first request stays on the owner's page. Older than the repair commits; nothing wrong is saved.
- **Fix idea (untested):** Take a new key when the reason has changed since the last send, or lock the reason while a request is in doubt.

## Opening load tool


### k7L-3 (S1): The new late-sheet stop leaves out an item that the first load sold out; following its advice loads that item again, with 0 on the shelf and no warning

- **Status:** Closed in words only (8e1d86c): the late-sheet stop and report say that items the first load sold out are in no list. Open: no per-item check.
- **Where:** tools/muat-saldo-awal.mjs:342-354 (sudah = items with an opening layer only) and :336 (the 'Barang tanpa lapisan saldo awal' warning runs only when --penjualan is given)
- **Scenario:** First load with the Toqoo reports: SAP-A 10, SAP-B 7, SAP-C 5, and all 5 SAP-C sold after the count, so SAP-C is not loaded ('Habis terjual'). The owner then adds sheet 'Hitung 2' (SAP-D 4) to the same workbook and runs it with stok_tambahan, without the Toqoo reports. The stop lists SAP-A and SAP-B. He takes exactly those rows out and loads again.
- **Expected:** The stop, or the second run, names SAP-C as an item of the first count, or at least prints a counted warning that an item sold out by an earlier load cannot be recognised.
- **Actual:** The stop says '2 barang ... (daftarnya di atas)' and names only SAP-A and SAP-B; the line 'Item yang sudah punya lapisan saldo awal' has the same gap. The second run ends with exit 0, 'Items of this file that already have opening stock: 0' and 'Result: OK', with SAP-C 5 in the books and 0 on the shelf. The tool's header admits the sold-out item only for a late sheet loaded with --penjualan, where it is listed.
- **Fix idea (untested):** Always print a fixed line when an earlier batch had rows: items of this file without an opening layer may have been sold out by that load; compare with 'Habis terjual' in the first report. Give it a public count. Better, store the sold-out codes with the batch (its catatan) and stop on them as for the others. Add to the stop's words that rows listed as 'Habis terjual' in the first report must go too.

### k7L-8 (S3): Following the 'two tables' stop (move the second table below the first) leads to a second stop that tells the owner to run the item import

- **Where:** tools/lib/saldo-awal.mjs:324 (the advice) and :524 (the sentence for a repeated heading row)
- **Scenario:** The owner moves the second table below the first with its heading row, so row 4 holds 'Kode barang', 'Nama barang', 'Qty', 'Jam' again.
- **Expected:** A repeated heading row is recognised, or the sentence says that it is a heading row to delete.
- **Actual:** Exit 1 with 'Hitung!4: Kode barang "Kode barang" tidak ada di database (jalankan impor barang dari berkas yang sama, lalu muat lagi)'. The import has nothing to do with it and cannot cure it.
- **Fix idea (untested):** When a row's code cell is itself a heading (judulKode), say 'baris ini judul tabel, hapus barisnya'. Add 'tanpa baris judulnya' to the advice.

### k7L-10 (S3): A total row with its word under Nama SKU, or a repeated heading row, in Laporan Penjualan stops with a sentence that names no way out

- **Where:** tools/lib/penjualan-hitung.mjs:130 (a total row is skipped only when Nama SKU is blank) and :146-148
- **Scenario:** (a) Last row: blank dates and invoice, 'TOTAL' under Nama SKU, a QTY. (b) The heading row again in the middle of the file. The real export's layout is settled in the spec and is not known to have either, so the likelihood is low.
- **Expected:** The row is skipped, or the sentence says that it is a total or heading row to delete.
- **Actual:** (a) 'Penjualan!3: Tgl Transaksi "" tidak terbaca sebagai tanggal'. (b) 'Penjualan!3: Tgl Transaksi "Tgl Transaksi" tidak terbaca sebagai tanggal'. Then 'Perbaiki berkas lalu jalankan lagi', while the guide tells the owner not to edit the export.
- **Fix idea (untested):** Skip a row whose dates and invoice are blank and whose name matches LABEL_TOTAL, and a row equal to the heading row. For other unreadable dates add what to do.

### k7L-11 (S3): Rows with a blank No Invoice are taken out although a return code on their nota cannot reach them

- **Where:** tools/lib/penjualan-hitung.mjs:156-159 and :286, :308 (the return code spreads only through the No Invoice)
- **Scenario:** No Invoice I-2 and Kode Retur RT-1 stand only on the first line of a returned nota (as merged cells give them). The second line has the same dates and SAP-A 4, but a blank No Invoice. The spec's settled export has No Invoice on each line, so the likelihood is low.
- **Expected:** The row without a No Invoice is listed: neither its nota nor a return can be told.
- **Actual:** Exit 0. Row 3 is listed as a return, row 4 is taken out: SAP-A 10 - 4 = 6, and nothing says that a sold line has no invoice number. The test only prints this result, it asserts nothing.
- **Fix idea (untested):** List a sales row from the first count day on that has a Nama SKU but no No Invoice, as a row without a Nama SKU already is.

## Item import


### k7M-1 (S1): A base unit (or Isi) corrected while a stock count is open, or before the opening load, turns the counted quantity into another quantity without any warning

- **Status:** Runbook rule only: from the start of counting until the load is done, no item import and no unit change. Open: a database guard on unit changes while a count is open.
- **Where:** db/migrations/0420_aksi_master.sql (impor_barang F check 'EXISTS mutasi_stok', about line 1071; simpan_barang about line 733) with db/migrations/0460_aksi_opname.sql:776 (sums baris_hitung.qty_dasar as stored at count time) and tools/lib/saldo-awal.mjs:756 (qty_hitung with the item's CURRENT satuan_dasar)
- **Scenario:** Item loaded with the wrong base unit dus (dus Isi 1), no stock movement yet. Somebody counts 10 dus in the opening count (jenis 'awal'). The owner notices the mistake and loads the file again: base pcs, pcs 1, dus 12, ticked on the page. This is exactly what the repair now allows. He then approves the count and loads the opening stock from it (--dari-opname). By hand: 10 x 12 = 120 pcs. The same happens when the base unit is corrected after the approval but before the load, and with an ordinary stock count of an item that has no movement yet (OP-C). Second form, same cause but not new: only the Isi of the counted unit is corrected, 12 -> 10 (OP-D). Then 120 pcs are booked for 10 dus of 10.
- **Expected:** 120 pcs. Otherwise the import (and the item form) refuses, or at least names, an item that has rows in an open count or in an opening count not yet loaded. Or the approval and the load recompute the quantity or stop.
- **Actual:** The import, the approval and the opening count's read all answer OK. The approval of the opening count has warnings []. The opening load's own reader gives 10.000 pcs, and loading that figure puts 10 pcs in stock. The review table (web/src/hal/OpnameTinjau.tsx:154-170) shows 'Dihitung 10' with no unit, so the owner cannot see it. For a stock count the only warning is BIAYA_TIDAK_DIKETAHUI, which is about cost. The SQL of e97fafd^ refused this correction with ATURAN_DILANGGAR (run in the same test), so for dus -> pcs/12 the repair opened the path. The guard only looks at mutasi_stok, which is empty all through an opening count. Limit: I called the tool's reader (bacaOpnameAwal) and muat_saldo_awal with its figure, not the whole command-line tool.
- **Fix idea (untested):** Treat a changed satuan_dasar, and a changed Isi of a counted unit, as refused with a row error while the item has baris_hitung rows in a count that is not cancelled and not yet approved or loaded (jenis 'awal' until the opening stock is loaded). Alternatively store the base unit and Isi with the count, and let setujui_opname and --dari-opname stop on a difference. Until then the owner's guide needs: correct units before the count starts, and recount an item whose unit was corrected.

### k7M-3 (S3): A file that takes a Toqoo ID away from another item says nothing before Muat; the move is told only after it is done

- **Where:** web/src/data/barang-impor.ts idToqooMenempel (skips every ID that another item of the file holds) and web/src/hal/BarangImpor.tsx (idPindah is built from the answers of loaded parts only)
- **Scenario:** X-1 has 901, X-2 has 900 stored. An older file with only X-1 and column C '901, 900' is picked, with the same Toqoo file. The page holds the catalogue with kodeToqoo, so it knows that 900 is on X-2.
- **Expected:** The preview lists 'ID 900 pindah dari X-2 ke X-1', as it does for changed prices, Isi and base units.
- **Actual:** The preview says only 'Nama Toqoo: 2 dari 2 ID Toqoo di berkas barang mendapat nama', X-2 is not named, no tick is asked and Muat is enabled. From then on sales of product 900 come off X-1's opening stock. The end report does list the move, so it is visible afterwards. The orchestrator's decision 3 (show moves as soon as a part is loaded) is carried out; it does not say that nothing is shown before the press.
- **Fix idea (untested):** Compare column C with katalog.kodeToqoo of all items (both stores) and list the IDs that will leave another item, in the block that already lists the IDs that stay.

### k7M-4 (S3): A second Toqoo file that gives a stored ID another name replaces the name, and neither the preview nor the end report says so

- **Where:** web/src/data/barang-impor.ts cocokkanToqoo / ringkasNamaToqoo (never compare the name to be sent with katalog.namaToqoo); db/migrations/0420_aksi_master.sql impor_barang section 5 (nama_toqoo is overwritten, no count or note in the laporan)
- **Scenario:** X-1 has ID 901 stored as 'Produk B'. The owner picks another (older or newer) Laporan Stok Aktual in which 901 is called 'Produk Z', and loads the same item file.
- **Expected:** The page lists the changed name, for example 'ID 901 (X-1): Produk B -> Produk Z', because the opening load takes sales out by exactly this name.
- **Actual:** The preview says 'Nama Toqoo: 1 dari 1 ID Toqoo di berkas barang mendapat nama.' The end says 'Barang baru 0, diubah 0, satuan baru 0, harga baru 0.' The stored name is now 'Produk Z'. By reading (not run): sales reported under 'Produk B' then no longer match X-1. The opening load lists unmatched sales, as the earlier checker's tests show.
- **Fix idea (untested):** Compare the name to be sent with the stored one where the catalogue lets the page pair names with IDs, and list the differences before Muat; or let the database count or note replaced names in laporan.

## Screen lock


### k7S-5 (S3): New: a tab that loads while the cashier opens the lock in another tab writes the lock back, so the till just opened with the password locks again

- **Where:** web/src/komponen/KunciLayar.tsx lines 66-70 (the mount's useLayoutEffect calls simpanTerkunci(uid) without looking again) and line 138 (which then reads back the tab's own write).
- **Scenario:** Tab 2 is reloading and reads the lock record while drawing. Before it commits, the cashier's password in tab 1 removes the lock. Tab 2 then writes `pos:terkunci` again. By reading, that write reaches tab 1 as a storage event and locks it. The other tab was simulated in jsdom at exactly that moment. In Chromium I measured the gap between read and write as 42 ms with the CPU slowed 6 times, but did not hit the race with two real tabs. LIKELIHOOD: very low, and typing the password once more opens it. Before 2af3c9e nothing was written at mount.
- **Expected:** The lock another tab has just opened with the password stays open.
- **Actual:** The lock is back on record and this tab is locked, although the password was typed after the lock it read.
- **Fix idea (untested):** In the layout effect, look once more before writing. If the tab opened locked because of a record that is now gone and a newer activity is on record, open instead of writing the lock.

### k7S-6 (S3): A sale answered under the lock takes the focus out of the password box, so the cashier's Enter is swallowed and must be pressed twice

- **Where:** web/src/hal/Cetak.tsx line 79 (`autoFocus` on Kembali does not look at the lock), together with KunciLayar `tahan` lines 160-161 (Enter outside the card is cancelled and only moves the focus).
- **Scenario:** A sale is on its way when the lock shows. The cashier types the whole password, the answer arrives and the print view opens behind the lock, then Enter is pressed. Nothing happens and no message shows; the second Enter opens the lock. No password character is lost, because letters go back to the box. By reading, not new in 2af3c9e.
- **Expected:** The password box keeps the focus while the lock shows, and one Enter opens.
- **Actual:** The focus is on the hidden button Kembali. The first Enter does nothing.
- **Fix idea (untested):** In Cetak, do not autofocus while `terkunci` (useLayarTerkunci is already there). Or have KunciLayar take the focus back on focusin outside the card.

### k7S-7 (S4): A password retyped while the wrong one is still being checked is cut in half when the refusal arrives

- **Where:** web/src/komponen/KunciLayar.tsx lines 194 and 210: kePassword() selects whatever is in the box at that moment, not only the refused text.
- **Scenario:** The cashier sends a wrong password, notices at once, clears the box and types the right one while the slow answer is still pending. The refusal selects the half already typed, and the rest replaces it, so the next try is refused too. The first press on Buka or Enter while waiting is off, so nothing worse happens. New in 2af3c9e: the selection was added there.
- **Expected:** Text typed after sending is kept.
- **Actual:** The box holds only the characters typed after the refusal.
- **Fix idea (untested):** Select only if the box still holds the text that was sent; otherwise only focus it.

## Readiness check and setup tools


### k7A-3 (S3): Practice: a member who was switched off in the app comes back as an active cashier at the SECOND atur_ulang, or when the tool's own retry advice is followed (k4A-7 is closed for one run only)

- **Where:** tools/pasang-awal.mjs:634-640 (aturUlang remembers `dimatikan` from the database only), :498-503 (tambahKasir), :548-549 (the advice after a failed listing)
- **Scenario:** (P2b) 'dua' is switched off in the app. atur_ulang leaves the account out and says so. A second atur_ulang is run, tambah_kasir not ticked. (P2) One atur_ulang where the listing fails after the emptying. The error says 'Run this again WITHOUT atur_ulang (tick tambah_kasir if the other accounts should be cashiers again)', and the owner does exactly that.
- **Expected:** The member stays out, or the run says that switched-off members come back. The first run promised that the only way in again is to delete the account and add it again.
- **Actual:** In both cases 'dua' is an active kasir of both stores, and the run ends well without a 'left out' line. The header and the workflow admit this only for a later run with tambah_kasir alone. They do not mention a second atur_ulang, and the advice text does not warn. Practice copy only.
- **Fix idea (untested):** When an account is left out because it was switched off in the app, also store the mark false on it (aturKlaim(uid, false)), so that every later step leaves it out. Do this before or right after the emptying, so a failed listing does not lose it.

### k7A-4 (S3): A one-member run that repaired an earlier member ends green although the typed person was not added, or has another role than chosen

- **Status:** Guide line only (runbook, release guide 8.2): never delete the sign-in account of someone who is still a member.
- **Where:** tools/pasang-awal.mjs:440-442 (returns before the name, role and waiting-account checks) and :725-728; the promise is in .github/workflows/siapkan-produksi.yml ('It ends well only when nothing more is needed ... Otherwise it ends with an error') and in the header at :38-39
- **Scenario:** (P7) A run that added 'Dodi' was cancelled before the right was set. The owner adds Siti's account and runs with 'Siti Uji', admin, both stores. (P8) 'Dodi' was saved as admin of both stores and the run was cut off. The owner notices the wrong choice and runs again with 'Dodi Uji', kasir, CV.
- **Expected:** An error, as in the same-name cases of k4A-5: in P7 a new account is waiting, and in P8 the role and stores differ from the choice.
- **Actual:** Both runs end with exit 0. P7: Siti is not added and one new account waits. P8: Dodi keeps admin of both stores, a higher role than the one chosen, and the text only says 'To add the next person, run this again'. The words do say that nobody was added, but the run is green. The tool header (:403-404) states the green end as intended for a repair, which contradicts :38-39 and the workflow text.
- **Fix idea (untested):** After a successful repair, do the same-name comparison and the waiting-account check. End with an error (fixed words, saying the repair was done) unless the repaired member has the typed name, role and stores and no new account waits.

### k7A-6 (S3): Practice: atur_ulang and anggota_nama in one run give the new person's account the role kasir in both stores instead of the chosen role and store

- **Where:** tools/pasang-awal.mjs:770 (kasir: ulang.kasirAda) with :498-513; .github/workflows/akun-pertama.yml header ('Leave tambah_kasir off then', nothing about atur_ulang) and its two steps
- **Scenario:** The practice copy has a cashier. The owner adds a new account in the console, ticks atur_ulang and fills in anggota_nama 'Kons Uji', role konsultan, store CV, with tambah_kasir off.
- **Expected:** The new account is left for the one-member step, or the combination is refused before anything is emptied.
- **Actual:** The first step makes the new account 'Kasir 2' of both stores. The second step ends with 'No new sign-in account found. Add it first in the Firebase console', which is the wrong cause: the account is there but was taken by the first step. The run is red, but the person can already sign in with a right nobody chose. Practice copy only.
- **Fix idea (untested):** In the bulk step after atur_ulang, take only accounts that carry the mark true or were members before the emptying, not brand-new ones. Or refuse atur_ulang together with anggota_nama in the 'Check the request' step.

### k7A-10 (S4): Practice: the bulk cashier step can give two people the same name

- **Where:** tools/pasang-awal.mjs:506-511 (the next number is the COUNT of names 'Kasir <n>', not the highest number, and it is not compared with existing names)
- **Scenario:** One member was added by name as 'Kasir 2'. Then tambah_kasir is run with one new account.
- **Expected:** A name that is not taken yet: the header says two people need names that tell them apart.
- **Actual:** Two users are called 'Kasir 2', so notas and approvals of the two cannot be told apart by name on the practice copy.
- **Fix idea (untested):** Take the next number above the highest existing one, and skip a name whose kerangkaNama is taken.

## Replay tool and two-cashier page


### k7T-1 (S2): Replay tool: the whole period on the sheet twice still ends 'all COCOK' when the second copy writes a cell another way (dates as text)

- **Where:** tools/lib/putar-ulang.mjs, bacaNotaToqoo: `kunci` is built from teks(raw cell) for qty, tgl input, tgl transaksi, harga, gross and diskon; it feeds barisBerulang
- **Scenario:** Two weeks (12 days), one nota per day: 3 x 25.000 + 2 x 40.500 = 156.000, fee 10.000, total 166.000. The same 12 notas follow again on the same sheet, with Tgl Input and Tgl Transaksi as text ('2026-11-30 11:00:00') instead of Excel dates. This happens when one of the two exports went through another program. A price written as text '1.000' in the second copy gives the same miss (checked by reading the file only, zz-k7T-baca).
- **Expected:** The run stops as for an exact paste (k3S-2): 'NOT passed: 12 nota(s) are in the file more than once'. The tool already reads both copies as the same dates, prices and quantities.
- **Actual:** Exit 0, 'all COCOK'. Every nota is saved with double lines: subtotal 312.000 and an invented discount of 156.000. The practice stock falls twice. The only trace is the line 'listed, diskon tidak konsisten: 12'. The owner is told not to paste, but this check exists for the case where it happens anyway.
- **Fix idea (untested):** Build the line key from the parsed values (trx.hari, input.us, qty in thousandths, rupiah), and use the raw text only for a cell that cannot be parsed. bacaPenjualan already does this for the dates (`tampil`) in its own notaBerulang.

### k7T-2 (S2): Replay tool: the derived discount hides any shortfall on any number of notas; 12 of 12 notas with an unexplained gap still end 'all COCOK', exit 0, and the last line does not say so

- **Where:** tools/lib/putar-ulang.mjs: petakanNota (`diskon = sum of gross + ongkir - total`, DAFTAR.diskon), statusHari (no limit on it), the last line `l.putusan`
- **Scenario:** Two weeks, one nota a day: 3 x 25.000 = 75.000, Total Price/Inv 40.000, every discount column 0. So Toqoo's total is Rp 35.000 below its own lines on every nota and nothing in the file explains it.
- **Expected:** Deriving the discount and listing the nota is decision 155. But the spec measured this at 6.8% of invoices, mostly a Grand Diskon that Toqoo shows and did not take off. A share far above that means the lines are wrong (doubled, misread, lowered totals), so the day should not be COCOK. At the least the last line should say on how many notas the total agrees only because the tool made up the discount.
- **Actual:** Every day COCOK and exit 0. For these notas the comparison cannot fail: the discount is chosen so that the total comes out. Mapping skips have a limit (10%) and so do returns (20%); this one has none. It is also why k7T-1 and k7T-4 stay hidden. The count is on the terminal, in one line above the verdict and without a warning.
- **Fix idea (untested):** Add a limit like BATAS_LEWATI. Count only notas whose gap is NOT a Grand Diskon that Toqoo shows but did not take off, because the measurement explains those. Above the limit the day gets its own status. In any case add to the last line: 'N of them only with a derived discount'.

### k7T-3 (S2): Replay tool: a sold line without No Invoice and Nama SKU is still dropped in silence when its date is filled but unreadable, or when only its Total Price/Inv is filled

- **Where:** tools/lib/putar-ulang.mjs, bacaNotaToqoo: `if (!invoice) { if (trx.ok && [harga, qty, gross] ...) ...; continue; }`
- **Scenario:** (a) Next to 12 good days there is a row with Tgl Input, Tgl Transaksi '1 Des 2026' as text, Harga Jual 5.000, QTY 2, Gross and Total 10.000, and no invoice or name. (b) The same row with a readable date, but only Total Price/Inv 10.000 filled.
- **Expected:** The run stops with a problem line. Decision 4 lets a row 'without a readable date (a total row)' pass, but a total row has an EMPTY date (or the word Total). Here the date cell is filled and Tgl Input is a real time. A row that has a name or an invoice and the same bad date does stop the run.
- **Actual:** (a) Exit 0, '12 of 12 notas compared, all COCOK; 0 not compared'. Rp 10.000 is named neither on the terminal nor in the report. (b) --coba says 'Ready for the real run: 12 of 12 notas to replay; 0 left out'. This is what is left of k3S-4. It needs an odd row, so I expect it to be rare.
- **Fix idea (untested):** Allow a row without invoice and name only when both date cells are empty or hold a total label. Otherwise any filled price, quantity, gross or total makes it a problem line. bacaPenjualan already returns such rows in `tanpaNama` when QTY is filled.

### k7T-4 (S3): Replay tool: two different notas that share one invoice number and one total are merged into one and called COCOK

- **Where:** tools/lib/putar-ulang.mjs, bacaNotaToqoo: grouping by No Invoice only; the export's columns Cabang and Merchant are never looked at, and different Tgl Input values within one invoice are not reported
- **Scenario:** No Invoice TQ-Y1 is used at 10:00 in 'Cabang Satu' (1 x 6.000) and at 12:00 in 'Cabang Dua' (2 x 3.000), both total 6.000 on 30 Nov.
- **Expected:** Two notas, or a stop or a listing: one invoice number with two branches or two input times.
- **Actual:** One nota with both lines, an invented discount of 6.000 and total 6.000. The tool says '1 of 1 notas compared, all COCOK; 0 not compared', and Rp 6.000 of sales is mentioned nowhere. With different totals it would be skipped as '/Inv tidak sama', which is counted. I do not know whether Toqoo numbers per branch, or whether the real export holds more than one branch.
- **Fix idea (untested):** Treat different Cabang or Merchant values within one No Invoice as a mapping skip (or a stop), and print how many different branches the file holds. First look at the real export: one branch and one numbering makes this moot.

### k7T-5 (S3): Replay tool: notas of the file that fall outside --dari/--sampai are never counted, so '0 not compared' is said while most of the file was left out

- **Where:** tools/lib/putar-ulang.mjs, putarUlang: `dipilih = nota.filter(...)`; y in the last line is dipilih.length, and nota.length is never printed
- **Scenario:** An export whose day and month were swapped by a spreadsheet: 1 Dec is stored as 12 Jan, and so on. The run is given --dari 2026-11-30 --sampai 2026-12-12. The file holds 12 notas and 10 of them now lie outside the chosen days.
- **Expected:** One line such as '10 notas of the file are outside the chosen days', on the terminal and in the report.
- **Actual:** '2 of 2 notas compared, all COCOK; 0 not compared', exit 0. The two existing warnings (11 chosen days without a nota, fewer than 12 days) do show that something is missing, so a careful owner is warned. But they suggest a closed shop or a short export, not that the notas are in the file. When only a few notas are misdated, nothing says so.
- **Fix idea (untested):** Print and report nota.length - dipilih.length with the first and last of those dates whenever it is above 0.

### k7T-6 (S3): Replay tool: the file's own total row is ignored even when it disagrees with the notas, so a filtered or cut file is not noticed

- **Where:** tools/lib/putar-ulang.mjs, bacaNotaToqoo: a row without No Invoice, Nama SKU and Tgl Transaksi, or labelled LABEL_TOTAL, is skipped without reading its amount
- **Scenario:** 12 notas of 1.000 each (12.000), then a row 'Total' with Total Price/Inv 512.000. Rows were deleted or lost after the export was made.
- **Expected:** The tool compares the total row with the sum of the invoices it read, or says that the file has a total row it did not use. It is the only figure in the file that could reveal missing notas.
- **Actual:** Exit 0, '12 of 12 notas compared, all COCOK', and no mention of the total row on the terminal or in the report. I have not seen the real export, so I do not know whether Toqoo writes such a row. If it does not, the owner needs another control figure: the sum shown on Toqoo's own screen for the same period.
- **Fix idea (untested):** When a total row holds a number under Total Price/Inv, compare it with the sum once per invoice (and with the sum per line, since /Inv repeats) and warn when neither fits. Without such a row, put the sum of all notas of the period in the report so the owner can hold it against Toqoo's screen.

### k7T-7 (S4): Replay tool: a stock report with a second filled sheet is refused without the reason on the terminal

- **Where:** tools/lib/putar-ulang.mjs, bacaBerkas ('cannot be read as Toqoo's ...'), since bacaStokToqoo now stops for any other sheet with content
- **Scenario:** --stok-toqoo is a valid Laporan Stok Aktual with a second sheet 'Catatan' that holds one word.
- **Expected:** A fixed sentence as for Laporan Penjualan: another sheet with content, export again as one file with one sheet.
- **Actual:** 'the file given with --stok-toqoo cannot be read as Toqoo's Laporan Stok Aktual'. By reading, the reason is only in the --laporan file (I ran it without one), so the owner may think the wrong file was given. Nothing is replayed, so nothing goes wrong.
- **Fix idea (untested):** Count the other filled sheets of the stock report in this tool too and print the same kind of sentence.

## Narrow check 6: till and approvals (side effects of fd932be)


### n1K-1 (S3): After a too-early press, the senior who walks to the till can no longer type a PIN: no approval dialog opens again for a Koreksi or a tempo sale until the 30 minutes are over

- **Status:** Guide line (cashier guide section 6): retype the discount or choose the customer again to get the approval button back; for a Koreksi the approver decides from the phone.
- **Where:** web/src/hal/Kasir.tsx:1131-1133 (Koreksi keeps setujuKoreksi, so simpanKoreksi resends at once) and :1274 (lepasPersetujuan keeps the id, so the 'perlu persetujuan' button stays hidden)
- **Scenario:** Koreksi: Proses koreksi, Minta persetujuan, 'Sudah disetujui dari ponsel' pressed before anyone decided. The save is refused with PERSETUJUAN_BELUM_DIPUTUSKAN. The senior comes to the counter to type a PIN and the cashier presses Proses koreksi again. Tempo sale: the same early press, then Tunai and back to Tempo to get the button back.
- **Expected:** A way to open the PIN box again at the till, as before the diff. There the next Proses koreksi opened the Persetujuan dialog, and the tempo button returned.
- **Actual:** Proses koreksi resends the same undecided request and gives the same refusal; no dialog opens. For tempo, no 'Tempo: perlu persetujuan' button appears. Remaining ways out: the approver decides from the Persetujuan page signed in as himself, the 30 minutes run out, or (from reading, and from the worker's report) Batal koreksi, which loses the typed Koreksi, or choosing the customer again for tempo. For a discount, retyping the amount works.
- **Fix idea (untested):** While the kept request is undecided, offer a small 'Minta persetujuan lagi / ketik PIN' button beside the 'belum memutuskan' text. It drops the kept id (or reopens the dialog on the same request).

### n1K-2 (S3): When the cart grows while a request is undecided, the till says to wait for a decision that can never be used

- **Status:** Same guide line as n1K-1.
- **Where:** web/src/hal/Kasir.tsx:1274 (lepasPersetujuan); lines can still be added while persetujuanDiskonId is kept
- **Scenario:** HPL-0001 185.000 with discount 40.000; request sent and pressed too early; Proses is refused as undecided. The customer adds another sheet (total 330.000). Proses: 'Penyetuju belum memutuskan. Tunggu keputusannya, lalu tekan Proses lagi.' The owner approves. Proses again.
- **Expected:** A cart whose total rose above the approved value asks for a new approval at once, as before the diff: the first refusal dropped the id, the button returned and the new request carried the new total.
- **Actual:** The cashier waits for the owner's decision. The approved request is then refused with PERSETUJUAN_TIDAK_COCOK and he has to ask a second time. No wrong amount is saved.
- **Fix idea (untested):** Remember the total the request was made for. On BELUM_DIPUTUSKAN with a higher total now, drop the id as before instead of saying 'Tunggu'.

### n1K-3 (S3): The cart keeps showing the green text 'Diskon disetujui' beside 'Penyetuju belum memutuskan'

- **Status:** Guide line (cashier guide section 6): the yellow message counts, not the green label.
- **Where:** web/src/hal/Kasir.tsx:2246 (label shown for any persetujuanDiskonId) together with :1274; by reading, the two-store labels at :2271 and :2278 do the same
- **Scenario:** Discount above the free limit, 'Sudah disetujui dari ponsel' pressed too early, Proses refused with PERSETUJUAN_BELUM_DIPUTUSKAN.
- **Expected:** The screen does not call an approval given that the database has just said is undecided.
- **Actual:** 'Diskon disetujui' stays on the cart, contradicting the yellow message. The cashier could tell the customer the discount is granted. The repair's own test asserts this label as correct. The database still refuses the save, so no money goes wrong.
- **Fix idea (untested):** After a BELUM_DIPUTUSKAN refusal show 'Diskon: menunggu persetujuan' for that id. The PIN button of n1K-1 could sit in the same place.

### n1K-4 (S3): The new Koreksi texts say 'nota lama tetap berlaku' also when the old nota was cancelled or replaced meanwhile

- **Where:** web/src/hal/Kasir.tsx:1747 (kirimPulih) and :2424 (block text after Periksa found nothing)
- **Scenario:** A Koreksi is in doubt and the page is reloaded. Meanwhile the old nota is ended on another device (Batalkan, or a senior's own Koreksi). The cashier presses Kirim ulang (refused with NOTA_SUDAH_BERAKHIR), or Periksa (nothing found).
- **Expected:** For NOTA_SUDAH_BERAKHIR: the old nota was already replaced or cancelled, look in Riwayat. After Periksa: no claim about the old nota that was not checked.
- **Actual:** 'Koreksi tadi ditolak, jadi belum tersimpan. Nota lama tetap berlaku. Ulangi koreksinya dari Riwayat.' stands directly beside 'Nota sudah diganti atau dibatalkan'. After Periksa, 'Koreksi itu belum tersimpan; nota lama tetap berlaku.' stands alone. No money is affected.
- **Fix idea (untested):** For j.kode NOTA_SUDAH_BERAKHIR use another ending, e.g. 'Nota lama sudah diganti atau dibatalkan. Lihat Riwayat.' In the Periksa text leave out 'nota lama tetap berlaku' or say 'lihat nota lamanya di Riwayat'.

## Narrow check 6: opening load


### n1L-2 (S3): The new unit rules stop some honest files, and the sentence about the heading is then untrue

- **Status:** Partly closed in 61e57ec: the sentence is true for both cases and "Qty (satuan terkecil)" is read. Open: a row counted 0 with another unit, and the Satuan cells "btg." and "-", still stop (loud, with the way out).
- **Where:** tools/lib/saldo-awal.mjs:339-342 (Qty heading) and :567-571 (Satuan cell)
- **Scenario:** Files where every quantity is already in base units: (1) heading "Qty (hasil hitung)", "Qty (satuan terkecil)" (docs/release-guide.md says "quantity in the smallest unit"), "Qty (base unit)", or "Qty (batang)" on a file of batang items only; (2) a row counted 0 with Satuan "dus" (0 dus is 0 batang); (3) a Satuan cell "btg." (short form with a dot) or "-" (meaning blank).
- **Expected:** The file loads as before the diff, or at least the sentence fits the cause: "hasil hitung" is not a unit, and a row of 0 has no quantity to convert.
- **Actual:** Exit 1 where the old tool gave exit 0 with the right stock (10 - 2 = 8). For (1) the report says the heading names a unit ("menyebut satuan") and that the numbers must be changed ("ubah angkanya"), though they are right; an owner who follows that literally would spoil correct figures. The stop is loud, nothing is loaded, and renaming the heading to Qty or emptying the Satuan cell works.
- **Fix idea (untested):** No code change needed before the freeze: tell the owner that the heading is exactly `Qty` and that the Satuan cell stays empty or holds the base unit. If the code is touched anyway: skip the Satuan check when Qty is 0, and word the heading sentence as "bila angkanya sudah dalam satuan dasar, cukup ganti judul menjadi Qty".

## Narrow check 6: item import


### n1M-1 (S3): The page tells the owner to add unit rows for an item whose base unit can never change (stock movements, or a linked twin); when he follows that, the whole part is refused for the real reason

- **Status:** Guide line (runbook step 28).
- **Where:** web/src/data/barang-impor.ts cekBarang, the new whole-item rule '// [rev 3.56] k7M-2' (about line 487). It does not look at stokDasar or kembaranId of the catalogue rows.
- **Scenario:** M-1 is stored with base dus and has stock movements (or T-1 is linked to a twin). The file has Satuan dasar pcs and only the pcs row. The page leaves the item out with the new reason. The owner adds the row dus Isi 12, as told, and loads again. The page then finds nothing wrong and sends the item together with the others in the part.
- **Expected:** The page gives the real reason, as the database does and as the new SQL branch deliberately leaves to it (SATUAN_DASAR_TERKUNCI or KEMBARAN_TIDAK_VALID). At the least, it should not promise that extra unit rows will help.
- **Actual:** First try: 'Satuan dasar berubah: semua satuan yang tersimpan (dus) harus ada dan benar di lembar Satuan & Harga'. Second try, with the advice followed: the page reports no problem, then the database refuses the part with 'Satuan dasar tidak bisa diubah, sudah ada mutasi stok' (linked item: 'barang berkembaran; lepas kembaran dulu'). The good item N-10 in the same part is refused with it. Nothing wrong is saved, and the refusal is loud.
- **Fix idea (untested):** In the new rule, when the catalogue row has kembaranId or stokDasar other than 0, give the lock as the reason ('Satuan dasar tidak bisa diubah: sudah ada mutasi stok / barang berkembaran'). An item with movements but stock 0 cannot be recognised on the device; there the database's words remain. Can wait until after the freeze.

### n1M-2 (S4): Fake backend gives a second F error on a row whose base unit is already refused; the database gives one

- **Where:** web/src/data/palsu-barang.ts impor(), the new 'else if (kurang.length && ...)' line (about line 397)
- **Scenario:** Fake backend, an item with stock (HPL-0001). The file sets another Satuan dasar and has no row for the stored unit.
- **Expected:** One error, Barang:2:F:SATUAN_DASAR_TERKUNCI, as _aksi_impor_barang answers. Its new ELSIF is skipped when column F of the row is refused already.
- **Actual:** Two errors on the same cell: SATUAN_DASAR_TERKUNCI and BARIS_TIDAK_VALID. Only a direct call to the fake shows it, because the page now leaves such an item out before sending. The real database is not affected.
- **Fix idea (untested):** Add the same condition as the SQL: !galat.some((x) => x.lembar === 'Barang' && x.baris === p.baris && x.kolom === 'F').

## Narrow check 6: phone count clock guard


### n1O-1 (S3): The waiting time of the answer counts as a clock error, so a phone that is only 50-119 s fast (inside the promised 2 minutes) can get the red box on a slow connection

- **Where:** web/src/data/hitung.ts, ukurBedaJam (`server - tiba`) used by pesanJamSalah (`Math.abs(beda) <= UKUR_JAM_MAKS_MS`)
- **Scenario:** A phone is 90 s fast and the answer arrives 35 s after the server stamped its time; or the phone is 60 s fast and the answer takes 65 s. The box appears when (seconds fast) + (seconds between the server's stamp and the arrival) is more than 120. Only the way back counts: the server stamps last, so upload, cold start and database time do not. The Firebase callable gives up after 70 s, so in practice the phone must be more than about 50 s fast. A phone whose clock is right never gets the box: 5, 60, 119 and 120 s were all clean. A phone that is 90 or 119 s SLOW with an answer of up to 119 s is not blocked either.
- **Expected:** Work order point 5: a phone within +-2 minutes sees no change at all.
- **Actual:** Red box 'berbeda sekitar 2 menit' and every quantity box disabled. Nothing is lost, and the advice in the box works: set the clock to automatic, reload, and the box is gone. Rare, loud and fixed by the user.
- **Fix idea (untested):** Can wait until after the opening. The true offset lies between server - tiba and server - dikirim. Show the box only when that whole range is beyond 2 minutes: for a fast phone test server - dikirim < -120000, for a slow phone keep server - tiba > 120000.

### n1O-2 (S3): With the box up, one unreadable quantity typed earlier blocks the send of ALL counts and cannot be corrected or emptied in the list, while the page says 'Kembali dan perbaiki dulu'

- **Status:** Guide line (count guide section 4): set the clock and reload first, then correct and send.
- **Where:** web/src/hal/Hitung.tsx, BarisBarang (`disabled={terkunci}` on KotakQty and the unit choice) together with the summary's `salahSemua.length > 0`; the same for the button 'Perbaiki hitungan' after a refused send
- **Scenario:** On a right clock '7a' is typed for one item and 2 for another. The page is loaded again on a phone that is 60 minutes slow. 'Periksa dan kirim' shows 'Ada 1 isian yang belum benar. Kembali dan perbaiki dulu.' and 'Kirim hitungan' is disabled. 'Kembali' leads to a list where every box is disabled. After a refused send, 'Perbaiki hitungan' leads to the same locked list. A readable but wrong number (70 for 7) can still be sent but not corrected.
- **Expected:** What was typed before can be sent while the box is up, or the page does not tell the counter to correct something it does not let them correct.
- **Actual:** Neither sending nor correcting works in the list until the clock is set and the page is loaded again. The red box is on both screens and says exactly that. After it, correcting and sending worked and the times were right: [['2', 6], ['7', 22]]. Nothing is lost. The Chat can also replace the number, but the guide says not to use it then.
- **Fix idea (untested):** No change needed for the opening, because the box names the way out. Later, emptying a box (which stamps no count) could stay allowed while the box is up.

## Narrow check 6: screen lock (remainders)


### n1S-1 (S3): Remainder of k7S-2: the 700 ms counts from the waking press to the click, so a slow double click (or a long hold) on Keluar still signs the cashier out

- **Where:** web/src/komponen/KunciLayar.tsx: matikanKlik (70-73) starts the timer at the waking pointerdown. klik (187-191) looks only at whether that timer still runs when the click arrives, not at when the click's own press began.
- **Scenario:** The till slept past the idle minutes and no timer has run yet. The first action is a mouse double click at the spot where the lock then draws Keluar. Timing: first press 120 ms, gap 370 ms, second press held 260 ms. The two presses start about 0.5 s apart, around the usual double-click limit of a PC, and the last click arrives 763 ms after the first press. The same happens when the first press is held 1000 ms and clicked again 100 ms later, and with one touch held 800 ms or longer. LIKELIHOOD: very low. The till must be asleep with no timer tick yet, the hand slow, and the pointer exactly on Keluar. The outcome is the one k7S-2 rated S2 (signed out, cart lost); I rate it S3 because fast and normal clicks are now held. CAVEAT for touch: the emulation makes a click after any hold time and never a long press. A real Chrome probably turns such a hold into a long press without a click, so only the mouse case should be taken as proven.
- **Expected:** No click whose press began before the lock showed, or within the dead time after it, presses a button of the card.
- **Actual:** A click from a press that began inside the 700 ms but was released after it presses Keluar (signed out), or Buka ('Isi sandi', harmless).
- **Fix idea (untested):** Judge by the press, not by the arrival of the click. Hold a pointer click unless a pointerdown was seen while the lock shows and after the dead time ended.

### n1S-2 (S3): Remainder of k7S-2: when the page's focus event shows the lock just before the same press arrives, no dead time starts and the click presses Keluar

- **Where:** web/src/komponen/KunciLayar.tsx: matikanKlik is called only in gerak (120), on pointerdown or touchstart. kembali (127, for focus, pageshow and visibilitychange) and the 5-second timer (132) show the lock without it.
- **Scenario:** The PC slept while another window had the focus, and on waking the first action is a click on the POS window, before the 5-second timer ticks. By my knowledge of browsers (not checked here) the window gets its focus event first and the press after it. The focus event draws the lock, then the press and click of that same hand movement land on Keluar. The cashier is signed out, and the cart goes as in k7S-2. LIKELIHOOD: very low. An ordinary idle window is locked by the timer long before anyone clicks.
- **Expected:** The click that brings a slept till back presses no button of the card, whichever event drew the lock.
- **Actual:** With a focus event dispatched by script and a real Chromium mouse click directly after it, the cashier is signed out. Marked suspected because the order focus-then-press was made by the script, not by a real window activation. The repair's own test states that a lock by the timer or from another tab takes a click at once; neither the test nor the commit message mentions the focus and visibility path.
- **Fix idea (untested):** Start the same dead time in kembali when periksa() returns true. It costs at most one extra click, and the keyboard stays free.

### n1S-3 (S3): Remainder of k7S-1: the answer to a password sent on an old lock still acts on the next lock (stale message; in theory it opens it)

- **Where:** web/src/komponen/KunciLayar.tsx: buka (239-251) applies its answer without checking that it still belongs to the lock it was sent from. The clearing effect (214) runs once, when the lock opens, so a later setPesan stays until the next lock.
- **Scenario:** Two tabs of one user are locked. (A) A wrong password is sent in tab 1 on a slow connection and tab 2 opens the lock. The refusal then reaches tab 1, which is already open. At the next lock tab 1 shows 'Email atau sandi salah' although nothing was typed. This is reachable but only confusing. (B) The same with the right password, where the yes arrives after the till has locked again: the new lock opens with an empty box. B is close to theoretical: I found no lock button in web/src, so the till locks again only after at least 1 idle minute (5 by default), and the sign-in check would have to stay unanswered that long. B is why this is S3 and not S4.
- **Expected:** Every lock starts without a message, and only a password typed on this lock opens it (the expected behaviour in k7S-1).
- **Actual:** A: the old refusal stands on the next lock. B: the next lock disappears when the old answer arrives.
- **Fix idea (untested):** Keep a lock number in a ref that goes up whenever the lock opens. In buka, remember it before the await and ignore the answer (apart from setSibuk(false)) when it has changed.

## Narrow check 6: readiness check and setup tool


### n1A-2 (S3): Practice copy only: after an atur_ulang that is cut after the emptying, the new words 'Run this again with the same choices' lead to a green run without the cashiers

- **Status:** Guide line (release guide 8.2).
- **Where:** tools/pasang-awal.mjs:128-132 (pesanTakTerduga) against :574 and :601, where the tool's own messages for the same moment say 'Run this again WITHOUT atur_ulang (tick tambah_kasir ...)'
- **Scenario:** Practice copy with the owner and one cashier. --atur-ulang runs, the emptying is committed and printed, and the database session is ended while the tool waits for the second listing of the accounts. The owner follows the printed words and runs again with the same choices (atur_ulang ticked, KOSONGKAN typed, tambah_kasir off).
- **Expected:** The advice the tool already gives for this moment: run again without atur_ulang and with tambah_kasir ticked. An uncut atur_ulang makes the cashier again (control B4c passes).
- **Actual:** The second run empties the copy again. It finds no cashiers to remember, because the first run removed them, so kasirAda is false. It ends with exit 0 and does not mention cashiers. The cashier has no membership in either store any more. A later run with tambah_kasir repairs it. Production has no atur_ulang; there and with tambah-anggota 'the same choices' is right.
- **Fix idea (untested):** When --atur-ulang is among the arguments, print the existing advice instead: if the line 'emptied' was printed above, run again WITHOUT atur_ulang, and tick tambah_kasir if the other accounts should be cashiers again.

### n1A-3 (S4): The new BELUM text says the second store blocks selling below zero also when it does not, beside the row that says so

- **Where:** tools/lib/siap.mjs:185-189 (the condition does not look at f.stok_minus, the text claims it)
- **Scenario:** Second store: a stock batch with rows, no active item with opening stock, and Stok minus still on Peringatan.
- **Expected:** The text claims the block only when f.stok_minus is 'blokir', or says 'must block'.
- **Actual:** Two rows of one report contradict each other. The BELUM itself is right and each row names a real thing to correct, so this is wording only.
- **Fix idea (untested):** Word it without the claim, for example 'the second store must not sell below zero, so nothing could be sold'.

## Re-check of the narrow check's own fixes: opening load


### n2L-2 (S1): A pasted copy whose money cells hold another value (10.000 turned into 10, or left blank) is taken out twice, and nothing in the report says so

- **Status:** Half closed: a copy pasted without some or all of its money cells is a copy again (c169f82, then the per-column rule that followed re-check 8, findings n3L-1 and n3L-2). Open, and said in the release guide (6.6, reading the report): a copy whose amounts came out as other readable numbers (10.000 turned into 10) is taken for another price. The reviewer's smallest step is the next one to build: count and list rows that are the same in everything read but differ in money.
- **Where:** tools/lib/penjualan-hitung.mjs:106-109 and :162-163
- **Scenario:** Same three notas and hand example as n2L-1. (a) The text "10.000" is pasted into an Excel with English number settings, which would store the number 10, so the copy holds 10 beside 10000. (b) The copy was pasted without its money columns, so its cells are blank and count as 0. Likelihood is low to moderate for (a) if a PC uses English number settings (I fed the number 10 directly and did not run Excel), and low for (b).
- **Expected:** A stop, or the rows listed as NOT taken out, as at 8e1d86c^. At the least, a line saying that the same nota, time, item and quantity appears twice with other money.
- **Actual:** Exit 0, Result: OK. SAP-A is loaded as 10 - 6 = 4 instead of 7. The report says "Baris penjualan yang tidak dikurangi dan perlu diperiksa: tidak ada".
- **Fix idea (untested):** Smallest step without new stops: count and list lines that match in everything read but differ in money, as a warning in the report and a number in the public log. The owner can then tell two prices from a paste. A stronger signal, not tried: a nota whose rows stand in two separate blocks of the file points to a paste, while one item at two prices stands inside one block.

### n3L-3 (S3): An honest nota with one item on two lines, the same in everything read, is taken for one line twice when the only amount that differs stands beside an empty cell

- **Status:** Known limit of the rule as built, not found by a reviewer: it follows from "a money column counts only when every such line has a filled cell in it that is read", and the reader's own test asserts it. Chosen on purpose: the other reading (an empty cell is the amount 0) lets a copy that was pasted without some of its amount columns be taken out twice without a word (n3L-1).
- **Where:** tools/lib/penjualan-hitung.mjs, bacaPenjualan (the map `diam` and the line key built from it)
- **Scenario:** One nota sells the same item twice with the same quantity, dates and time. Harga Jual and Gross Price are equal on both lines; one line has Total Diskon/SKU 500 and the other an empty discount cell. Whether Toqoo writes an empty cell or 0 for "no discount" is not known: no real Laporan Penjualan has been seen yet.
- **Expected:** Two sales lines.
- **Actual:** The two rows are listed as "ada 2 kali di Laporan Penjualan, sama persis" and are not taken out (the item is loaded higher, and the report says so); three such notas from the first count day on stop the load, and the advice to export again does not help.
- **Way out:** type 0 into the empty amount cells of those rows and load again.
- **Wider shape, reproduced by the last re-check (n4L-1, S3, on 5bbf751):** the column is left out for the whole group of lines that are equal in what is read, so one line with an empty or unread discount cell also hides a discount that two OTHER lines of the group both have. One item on three lines of a nota with amounts (10000, 10000, 500), (10000, 10000, 1000) and (8000, 8000, empty): the first two are listed as the same line twice and only the third is taken out (20 counted, 3 sold: 19 loaded where 17 is right, and the report names the rows); three such notas stop the load. The same way out works. A fix would compare the lines pair by pair (a row is a repeat only when another row agrees with it in every column both have filled and read); the count per row and the whole-nota multiple then need their own rule.
- **Fix idea:** once a real export has been seen, decide per column whether empty means 0 there; or the block signal of n2L-2 (rows of a nota standing in two separate blocks of the file point to a paste).

## Re-check of the narrow check's own fixes: readiness check


### n2A-1 (S4): A paid test tempo nota replaced by Koreksi on 3 Jan itself leaves no row at all, although the test money stays in the books and pays part of an active nota

- **Status:** Left as built: narrow (needs a Koreksi of a paid test nota on or after the first selling day, where Batalkan is the advised way), and the verdict line is the same with and without the change.
- **Where:** tools/lib/siap.mjs:112-115 (pelunasan_dini query and its comment); the row text is at line 260
- **Scenario:** 1 Jan: CV test tempo nota of 30,000, then terima_pembayaran_tempo 30,000 by transfer. 3 Jan 10:00 WIB: koreksi_nota to 2 units (60,000), with the difference on tempo. Then the check runs with hariIni 2027-01-03. The old nota gets nota_akhir, so its payment is no longer counted. The replacement is dated 3 Jan, so nota_uji does not count it either. The 30,000 was carried over as a 'pindahan' row. This is narrow: it needs a Koreksi instead of the advised Batalkan, on or after 3 Jan, while the check had said BELUM (nota_uji) until then.
- **Expected:** Some row still mentions the payment of 1 Jan, as at the parent commit, because the money was not given back and still lowers what the active replacement owes.
- **Actual:** The verdict is SIAP and the row says 'No debt payment is dated before the first selling day'. The books keep +30,000 from 1 Jan, and nota CV-270101-001-K (dated 3 Jan, total 60,000) shows 30,000 already paid by 'pindahan'.
- **Fix idea (untested):** Leaving it as built is defensible. If it is closed, leave out only payments of cancelled notas (k.jenis = 'dibatalkan') plus those whose replacement chain ended in a cancellation. Leaving out only 'dibatalkan' would bring the false reminder back for a nota that was replaced and then cancelled (case B).


## Older open points (from the checks before 5b)

One line each; the full findings were not kept. Where a guide line or a test names the behaviour, start there.

- **Structural fix for a sale in doubt:** a database action that burns an idempotency key, so "Masukkan dari awal" can never be followed by the first request landing late. Today the till guards this on the device (doubt record, four tries, Periksa). The largest single item of this list.
- **Till, a sale whose outcome is unknown:** after three sends in a row whose answers are lost (the first cart, a changed cart, the changed cart refused), the record of the first sale goes although its request could still land; left open on purpose in commit 4864025 (`kirimTercatat` in `web/src/hal/Kasir.tsx` drops the record when the refused request equals the one recorded). The "burn the key" action closes it.
- **Schema lane:** the points of the first review that need a schema change (kept for one migration after the opening).
- **Refund "as paid" (`sesuai_bayar`):** a cancelled nota paid by several methods is refunded by one chosen method only.
- **Koreksi:** the payment comparison of a Koreksi left out in K9; a second press while the first answer is under way (H11-1, H11-2); the re-press points of the approval dialog.
- **Approval for a tempo sale:** once attached, the save does not judge terms, overdue debt and limit again within its 30 minutes (design question for the owner).
- **Paper nota under Blokir:** an owner-approved short paper nota cannot be corrected by Koreksi, and cancelling then re-entering the same paper number is refused (on the emergency card).
- **Purchases:** after a Koreksi of a purchase to a lower total, cancelling the replacement leaves the difference as a supplier credit on the old bill with its drawer cash still attached; a cancelled freight bill does not free its cash (purchases guide section 7: "ask the owner first").
- **Cash drawer:** a paper nota keyed after its own day's slip appears on no slip's sales; two drawers on one day: the second slip repeats the whole day; a drawer closed automatically by Buka laci returns no slip.
- **Counts:** paper sheets typed later on the PC get the typing time; the phone page mentions a QR code the owner screen does not make; the count id is shown only in the address bar; the Chat path of a count is not behind the phone clock guard.
- **Held carts:** a left Ditahan delivers only when the cashier is already on /kasir.
- **Print and reports:** the S3 points of the print and report review (layout corners, long names).
- **Noticed while the spec text of revision 3.56 was drafted (read in the code, not run):** on the cash drawer page the owner's "Uang pemilik" form keeps its amount when another drawer comes on screen, while the cashier's forms are cleared (`web/src/hal/KasHarian.tsx`; the entry is booked in the drawer open when it is sent, so no money goes astray, but the comment there says the open form goes). The emptying tool's refusal outside its job names `rilis.yml` where the job is `kosongkan.yml` (`tools/lib/kosongkan.mjs`, the default of `tolakBukanJobManual`), and a comment there says 49 tables where the list has 59. The import page's tick box "Anggap kosong (pakai harga Standar)" is not exact where a Tukang or Langganan price is already stored: an empty cell keeps that price.
- **Count review, found while the spec text was merged (read in the code, not run):** since revision 3.56 the approval of a count warns `PEMBALIKAN_SETELAH_HITUNG` also for a paper nota dated by the count's day and entered after the item was counted (`db/migrations/0460_aksi_opname.sql`, the third `EXISTS` before `v_balik`). The review before the approval does not: the view `VTinjauOpname` (`dataconnect/schema/schema.gql`, column `dicatat_setelah_hitung`) still has only the two older tests, although the review page's flag text names "nota kertas". So the owner learns of it from the warning after approving, not before. The fix is the same third test in the view: a schema change, so it belongs to the schema lane.
- **Prices, same source:** the action `ubah_harga` accepts a price of 0 (`_m_uang` without a lower bound above 0 in `db/migrations/0420_aksi_master.sql`), while the item import and the Ubah harga screen refuse it. Only a direct call can store it.
- **Item form, same source:** `simpan_barang` lets Satuan dasar change while another unit keeps an Isi counted in the old base unit; only the import refuses that (k7M-2). The runbook tells the owner to correct the Isi of every other unit in the same save.
- **PC count list, found while the spec text was checked (computed, not run):** the size limit of `kirim_hitung_pc` (393,216 bytes, `db/migrations/0300_amplop.sql`) was set for 1,500 rows with 80-character notes before revision 3.56 added `satuan_jual_id` and the time fields to every row. A list near 1,500 rows with a long note on almost every row is now refused `MUATAN_TERLALU_BESAR` (loud, nothing saved; shorter notes get it through). Rows without notes fit, at about 190 bytes each. Raise the limit or lower the row count so the two agree again.
- **Paper nota and an undecided approval, same source (read in the code, not run):** when Proses is pressed while the approver has not decided yet (`PERSETUJUAN_BELUM_DIPUTUSKAN`), a sale and a Koreksi keep the request and say to wait; a paper nota drops it and asks for a new one (`kirimKertas` in `web/src/hal/Kasir.tsx`), so the approver sees a second request and the first one runs out unused. No wrong data; make the paper nota wait like the others.
- **Pindah ke kas kantor, same source:** an empty amount box is sent as 0 and refused by the database, where Kas masuk, Kas keluar and Setor bank say "Isi jumlah" on the screen (`web/src/hal/KasHarian.tsx`). Wording only.
- **Count review, same source (read in the code, not run):** "Setujui opname" is switched off after a read of the review has failed, but not while the first read is still under way: for that moment the button is on above an empty review (`tinjauBasi` starts false in `web/src/hal/OpnameDetail.tsx`). The approval itself is computed by the database, so no figure is wrong; switch the button off until a review has been read.
- **PC count time, same source:** a slow PC clock that is put right between an edit and the press, with the page loaded again in between, leaves the row unmarked although its count time is too early by the correction (`barisDenganWaktu` in `web/src/data/hitung-pc.ts`: the steady clock lives in memory only). The other wrong-clock cases are marked "Waktu hitung tidak pasti".
- **Tests known to fail now and then under load:** `web/test/menu-grup.test.tsx` (keyboard toggle), `web/test/kas-transaksi.test.tsx` (search by nota number), `web/test/kunci-tidur.test.tsx` (k6K-8), and the browser smoke test's file-chooser step when other heavy work runs beside it. Each passes alone.



## Review of the hunt itself (25 Dec 2026): where it was thin, and how to check after the opening

Made by four read-only mappers and one critic, then checked against the records of the first hunt. No code was read for new bugs.

**Verdict.** The hunt by agents is finished for the opening: the wide checks never ran dry (57, 41, 47, 11, 24, 25, 67 findings), the narrow checks on a diff did (15, 3, 2, 1), and most of the last findings were made by the repairs before them. What is left before 3 Jan can only be found with the real sales file, printer, PC, server and cashiers: `docs/go-live-runbook.md`.

**How often each area was looked at.** Till, approvals, lock screen, counts, item import: the first hunt plus four to six later checks. Cash drawer and purchases: the first hunt plus three. Opening load and go-live tools: seven or more, and still the most open points (21), three of them silent (k7L-3, n2L-2, k7M-1). Looked at once only, by one hunter and one checker of the first hunt, with small findings: reports and tax views (random test over 5 selling days, 9 seeds), expenses, payroll and owner finance (random ledger test, 400 steps), printing (48 random notas against the books; never on the shop's printer), item search (changed on 23 Dec, not re-checked). The money arithmetic in `packages/hitung` did not change during the hunt (24,000 random notas, purchases and commissions against the SQL and a third model: 0 differences).

**Named by the first hunt's critic and never hunted afterwards.** In this order after the opening, as checks that at first change nothing:

1. The day the CV becomes PKP (before that date): work that crosses the change, such as a Koreksi or Batalkan after it of a nota from before it, a tempo payment, a purchase whose faktur is dated after it. Purchases and Coretax have tests of the date; the sale side has one midnight test.
2. The real data path: every screen test uses the fake backend, and a wrong field name shows as 0 or an empty list, not as an error. Compare field by field by script, or hunt on the emulators alone.
3. Lists that stop at a fixed number: Daftar cetak and Ditahan show the 50 oldest, a customer's open bills the 200 due first, approvals the 100 newest. Where the oldest come first, the newest rows are the ones that go missing.
4. What stays on a PC or phone after production is emptied and loaded again, and after a restore.
5. Releasing a repair while the shop sells: the order of the schema step, the rule step and the app, and tills still on the old build.
6. The owner changing settings, roles or twins while the tills sell; customers, tukang and projects made at the till in the middle of a sale.
7. Reports and finance once more, before the first month-end close.

**Rules for the next hunt.**

- Decide the stopping rule before it starts, and count new faults apart from faults made by repairs.
- Repair in small batches, each checked on its own before the next starts.
- Get the real file, printer and device before building a tool for them.
- Run every suite on GitHub at every push and watch the number of tests: 87 of 752 tool tests were silently left out until 24 Dec, and the PostgreSQL 18 run came only that day.
- Keep a table of area by check that also records "looked, found nothing". Without it, 0 findings reads as clean.

## Tests and the calendar (25 Dec 2026): what was fixed, what is filed

**What was found.** No suite had ever been run on a date other than the day it was written. Run on 25 Dec with every clock moved (method and results in `docs/PLAN.md`, "Tests and the calendar"), tests failed for the date alone, none for a fault of the app. Fixed before the opening: the screen tests (one fixed clock, `web/test/jam-uji.ts`), `db/tests/persetujuan.test.ts`, `impor-isi-harga.test.ts`, `utang.test.ts`, `simpan-nota.test.ts` and `tools/uji/saldo-awal-penjualan.test.mjs`. Filed here: what is left.

**Midnight windows.** A test run that crosses 00:00 WIB can fail in one of these tests; a new run passes. Each window is seconds wide, because the test reads "today" twice or opens a drawer in one step and sells in a later one. Until they are cured, a release is not started between 23:40 and 00:10 WIB.

| Test | What crosses midnight | Cure |
|---|---|---|
| `tools/uji/periksa-siap.test.mjs:187` | the tool's own day, then a second read of the day | read the day before and after the run and accept either |
| `tools/uji/kosongkan-pulih.test.mjs:131` (nights from 1 Jan 2027) | the tax rows' start day, then a second read | take the day from what the tool stored, bounded by the days read before and after |
| `tools/uji/contoh-latihan.test.mjs:219` and `:124-125` | a drawer opened in one test, cash sales in the next | pay by transfer, or reopen the drawer on `SESI_KAS_HARI_LALU` |
| `tools/uji/isi-latihan.test.mjs:240` | a purchase's note date, then a second read | compare with `pembelian.tanggal` of the same row |
| `tools/uji/isi-latihan.test.mjs:334` | drawer, cash sale and commission in three calls | one instant for the three (`_jalankan_aksi_pada`) |
| `tools/uji/siapkan-produksi.test.mjs:121-124` | the tool's day, then the test's | as periksa-siap |
| `tests/emu/laporan-stok.test.ts:96` (month ends) | the view's last month, then a second read | read the month before and after, repeat the pair if it changed |
| `tests/emu/gaji.test.ts:157` | the payment's day, then a second read | take the day from the payment's own row |
| `tests/emu/*.test.ts` that read `HARI` once per file | the whole file | read the day per test, or pin the file's clock |
| `web/e2e/asap.mjs` (whole smoke test, on the browser's clock) | the drawer, Riwayat and the reports' default ranges; a month end also empties Laporan | pin a running browser clock away from midnight before the first page (`page.clock.install`); untested, it also moves the page's timers |

**A structural cure.** The date-bound tests came from three habits: fixed moments close to the real date (W1 = 5 Jan 2027, W2 = 3 Feb 2027, drawer and count days in January), routes that exist only on the database's own clock (jalur A and S), and literal day counters (`CV-270105-001`). Three ways out, cheapest first:

1. A scheduled "Uji" run with the clocks moved 14 days ahead, so a date problem shows two weeks before it can stop a release. It needs a clock library built without the wrappers around waits and timers: the packaged `libfaketime` slows Chromium about 100 times (a page that opens in 0.2 s takes 30 s) and stops PostgreSQL's lock and statement time limits from firing. Built from the same source without `-DFAKE_SLEEP -DFAKE_PTHREAD -DFAKE_TIMERS`, with `FAKETIME_DONT_FAKE_MONOTONIC=1 NO_FAKE_STAT=1`, every suite runs at its normal speed, the emulator suite's browser included.
2. Move the fixed moments of the test world far from any real date (one change over about 100 literal dates in `db/tests`, 55 in `tools/uji`, 9 in `tests/emu`).
3. Give the database tests a pinned clock for jalur A and S as well, so that no test reads `now()`.

**The screen tests' fixed clock: what it does not cover** (`web/test/jam-uji.ts` has the short list; the detail is only here).

- A green screen-test run says nothing about how a screen behaves on another date. That is checked only by tests that set their own moment and by `tests/emu/web.test.ts` (the real app in a browser, on the machine's clock; run on nine moved dates on 25 Dec, all passing).
- A screen that took today or this month from UTC instead of WIB would show yesterday between 00:00 and 07:00 WIB. No screen does: every place in `web/src`, `packages/*/src` and `functions/src` that starts from the current time takes the day through `tanggalWib`, or moves the time by seven hours by hand (`TukangBaru.tsx:24`, `data/opname.ts:421`), or keeps it as an instant (read twice on 25 Dec, the second time by an independent reviewer who listed every such place), and the emulator suite's browser test passed at 00:10 WIB on 1 Jan 2027. But a test catches such a fault only where it looks at that day. With the fault put into one place at a time (in-memory mutants, each run against the test files that touch that screen, not against the whole suite), 3 of 14 places were caught: `BarangImpor.tsx:155` by the file name in `daftar-harga.test.tsx`, `SaringDaftar.tsx:95` by the "Hari ini" button in `saring-daftar.test.tsx`, `SesiKas.tsx:48` by `sesi-kas.test.tsx` on a clock of its own. `web/test/hari-bawaan.test.tsx` now covers five more (Riwayat, Laporan penjualan, Pembelian, Riwayat perubahan, Daftar galat). Still without such a test, of the 14: `Laporan.tsx:474`, `Laporan2.tsx:299`, `FormPembelian.tsx:132`, `KasHarian.tsx:442`, `PelangganImpor.tsx:100`, `UtangSupplier.tsx:90`. Five more places were tried only all at once, on top of those, and that run passed its 16 test files too: `Pembelian.tsx:261` and `:518`, `Kasir.tsx:1227`, `:1586` and `:2065`. Not tried at all, among others: Gaji, Po, KeputusanPpn, CekFaktur, PengaturanPajak, the Komisi screens with `BayarKomisi.tsx:109` and `:137`, BerandaAdmin, Supplier, Karyawan, Biaya, KasKantor, `TransaksiHariIni.tsx:58` (the till's totals of today), `konteks.tsx:142` and `:145`, `Kasir.tsx:400` and `:825`, `Laporan.tsx:168`, `CatatCoretax.tsx:32`, `BarangImpor.tsx:220`, `UjiSerentak.tsx:92`.
- A month taken from UTC (the `tanggalWib(new Date()).slice(0, 7)` callers, such as `Laporan.tsx:202`, `Po.tsx:44`, `Biaya.tsx:58`, `KasKantor.tsx:46`, `CekFaktur.tsx:67`) cannot be caught at the fixed moment at all: both days are in December. It needs a test with its own clock in the first seven hours of a month.
- Date fields whose handler could be dropped without a test failing: "Dari" and "Sampai" of Laporan in `web/test/bayar-campur.test.tsx:230`, and "Dari" wherever a test types the first of the month, the value the field already holds (`komisi-laporan` and several `laporan2` tests).
- An earlier breaker reported 11 places on 9 screens where a date from the database could be swapped for the device's "now" without any test failing. Its mutants were chosen through an environment variable, and Vitest 5 keeps transformed modules in `node_modules/.vitest-cache` under a key that does not see such a choice, so some of those "survived" results may be runs of unchanged code. Try them again before acting on the list.
- How to try such faults: an in-memory mutant needs `fsModuleCache: false` in its throwaway config (a `cacheDir` of its own is not enough). For "today from UTC" in every screen at once, a throwaway copy of a test with `vi.mock("../src/data/waktu.ts", ...)` that returns `tanggalWib` as the UTC day needs no config at all (this is how `hari-bawaan.test.tsx` was proven: six of six fail).
- `Intl.DateTimeFormat().format()` without an argument and `vi.getRealSystemTime()` read the machine's clock; `new Date().constructor` is the machine's `Date`. None is used by the app today.
- A module loaded by the setup file before `jam-uji.ts` would read the machine's clock at load; `siap.ts` imports the clock first for that reason.

**The browser smoke test (`npm run uji:web`): two timing faults in the test, fixed 25 Dec.** Run on five moved clocks it failed five times out of five, on today's clock too, and neither cause was in the app. (1) The file-picker step asked the browser to report the chooser in the same breath as the tap. That sometimes came too late: the tap reached the file input, nothing cancelled it, and no chooser was reported (11 of 22 tries in a script of its own; 1 of 3 whole runs with four busy cores). The listener is now registered before the screen opens (42 of 42; 5 of 5 whole runs with four busy cores). (2) The reports step typed its dates right after the tap on Laporan > Opname, while the Pembelian report was still on the screen (5 of 9 tries): the dates went into the report being left and the Opname report opened with "this month so far". That found the sample count of 5 Dec 2026 anyway from 5 to 31 Dec 2026; with the clock on 1 Feb 2027 and 1 Jan 2028 the step failed. The step now waits for each report's own tabs and checks the dates it typed. After the fix: 35 of 35 steps on today's clock, 1 Jan 2027 00:10, 3 Jan 09:00, 1 Feb 2027 and 1 Jan 2028. This smoke test is not part of GitHub's test job, so it could not have stopped a release; it is one of the checks behind "done". What a second reading and a slowed page found is in the next paragraph.

**The smoke test read again by two reviewers, and run on a slowed page (25 Dec).** Two independent reviewers (Sonnet) read the fix and the other steps. The fix is sound: the file-picker step still fails when the file input no longer covers the drawn button or is disabled (the reviewer tried both in a browser, on a copy of the markup and its style rules); a chooser from an earlier step cannot satisfy it; each new wait names a tab list that one report alone has. In the other steps they found no further place that acts on a control the screen being left also has, and no event that can be lost. The test was then run with the page's processor slowed (Chromium's CPU throttle; the test script itself at full speed): 2 times slower, 1 run of 1 passed; 4 times slower, 1 of 2 (the other stopped at step 14); 8 times slower, 0 of 2 (both at step 14).

- *A third timing fault of the test, fixed* (`web/e2e/asap.mjs:270-277`). After "Lanjutkan" the till stays reserved (inert) for one more render after the continued cart shows: `web/src/komponen/Kerangka.tsx:313-319` releases it only once the till has taken the cart and cleared the arrival. The test typed the discount at once. `fill()` does not notice an inert box and its text went nowhere: a probe at 8 times slower showed the box inert before the fill and empty after it, with the focus on "Cari barang". A person cannot do this (an inert box takes neither a tap nor the focus), so it is no fault of the app. The test now taps the box first, and the tap waits until the till takes input. After the fix: 4 times slower 2 runs of 2 pass all 35 steps; 8 times slower both runs pass step 14 and stop at step 23 (next point); normal speed 3 of 3.
- *The scanner guard gives way on a very slow page* (step 23, `web/e2e/asap.mjs:466`; filed, not fixed). The till calls 8 changes of the box within 300 ms before the Enter a scan, and stamps each change with the clock at the moment it is handled (`web/src/hal/Kasir.tsx:2514`, `:1862`; the rule is `web/src/data/pindaian.ts`). The test types exactly 8 characters, the fewest that count. With the page 8 times slower a key takes longer than the rule's 37 ms to handle, the number is taken as a price and the step fails (2 runs of 2; 4 times slower it passed 3 of 3). A longer number in the test would not help: the last eight still have to fit. This is a limit of the app too, the one `pindaian.ts` names for a slow scanner, reached here through a slow page: on a PC that slow, a barcode scanned into the Harga manual box is read as a price (shown in the cart line; a number above the highest manual price is refused). Cure to weigh after the opening: stamp each change with the event's own time, which is when the key arrived, in place of the clock at handling. The store uses no barcode scanner (the owner's answer of 7 Dec, spec section on the item search), so this matters only if one is ever plugged in; try it on the real till PC then (open Harga manual, scan a barcode, expect "Terbaca seperti pindaian barcode. Harga tidak diubah.").
- *Two waits that prove less than they say* (filed). `web/e2e/asap.mjs:417` waits for "Diketik di PC", which the screen being left shows too (`web/src/hal/HitungPc.tsx:504`), so the step can pass before the owner's page (`web/src/hal/OpnameDetail.tsx:452`) is there; cure: look inside the table "Daftar tautan hitung". `:489` waits for `/ditahan/i`, which the side menu's "Ditahan" and the till's "Ditahan (F8)" button always match, so the cart rows are counted with no real wait (the fake backend's save answers at once); cure: wait for "Nota ditahan: Pak Contoh".
- *Sleeps before a single measurement* (filed): `web/e2e/asap.mjs:584`, `:606`, `:695`, `:715`, `:720`, `:758` and `:766` sleep 300 or 350 ms for a 200 ms transition and measure once. They passed at 4 times slower; at 8 times slower the test never reached them. Cure: wait for the settled layout.
- *A run across midnight WIB* fails in more places of this test than the list above names (read, not run): Riwayat and "Transaksi hari ini" show today only (`web/src/hal/Riwayat.tsx:361-363`, `web/src/komponen/TransaksiHariIni.tsx:58-59`), the fake backend refuses a sale on yesterday's drawer (`web/src/data/palsu.ts:343-344`) and ends a count link with its day (`web/src/data/palsu-opname.ts:609`); across a month end the Penjualan and Pembelian reports' default range loses the rows. The rule stays: no run across midnight.
- *Start-up* (read, not tried): the wait for the preview server (`web/e2e/asap.mjs:56`) stands outside the `try`, so when the server is slow to start, the script ends without stopping it.

**One more literal date, nine years out.** `tests/emu/laporan-stok.test.ts:89` asks for the month ends up to the literal 2035-12-31, while its expectation follows the store's newest stock row. With the clock on 31 Dec 2035 the suite's own rows reached into January 2036 and the test failed (1 of 598; the other three literal dates tried, 1 Feb 2027, 28 Feb 2027 and 31 Dec 2027, passed all 598). Cure: take `sampai` from the expectation's last month.

**A small fault of the app found on the way** (filed, not fixed: the code is frozen until the opening). The search box of Nota ditahan (`web/src/hal/Ditahan.tsx:46`) and of the count list (`web/src/hal/Opname.tsx:38`) cut the day out of a stored time as text, and that text is in UTC. A cart held, or a count finished, between 00:00 and 07:00 WIB is found under the day before when its date is typed as `2026-12-24` or `24-12-2026` (reproduced on both screens by a reviewer, with a row stamped 05:40 WIB; the form of the time the real backend returns was not checked against the emulator). The rows show the right time, a search for the shown text ("25 Des") finds them, and nothing is stored or counted wrong. Cure: `tanggalWib(new Date(x))` in both places, each with a test on a row stamped before 07:00 WIB. The fake backend does the same in `web/src/data/palsu-beli.ts:432` and `:435` (the day of a cash payment from the drawer), which matters only to tests.

**Smaller test gaps the checkers noticed** (older than these changes).

- Two tests measure speed and fail on a machine that is busy with other work, on any date: `packages/cari/test/kinerja.test.ts` (95 % of keystrokes under 15 ms; 17 and 21 ms seen while three other suites ran) and `packages/hitung/test/bulat.test.ts` (100,000 pairs inside the 5 s limit). Both pass when run alone. A release's test job runs them on a runner of its own, so this has not stopped a release; if it ever does, start the release again.
- `db/tests/utang.test.ts`: `VSaldoSupplier.lewat` had no test at all before 25 Dec 2026 (its comparison could be reversed with every test passing). The last test of the file now compares it with the bills, and proves `lewat` for a bill due today, a bill due yesterday and partly paid, a cancelled bill and a credit past its due date (17 wrong views tried, each fails). Still open there: `lewat` of a freight bill (`jenis = 'ongkir'`) is checked nowhere, and a view that took today from UTC is caught only by a run between 00:00 and 07:00 WIB.
- `tools/uji/saldo-awal-penjualan.test.mjs`, "a Tanggal a year ahead ... also with --muat": its proof that nothing was loaded leans on the database accepting a batch dated 20 Dec 2026. `_cek_masa_terbuka` (`db/migrations/0450_aksi_pembelian.sql:25`) is an empty stub today; when it becomes a real period lock, give the test a batch date that lock accepts, or "nothing loaded" holds again whatever the tool does.
- `db/tests/impor-isi-harga.test.ts`: a sale after an import that took an older price would pass; `simpanNota` accepts whatever total the database gives. Assert the nota's total.
- `tools/uji/alur.test.mjs:153-198` checks `kosongkan.yml`; remove those tests together with the workflow after 3 Jan 2027.

## Release tool (re-checks of 25 Dec 2026): filed, not fixed

Found by the three independent checks of the first-run change (`tools/rilis.mjs`, `langkahPastikanInstance` and `langkahMigrasi`). None changes what a release does on a project whose database exists.

- **No test runs the first-run wait at its real length.** The tests' helper sets `POS_TUNGGU_SKEMA_DETIK` to 0 (`tools/uji/rilis-langkah.test.mjs`, function `langkah`), so a wrong default in the tool (`?? 600`) passes all 61 tests (tried: 6 and 0). The checker confirmed the real 600 seconds with a preload that logged every sleep on a simulated clock. Cure: such a clock in the helper, or a run that is stopped during the wait and whose call log must hold no settings call yet.
- **The order tests look at the printed line, not at the sleep.** With the sleep moved behind the safety settings and the message left where it is, all 61 tests pass: the 2 seconds are measured as a total, the order is read from the text. Same cure (a time stamp per call in the fakes' log).
- **A second run after an interrupted first run does not wait.** When run 1 starts the instance and stops before its wait (a list command failing, or the 40-minute limit), run 2 finds an existing instance and switches the settings on as soon as it is RUNNABLE. The tests and the practice part (about 20 minutes) usually come in between. Until this is cured the plan's rule holds: start again only once the health check shows the instance RUNNABLE. Cure: read the instance's `createTime` and wait when it is younger than about 20 minutes.
- **`POS_TUNGGU_SKEMA_DETIK` is not validated.** An empty value means no wait and `600s` gives "NaN minutes" and no wait. The workflow does not set it. Cure: refuse anything but a whole number.
- **A FAILED or SUSPENDED state that would have passed by itself now stops the release.** Safe, and a new start passes; no evidence that Cloud SQL shows these states in passing.
- **A wrong summary line after a list command that answered "no instance" for an existing one.** The deploy then runs (as with the old tool), and when it is refused the step goes on with "created by the first SQL Connect deploy" in the summary. The settings are still checked and the table step still refuses a destructive change.
- **The "going on" lines describe any error of the creating deploy as the practice one.** The real error is above them in the log.
- **Stage 3 (the disk limit) prints "not set, the release goes on" also for an instance that is SUSPENDED after that patch.** As the old tool did, 40 minutes later.
- **No total cap under the job's 120 minutes.** With about 40 minutes of creation and all three setting stages busy for their full waits the step waits 108 minutes (old tool: 98). A cut-off run leaves an instance that the next run takes up where the settings are missing.
- **The health check does not prove the one-time setup.** Its rows about `pos-fungsi`, the build account and the three secrets are notes, and a missing `roles/secretmanager.viewer` still gives PASS on the role row (the gap shows only in the permissions table). The release's own first step is the proof.
