# Indo HPL POS: build brief for Claude Code

Prepared 5 Dec 2026 from the planning sessions in the project "Kalkulasi Barang Toko".
Owner: Karasuma, Toko Indo HPL, Jl. Pawan 1, Benua Kayong, Ketapang, Kalimantan Barat.

Every item carries one of these marks:

- **[Decided]** Karasuma's own decision or statement
- **[Data]** taken from his Toqoo exports or supplier pricelists
- **[Checked]** tax rule checked against published sources on 5 Dec 2026
- **[Earlier]** worked out in an earlier session and not re-checked on 5 Dec
- **[Assumed]** a working assumption that still needs his confirmation
- **[Open]** needs an answer before or during the build

If anything here disagrees with what Karasuma says now, his word wins.

## 1. Goal

Build an own cashier and stock web app (PWA) that replaces Toqoo for Toko Indo HPL, a building-materials store selling HPL, plywood, PVC board, plafon PVC, wall panels, glue and hardware. [Decided]

Why now: from January 2027 the store moves into a new CV, **CV Indo HPL Kencana Pura**, which is PKP and charges PPN. [Decided] The app has to put PPN on every nota, track faktur pajak, handle commissions with PPh 21, and produce monthly figures for the tax consultant.

One app, two sets of books: [Decided]

1. The CV (PKP).
2. A separate store under Karasuma's personal NPWP that sells only goods bought from non-PKP suppliers: wall panels (including the AT Y, WDM Y, PW Y and CA series) and plafon PVC. It has its own name, notas, stock, cash and reports. Customers do not buy from both stores in one visit. The name is not chosen yet. [Open]

Other expectations: text-only data with no images, a lifetime of about 8 years, and Indonesian screen text for store staff. [Decided]

## 2. Decisions already made

| Topic | Decision | Mark |
|---|---|---|
| Platform | PWA built with Claude, backend on Firebase. Toqoo will be dropped. Supabase was considered and set aside. | Decided |
| Database product | Firestore or Firebase SQL Connect is not settled. The cost we priced was SQL Connect: about USD 9.45 plus 11% PPN, roughly Rp 170,000 a month at 30 to 50 notas a day. | Open |
| Selling prices | Include PPN. Three tiers per item: Standar, Tukang (Toqoo's "harga minimum") and Langganan. | Decided in the mockup, confirm |
| Cost (modal) | Supplier price before PPN plus freight, used up FIFO. His consultant's rule: modal is the faktur price before PPN, and the selling price is modal plus PPN plus markup plus ongkir. | Decided |
| Margin | Always profit divided by selling price. Toqoo shows markup on cost, which is a different number. | Decided |
| Commission | The nota stays at the standard price. The CV pays the commission to the customer and bears PPh 21 on top (gross-up). Amounts differ per transaction. One sheet per recipient per month. | Decided |
| Notas | Never deleted and never edited. A wrong nota is replaced. | Decided in the mockup |
| Prive | Recorded separately. It is not an expense. | Decided |
| Menu | Five groups: Transaksi, Stok, Relasi, Laporan, Pengaturan. | Decided in the mockup |

## 3. The business in numbers

From the Toqoo sales report for 1 Jan to 26 Nov 2026 and the stock report of 2 Dec 2026. [Data]

- Sales of Rp 6.66 billion in 330 days, of which Rp 320 million went to his own interior projects (customer "CE LENY", FNSTUDIO). Excluding those, about Rp 7.0 billion a year. Months range from Rp 459 million to Rp 700 million.
- 30 to 50 notas a day. 1,156 SKUs sold.
- Mix: plywood 27%, HPL 26%, hardware 8%, wall panel 8%, PVC board 7%, plafon PVC 6%, glue 6%, edging and list 4%, other 8%.
- Gross margin about 20% at item level and about 18% after nota-level discounts, which run at about 2% of sales.
- Stock of about Rp 2.04 billion at cost. 482 items show negative stock in Toqoo, so the stock data is unreliable and a full count is needed.
- Goods from non-PKP suppliers (panels and plafon PVC) are about 11% of sales at about 28% gross margin.
- Personal turnover passed Rp 4.8 billion in mid-September 2026. This matters for the second store, see section 11.
- Staff: 2 cashiers and 3 warehouse and driver staff. A team bonus on monthly store sales is on trial from Dec 2026 to May 2027: tiers at Rp 600, 650, 700 and 750 million pay Rp 500k, 700k, 900k and 1.1 million per person, reduced for absence. Sales to his own interior projects do not count. [Decided]

## 4. Screens

Mockup canvas: https://claude.ai/artifact/AjnrhAdd8gQbCrHLMLPHdG

19 screens are drawn. All numbers on them are sample data. Text in [BRACKETS] is still to be filled in. The screens were not visually checked after the last edits.

| # | Screen (file) | What it does |
|---|---|---|
| 1 | Kasir (Main) | Item search, cart, customer, nota pajak type (Eceran or Faktur pajak), price tier, commission recipient and amount, payment by Tunai, Transfer or Tempo, nota discount, delivery fee, hold nota, print |
| 2 | Riwayat nota (Riwayat) | Find and reprint. Status Lunas, Tempo, Diganti or Dibatalkan. Detail shows harga jual, DPP nilai lain and PPN |
| 2b | Koreksi nota (Koreksi) | Replace a wrong, already paid nota. Swap item, quantity, price or customer. Refund or collect the difference. Reason and owner PIN |
| 3 | Retur penjualan (Retur) | Goods come back. The app picks the PPN treatment by case |
| 3b | Retur ke supplier (ReturBeli) | Return to supplier, with the Coretax steps |
| 4 | Biaya | Expense categories, proof flag, prive kept apart, commission posted automatically |
| 5 | Kas harian (Kas) | Open and close the drawer, expected against counted, bank deposit, the day's corrections and voids |
| 6 | Barang & stok (Barang) | Item master, unit, three prices, minimum stock, volume per unit, supplier, margin per tier, Excel import |
| 7 | Pembelian | Supplier, nota number, faktur pajak number and received tick, per line price before PPN, PPN, freight share and modal |
| 8 | Stok opname | Counted against system, value of the difference, negative-stock flag |
| 9 | Pelanggan | Type, price tier, tempo limit and days, NIK or NPWP, commission recipient and bank account, internal customer |
| 10 | Supplier | PKP flag, pricelist includes PPN or not, payment terms, ekspedisi, freight rate |
| 11 | Utang & piutang | Receivables by due date, receive payment, supplier payables, customer deposits |
| 12 | Komisi | Monthly sheet per recipient, PPh 21 gross-up, mark paid, print for signature |
| 13 | Laporan keuangan (Laporan) | Profit and loss, balance sheet, cash flow, receivables, stock value, profit per item |
| 14 | Laporan pajak (Pajak) | PPN, PPh 21 and PPh badan with deadlines, a tax calendar, downloads |
| 14b | Rekap PPN (PajakPPN) | Output PPN split into faktur pajak and eceran, input PPN by faktur status |
| 14c | PPh badan tahunan (PajakTahunan) | Profit to yearly tax, compared with money set aside |
| 15 | Pengaturan | Stores, PKP switch, tax rates, users and roles, payment methods, nota format, backup |

Still to design, lower priority: Beranda (today's sales, bonus progress, low stock, tempo due), Kartu stok, Aset & penyusutan, Gaji & bonus.

Look and feel used in the mockup: Inter, ground #F4F5F7, text #16202E, muted text #5B6675, sidebar #13233A, top bar #0C1727, accent #1257C9, borders #DFE3E8 and #B9C1CC, inputs 46 px high, touch targets at least 44 px.

## 5. Rules the app must implement

**Notas**
- A nota is never deleted or edited. [Decided in the mockup]
- Wrong nota but the buyer still buys: Koreksi. The old nota is marked Diganti and a replacement prints. Example from the store: a nota printed PVC Twin 12 mm when the buyer ordered 9 mm, and the store transferred the difference back. [Decided]
- Goods come back: Retur. Sale is off entirely: Batalkan, with a reason.
- Koreksi, Retur and Batalkan need a reason and owner approval by PIN, and all appear in that day's cash closing. [Assumed] Whether a senior cashier may approve up to a limit is open.

**Prices**
- Three tiers per item. Special langganan prices exist, for example plywood 18 mm Rp 330k, 15 mm Rp 270k, 12 mm Rp 235k, 9 mm Rp 190k, with a net profit target of about 12% under consideration. [Decided]
- Nota-level discounts and promo prices exist, so the app needs a controlled price override. [Assumed]

**Stock and cost**
- Units in use: lembar, keping, batang, dus, kotak, kaleng, set, pcs. Plafon PVC is priced per dus of 15 batang and is sometimes sold per batang, so unit conversion is needed. Wall panel is counted per batang, and Toqoo's "KPG" label for it is wrong. [Data] [Decided]
- FIFO layers per purchase line. Modal is price before PPN plus allocated freight. [Decided]
- Freight presets: SPIL Jakarta to Ketapang is Rp 700,000 per m3 plus Rp 25,000 admin per nota. Pontianak panels about Rp 1,300 per mm of thickness per sheet. Eco PVC board Rp 3,000 per 3 mm of thickness per sheet. Carta HPL Rp 140,000 per 25 sheets. [Decided]
- Freight can be split by volume, value or quantity. His earlier habit was by value, while SPIL bills by volume. The default is open.
- Whether to block or only warn on negative stock is open.

**Purchases**
- Supplier is PKP or non-PKP. The pricelist may or may not include PPN. Input PPN counts only once the faktur pajak is received. From a non-PKP supplier the full price is cost.

**Tempo**
- Limit and days per customer. An overdue customer cannot buy on tempo again until paid. [Assumed] Cash payments go to the drawer and transfers to the CV account. Some suppliers give one month tempo, most are paid up front.

**Cash**
- Opening float Rp 300,000, as in Toqoo. [Data]
- Expected drawer = float + cash sales + cash receivable payments - cash expenses - bank deposits. The difference is recorded against the cashier who closes.

**Commission**
- Entered per nota in Kasir: recipient and amount. It does not change the nota total or its PPN. [Decided]
- Rolled up per recipient per month. Gross amount = amount received / (1 - rate). The gross amount is the expense and the difference is PPh 21. A return reduces the commission of its nota.
- Posts to expenses automatically, so it is not typed in Biaya.

**Users**
- Pemilik: everything, including approvals and price changes. Kasir: transactions and stock view. Konsultan pajak: reports, read only. [Assumed]

**Two stores**
- Every record belongs to one store. A switcher in the top bar shows which store is active. The second store is non-PKP, so its notas carry no PPN. [Decided, subject to section 11]

**Integrity**
- Every sale goes through the system. No hidden mode, no deleting, and a full audit trail of who changed what.

## 6. Tax rules the app uses

| Topic | Rule | Mark |
|---|---|---|
| PPN rate | 12% on 11/12 of the selling price, which is 11% effective (PMK 131/2024). Nothing was found announcing a change for 2027. Keep it a setting. | Checked |
| PPN from a price that includes it | PPN = total x 11 / 111. Harga jual = total - PPN. DPP nilai lain = harga jual x 11 / 12. | Assumed, follows from the rate |
| Rounding | Whole rupiah, half up (PER-11/PJ/2025 Pasal 129). | Checked |
| Retail nota | Serves as the retail faktur pajak for end consumers. Must show seller name, address and NPWP, the goods, price and discount, the PPN, and a code, serial and date. PPN may be included in the price (PER-11/PJ/2025 Pasal 52). | Checked |
| Buyers who are not end consumers | Need a standard faktur pajak with buyer identity. Hence the per-nota switch. How strictly this applies to tukang and contractors is open. | Checked, scope open |
| Reporting | Retail sales go into SPT Masa PPN as one pooled figure by XML import. Faktur pajak keluaran can also be imported by XML. DJP publishes the templates. | Checked |
| Wrong faktur pajak | Replaced, never edited (faktur pajak pengganti, Pasal 48). Possible only while the original month's PPN return can still be filed or amended (Pasal 50). | Checked |
| Sales return, nota with faktur pajak | The buyer makes a nota retur in Coretax on the return date and the seller approves. Output PPN falls in the month of the return (PMK 81/2024 Pasal 286 to 290). | Checked |
| Sales return, swapped for identical goods | No nota retur and no PPN effect. | Checked |
| Sales return, retail nota, same month | That month's retail sales and PPN are reduced. Rests on the "normal retail practice" clause (Pasal 53), which does not mention returns by name. | Assumed |
| Sales return, retail nota, earlier month | Default: PPN is not reduced. A setting changes this. | Open |
| Purchase return | We make the nota retur in Coretax on the return date. Input PPN falls in the month of the return if it had been credited. Non-PKP supplier: no PPN. | Checked |
| Late nota retur | The return is treated as if it did not happen. | Checked |
| Input PPN timing | Credited in the faktur's month or any of the three following months. | Checked |
| PPh 21 on commission to a person | 50% of gross times the Pasal 17 rate, so 2.5% of gross in the first bracket (PMK 168/2023). Without a valid NIK or NPWP it is 20% higher, so 3%. | Checked |
| Commission to a company | May fall under PPh 23 instead. | Open |
| PPh 21 timing | Month of the sale or month of payment. | Open |
| Deadlines | Pay PPh 21, 23 and 25 by the 15th of the following month. File PPh 21 by the 20th. Pay and file PPN by the end of the following month. A holiday moves the date to the next working day (PMK 81/2024 Pasal 94). | Checked |
| PPh badan | 22%. Pasal 31E halves the rate on the share of taxable income equal to Rp 4.8 billion divided by turnover. About 14.5% effective at Rp 7 billion. | Earlier |
| PPh 25 | Nil in the CV's first year. After that, last year's tax divided by 12. The nil rule sat in PMK 215/2018, since replaced by PMK 81/2024, and the current article was not confirmed. | Checked in part |
| 0.5% final PPh | Not available to the new CV (PP 20/2026). | Earlier |
| Existing stock | Bought without faktur pajak, so no input PPN. Enters the CV by capital contribution or sale. Count on 31 Dec 2026 at Harga Modal. | Earlier, consultant to confirm |

## 7. Calculation fixtures for unit tests

All amounts in rupiah.

1. Nota: total 4,820,000 gives PPN 477,658, harga jual 4,342,342 and DPP nilai lain 3,980,480.
2. Koreksi: old total 2,985,000, new total 2,485,000, refund 500,000, PPN falls by 49,550 (295,811 less 246,261).
3. Sales return, same month: 596,000 returned gives PPN down 59,063 and harga jual down 536,937.
4. Purchase: 80 sheets at 209,000 plus 100 sheets at 181,000, prices including PPN, total 34,820,000. Before PPN 31,369,369 and PPN 3,450,631. Freight 6.995 m3 x 700,000 + 25,000 = 4,921,500, split by volume: 31,415 per 15 mm sheet and 24,083 per 11.5 mm sheet. Modal 219,703 and 187,146.
5. Purchase return: 4 sheets at 209,000 = 836,000. Before PPN 753,153, PPN 82,847. Stock value out 878,812, of which 125,659 is freight already paid.
6. Margin: modal 219,703, langganan price 270,000 gives harga jual 243,243 and profit 23,540, which is 9.7% of harga jual.
7. Commission gross-up: 1,160,000 received at 2.5% gives gross 1,189,744 and PPh 21 of 29,744. 240,000 at 3% gives 247,423 and 7,423. 600,000 at 2.5% gives 615,385 and 15,385.
8. Monthly PPN: output 19,250,000 + 44,913,000 - 33,000 = 64,130,000. Input 46,750,000. Payable 17,380,000.
9. Yearly PPh badan: turnover 7,000,000,000 and taxable income 950,000,000. Share with the lower rate 651,428,571 at 11% = 71,657,143. Remainder 298,571,429 at 22% = 65,685,714. Total 137,342,857.

## 8. Moving the data out of Toqoo

- Stock report columns: ID/Kode SKU, Nama SKU, Tipe SKU, Lokasi SKU, Stok, Satuan, Harga Modal, Harga Jual Standar, Harga Jual Minimum, Total Nominal Stok. Harga Modal in Toqoo is landed cost, so freight is already inside it. [Data]
- Item names were entered loosely and he wants them tidied in Excel before import. [Decided]
- Known quirks: "BT 15" is really Wijaya Grade A 15 mm sold under the BT name. CT 0206 G and CT 0206 G BLACK are the same item, as are CT 0298 G and CT 0298 G WHITE. "JH" means Javaco. "ECO SW" is TACO's economy HPL and is tracked apart from TACO. [Decided]
- Opening stock comes from a physical count on 31 Dec 2026, split by store.
- Also needed: open tempo notas, supplier payables, customer list with price tier, opening cash.

## 9. Data model, a starting point only

[Assumed] Suggested principles:

- Money as whole rupiah integers. A store id on every record.
- Stock and money as append-only ledgers. Documents get a status and are never hard deleted.
- Totals, PPN and cost are computed on the server, not trusted from the device.
- An audit log for every approval, correction, void and price change.

Likely records: stores, users, items, prices, stock layers, stock movements, customers, suppliers, sales, sale lines, payments, receivables, purchases, purchase lines, freight allocations, sales returns, purchase returns, corrections, expenses, prive, cash sessions, bank deposits, commissions, commission statements, tax periods, audit log.

## 10. Suggested build order

- **Phase 0, decide first:** database product, offline need, devices and printer, approval flow.
- **Phase 1, daily selling:** Pengaturan (stores, users), Barang with Excel import, Kasir with printing and PPN, Riwayat with Koreksi and Batalkan, Kas harian, Pelanggan.
- **Phase 2, needed before going live:** Supplier, Pembelian with FIFO and freight, Stok opname, both Retur screens, Utang & piutang.
- **Phase 3, due with the first monthly filings:** Biaya and prive, Komisi, Laporan keuangan, Laporan pajak with the XML downloads. For January 2027 the PPh 21 dates fall in mid-February and PPN at the end of February.
- **Phase 4:** Beranda, Kartu stok, Aset & penyusutan, Gaji & bonus.

Going live: four weeks from 5 Dec to January is tight. Run the new app beside Toqoo until it has closed at least two weeks of days correctly, and switch only after the 31 Dec stock count is loaded.

## 11. Open questions

**For the tax consultant**
1. His personal turnover passed Rp 4.8 billion in 2026. Does that make his personal NPWP PKP from 2027, even though the main store moves to the CV? If yes, the second store would also charge PPN and the two-store design needs a rethink.
2. From which date does the CV charge PPN?
3. A return on a retail nota from an earlier month: may PPN be reduced, and with which document?
4. Do tukang and contractors who buy for their work need a faktur pajak with NIK or NPWP instead of a retail nota?
5. Commission: is PPh 21 due in the month of the sale or the month it is paid? What if the recipient is a company?
6. Do SPIL freight invoices carry PPN that can be credited?
7. How should existing stock enter the CV, and at what value?

**For Karasuma**
1. How reliable is the store's internet? Is offline selling needed?
2. Which devices and which printer and paper size?
3. Name of the second store, and which items belong to it.
4. Who approves corrections when he is away?
5. Default freight split, and block or warn on negative stock.
6. If plafon PVC moves to the second store, which store pays plafon commission?
7. Do 9 mm and 12 mm plywood come from Wijaya or the BT supplier?
8. Can Toqoo print PKP-ready notas in January if the new app is not ready?

**Technical, check current documentation before choosing**
1. Firestore against Firebase SQL Connect: offline behaviour, reporting queries, cost.
2. Printing from a PWA to the store's printer.
3. The current Coretax XML templates for faktur keluaran and for pooled retail sales.
4. Backups, exports and how long records must be kept.

## 12. References

- Mockup canvas: https://claude.ai/artifact/AjnrhAdd8gQbCrHLMLPHdG
- Commission agreement draft, "Perjanjian Komisi Penjualan": https://claude.ai/artifact/NB8NYfnzDrWQe6TsXeV1ti
- Project files: "260801 PRICELIST AUG 3.pdf" (Wijaya plywood Grade A, prices include PPN and exclude freight), "INDO HPL OKTOBER 2026.pdf", "laporan-stok-aktual-20261013.xlsx", "claude/cash-and-stock-policy-2026-09.md", "claude/hpl-restock-plan-2026-09.md".
- Regulations named above: PMK 131/2024, PMK 11/2025, PER-11/PJ/2025 (last amended by PER-12/PJ/2026), PMK 81/2024, PMK 168/2023, UU PPN Pasal 9(9), UU PPh Pasal 17 and 31E, PP 20/2026.
- Sources read on 5 Dec 2026: pajak.go.id, DDTCNews, Ortax, Pajakku, Online-Pajak.

## First message to give Claude Code

"Read the build brief pos-app-build-brief-2026-12 in this project. Ask me the Phase 0 questions first. Then propose the database choice, the data model and a Phase 1 plan, and wait for my approval before writing code."
