# Retrocycle POC — Checkout-linked cup model

> At checkout, the barista **taps the cup on a cafe phone**. The NFC tag opens **`/cup/{nfcTagValue}`**, which routes to checkout when the cup is available, **auto-registers the scan**, and sets **`currentCafeId`**. When Square sends a payment webhook, Retrocycle **auto-links only if the Square terminal's cafe matches that `currentCafeId`**. At return, the barista **taps the same tag** — the router sends **`IN_CIRCULATION`** cups to **`/return/{nfcTagValue}`** for deposit refund via **Square Refunds API** to the **customer's original card**.

## System lifecycle

How Retrocycle, **Square POS**, and **smartphone NFC** work together — from cafe setup through cup return and settlement.

### Overview (five phases)

```mermaid
flowchart LR
  A["① Setup"] --> B["② Checkout"]
  B --> C["③ Customer uses cup"]
  C --> D["④ Return"]
  D --> E["⑤ Settlement"]
  E -.->|"cup back in pool"| B
```

| Phase | Plain summary | Square | Smartphone NFC |
|-------|---------------|--------|----------------|
| **① Setup** | Admin registers cafes, encodes cup tags, connects Square + Stripe | Link location, webhook, terminal button | Tags encode `/cup/{id}` — one URL for checkout and return |
| **② Checkout** | Barista taps cup on phone → checkout + auto scan; customer pays on terminal | Terminal collects $1 + $0.20; webhook records sale | NFC opens `/cup/{id}` → checkout when cup is available |
| **③ In use** | Customer carries the cup | — | — |
| **④ Return** | Customer brings cup to cafe; barista taps tag; deposit refunds to original card | Square Refunds API | Same tag → `/cup/{id}` routes to return when cup is in circulation |
| **⑤ Settlement** | Retrocycle and cafe settle surcharge share | — | — (Stripe Connect, admin only) |

**Money:** deposit **in** and **out** via **Square** · surcharge share via **Stripe Connect**.

---

### ① Setup — once per cafe

```mermaid
flowchart TB
  ADM["Admin"] --> CAFE["Create cafe in Retrocycle"]
  CAFE --> CUPS["Provision cups + NFC tag URLs"]
  CAFE --> SQ["Square: link location ID"]
  SQ --> WH["Register webhook → /api/webhooks/square"]
  SQ --> BTN["Create Retrocycle terminal button in catalog"]
  CAFE --> ST["Stripe Connect onboarding per cafe"]
  CUPS --> TAG["Physical tag encoded once:<br/>https://app/cup/{cup-id}"]
```

**Summary:** Ops wires each cafe to Square (where payments happen) and Stripe (where surcharge is settled later). Each reusable cup gets a unique NFC tag URL at **`/cup/{id}`** — one encoded URL routes to checkout or return based on cup status. No app install required; any smartphone can read the tag.

| Step | Page / API |
|------|------------|
| Create cafe | `/admin/cafes` |
| NFC cups | `/admin/cups` |
| Square config | `/admin/square` · webhook `POST /api/webhooks/square` |
| Stripe Connect | `/admin/stripe` |
| Cup NFC router | `/cup/{nfcTagValue}` · optional `?cafeId=` for server-side scan |

---

### ② Checkout — Square POS + barista phone (every sale)

Square Terminal **cannot** read cup NFC tags. Retrocycle uses a **barista smartphone** for the cup, and **Square** for payment.

```mermaid
sequenceDiagram
  autonumber
  participant Tag as Cup NFC tag
  participant Phone as Barista smartphone
  participant RC as Retrocycle app
  participant Terminal as Square Terminal
  participant Square as Square

  Note over Tag,Phone: Step A — Barista taps cup (NFC opens /cup/{cup-id})
  Tag->>Phone: NDEF URL → /cup/{cup-id}
  Phone->>RC: GET /cup/{cup-id}
  RC->>RC: Cup AVAILABLE → redirect /checkout<br/>auto POST /api/checkout/scan
  RC->>RC: cup.currentCafeId = this cafe<br/>CheckoutCupScan = PENDING

  Note over Terminal,Square: Step B — POS payment (Square)
  Terminal->>Square: Coffee + Retrocycle line item ($1.00 + $0.20)
  Square->>Square: Customer pays on terminal
  Square->>RC: Webhook payment.updated
  RC->>RC: Create PosSaleEvent + ledger entries

  Note over RC: Step C — Link cup ↔ payment (automatic)
  RC->>RC: If terminal cafe = cup.currentCafeId<br/>set PosSaleEvent.cupId
  Phone->>RC: Poll /api/checkout/status → LINKED
  Note over Phone: Hand cup to customer
```

**Summary:**

1. **Smartphone (barista):** Tap cup on phone → tag opens `/cup/{id}` → checkout page with scan **auto-registered** (cafe remembered on phone).
2. **Square Terminal (POS):** Normal sale + Retrocycle button → customer pays deposit + surcharge on the terminal.
3. **Retrocycle (webhook):** Records the sale, then **auto-links** the cup to that Square payment when the terminal’s cafe matches the cup’s `currentCafeId`.
4. **Ledger:** Deposit/surcharge collected entries are written when Square payment completes (even before link); `cupId` is set when linking succeeds.

| Role | Device | What they do |
|------|--------|--------------|
| Barista | Smartphone | Tap cup NFC → `/cup/{tag}` → checkout + auto scan |
| Customer | Square Terminal | Pays with card / Apple Pay |
| Retrocycle | Server | Cup router + webhook auto-link |
| Local demo | Browser | Open `/cup/demo-cup-001` or `/admin/square` → **Simulate terminal sale** |

---

### ③ In circulation

```mermaid
flowchart LR
  CUP["Cup IN_CIRCULATION"] --> CUST["Customer carries cup<br/>to coffee shop, office, etc."]
```

**Summary:** No scanning required while the cup is in use. Retrocycle already knows which Square payment holds the deposit (via linked `PosSaleEvent`).

---

### ④ Return — barista smartphone NFC + Square refund

When the customer brings the cup back, the **barista** scans the NFC tag on a cafe phone and confirms return. The deposit still refunds to the **customer’s original Square payment** — not to the barista.

```mermaid
sequenceDiagram
  autonumber
  participant Cust as Customer
  participant Tag as Cup NFC tag
  participant Phone as Barista smartphone
  participant RC as Retrocycle app
  participant Square as Square Refunds API

  Cust->>Tag: Returns cup to counter
  Tag->>Phone: Barista taps cup → /cup/{cup-id}
  Phone->>RC: Cup IN_CIRCULATION → redirect /return/{cup-id}
  Phone->>RC: Show linked checkout transaction
  Phone->>RC: POST /api/nfc-read (barista confirms return)
  RC->>RC: ReturnEvent · cup → AVAILABLE
  RC->>Square: Refund $1.00 deposit to original payment
  Note over Square: Money back to customer's card/wallet
  RC->>RC: Refund ledger entries
```

**Summary:**

1. **Customer:** Hands the cup to the barista — no phone required.
2. **Barista smartphone:** Tap the cup tag — same `/cup/{id}` URL routes to return when the cup is out with a customer.
3. **Retrocycle:** Looks up the linked Square payment from checkout, records the return.
4. **Square:** Refunds the **$1.00 deposit** to the card used at checkout — customer does not enter card details on the return page.
5. **Any participating cafe** can accept the return; refund still uses the **original checkout payment**.

| Step | Who | Page / API |
|------|-----|------------|
| Cup handed in | Customer → barista | — |
| NFC tap | Barista phone | `/cup/{tag}` → `/return/{tag}` when in circulation |
| Confirm return | Barista | `POST /api/nfc-read` |
| Deposit refund | Square → customer | Square Refunds API (simulated locally if no Square keys) |

---

### ⑤ Settlement — Retrocycle ↔ cafe (periodic, admin)

```mermaid
flowchart TB
  ADM["Admin"] --> RPT["Generate settlement report<br/>/admin/settlements"]
  RPT --> NET{"Net balance?"}
  NET -->|Cafe owes Retrocycle| CHK["Stripe Checkout"]
  NET -->|Retrocycle owes cafe| TRF["Stripe Connect transfer"]
  NET -->|Zero| DONE["Mark settled"]
```

**Summary:** Square handled the customer’s deposit at checkout and return. **Stripe Connect** only settles the **$0.20 surcharge share** (and related ledger balances) between the cafe and Retrocycle — not the customer deposit.

---

### Who uses which device?

```mermaid
flowchart TB
  subgraph devices ["Devices in the loop"]
    T["Square Terminal<br/>POS payment only"]
    BP["Barista phone<br/>checkout + return scan"]
    SRV["Retrocycle server<br/>linking, ledger, refunds"]
  end

  T -->|"payment + webhook"| SRV
  BP -->|"checkout scan + return confirm"| SRV
  SRV -->|"Refunds API"| T
```

| Integration | Reads NFC? | Role |
|-------------|------------|------|
| **Square Terminal** | No | Collect deposit + surcharge; send webhooks |
| **Barista smartphone** | Yes (checkout + return URLs) | Register cup at checkout; scan cup and confirm return |
| **Retrocycle app** | — | Glue: link cup ↔ Square payment; ledger; settlement |

---

### Lifecycle at a glance (APIs)

| Phase | Who | Primary APIs / pages | Outcome |
|-------|-----|----------------------|---------|
| **① Setup** | Admin | `/admin/cafes`, `/admin/square`, `/admin/stripe`, `/admin/cups` | Cafe ready for sales |
| **② Checkout** | Barista + customer | `/cup/{tag}`, `/api/checkout/scan`, `/api/webhooks/square` | Cup linked to Square payment |
| **③ In use** | Customer | — | Cup in circulation |
| **④ Return** | Barista (cafe phone) | `/cup/{tag}` → `/return/{tag}`, `/api/nfc-read` | Deposit refunded to customer; cup back in pool |
| **⑤ Settlement** | Admin | `/admin/settlements`, `/api/settlements/*` | Surcharge share settled via Stripe |

**Money rails:** deposit collected and refunded through **Square** · surcharge settled between cafe and Retrocycle through **Stripe Connect**.

## Stack

- Next.js App Router + TypeScript + Tailwind
- Prisma ORM → PostgreSQL / Supabase
- Square Terminal webhooks + Catalog API (checkout)
- Stripe Connect Express (settlement)
- Vercel-compatible deployment

## Checkout-linked flow

1. Barista taps cup on phone → **`/cup/{nfcTagValue}`** → checkout + **auto-registers scan**
2. Barista sells coffee on Square Terminal + **Retrocycle Cup Deposit/Surcharge** ($1.00 + $0.20)
3. Square webhook → Retrocycle creates `PosSaleEvent` and **auto-links only when terminal cafe = cup `currentCafeId`**
4. Customer receives that cup
5. Customer brings cup back to **any participating cafe**
6. **Barista** taps same tag → router sends **`IN_CIRCULATION`** cups to return flow → confirms return
7. Return uses linked transaction → **Square deposit refund** to original card + Stripe Connect ledger reconciliation
8. Periodic settlement reports at `/admin/settlements` → **Stripe Connect** collects or pays net balance

Manual daily POS entry (`/admin/daily-activity`) remains for Toast/Clover/Manual cafes.

## Square + Stripe: is automated refund possible?

**Yes**, with this split of responsibilities:

| Action | System | How |
|--------|--------|-----|
| Collect deposit at checkout | **Square Terminal** | Customer pays on terminal; Retrocycle stores `externalPaymentId` on `PosSaleEvent` |
| Tie cup to transaction | **Retrocycle + Square webhook** | Scan sets `currentCafeId`; webhook links only when Square location cafe matches |
| Refund deposit at return | **Square Refunds API** | Partial refund on linked `externalPaymentId` → original card/wallet |
| Surcharge settlement | **Stripe Connect** | Periodic Checkout or transfer; post-refund reconciliation logged in ledger |

Stripe Connect **cannot** refund a Square charge directly. It records cafe/Retrocycle obligations after Square completes the customer refund.

## Square Terminal integration

1. Create a cafe with POS provider **Square**
2. Open `/admin/square`
3. Link the cafe to a **Square location ID**
4. Click **Create terminal button in Square** (Catalog API → `$1.20` item)
5. Register webhook URL in Square Developer Dashboard:
   - `https://{app-domain}/api/webhooks/square`
   - Events: `payment.updated`, `order.updated`
6. Barista adds the Retrocycle button to a sale on the terminal
7. On payment completion, Retrocycle creates:
   - `PosSaleEvent` (unassigned until cup scan)
   - Incremented `CafeDailyActivity` for that day
   - Ledger entries (`DEPOSIT_COLLECTED_BY_CAFE`, `SURCHARGE_COLLECTED_BY_CAFE`)
8. Barista taps cup at checkout — NFC opens `/cup/{nfcTagValue}` (no separate checkout URL needed)

Use **Simulate terminal sale** on `/admin/square` to test without a physical terminal.

## Cup NFC router (`/cup/{nfcTagValue}`)

Physical tags encode **one URL**. Retrocycle routes by cup status:

| Cup status | Router action |
|------------|----------------|
| **AVAILABLE** (in pool) | Redirect to `/checkout/{id}?autoScan=1` and **auto-register** checkout scan |
| **IN_CIRCULATION** (with customer) | Redirect to `/return/{id}` |
| **LOST / RETIRED** | Show error page |
| **Unknown tag** | Auto-register cup (first tap), then checkout flow |

**Cafe on barista phone:** select checkout cafe once on the checkout page — it is saved in browser storage and reused on every scan. Optional: append `?cafeId={uuid}` to `/cup/{id}` for server-side scan registration before redirect (useful for per-cafe phone bookmarks).

Direct URLs `/checkout/{id}` and `/return/{id}` still work for testing and manual fallback.

## Checkout cup scan (NFC auto-link)

Square Terminal cannot read custom NFC tags. Retrocycle bridges the gap with **`/cup/{nfcTagValue}`**:

1. Barista taps cup on a **cafe phone** → browser opens `/cup/{nfcTagValue}`
2. Router redirects to checkout and **auto-registers** `POST /api/checkout/scan` (sets `currentCafeId`, pending `CheckoutCupScan`)
3. Barista completes Square Terminal sale with Retrocycle line item **at the same cafe**
4. Square `payment.updated` webhook → Retrocycle creates `PosSaleEvent` → links **only if** the Square terminal's cafe matches the cup's `currentCafeId`
5. Checkout page polls until linked; then hand cup to customer

If payment already completed before scan, registering the scan links to the recent unassigned sale immediately. Manual link fallback remains on the checkout page.

Admin guide: `/admin/checkout`

### API

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/checkout/scan` | Register cup scan (auto from cup router / checkout page) |
| GET | `/api/checkout/status?nfcTagValue=` | Poll link status |
| POST | `/api/checkout/assign` | Manual link fallback |

## Stripe Connect integration

Square collects deposit + surcharge at the terminal. **Stripe Connect handles settlement only** — moving Retrocycle's surcharge share after the fact.

1. Open `/admin/stripe` and **Connect with Stripe** for each cafe (Express onboarding)
2. Register Stripe webhook: `https://{app-domain}/api/webhooks/stripe`
   - Events: `account.updated`, `checkout.session.completed`, `transfer.created`
3. Generate a draft settlement at `/admin/settlements`
4. Click **Collect via Stripe Checkout** when the cafe owes Retrocycle (positive net balance)
5. Click **Pay cafe via Stripe Connect transfer** when Retrocycle owes the cafe (negative net balance)

| Net settlement | Stripe action |
|----------------|---------------|
| **> 0** (cafe owes Retrocycle) | Stripe Checkout session → cafe pays platform |
| **< 0** (Retrocycle owes cafe) | Stripe Connect **transfer** to cafe's connected account |
| **= 0** | Mark settled, no payment |

## End-to-end transaction flow

Detailed view of the same lifecycle with system boundaries. See **System lifecycle** above for the simplified version.

```mermaid
flowchart TB
  subgraph setup ["① One-time setup"]
    direction TB
    A1["Admin: create cafe<br/>(POS = Square)"] --> A2["Admin: /admin/square<br/>link Square location ID"]
    A2 --> A3["Retrocycle → Square Catalog API<br/>terminal button · $1.20"]
    A3 --> A4["Square Dashboard: webhook<br/>→ /api/webhooks/square"]
    A1 --> A6["Admin: /admin/stripe<br/>Stripe Connect Express onboarding"]
    A6 --> A7["Stripe Dashboard: webhook<br/>→ /api/webhooks/stripe"]
    A5["Admin: /admin/cups<br/>NFC tag URLs"] -.-> A4
  end

  subgraph scanFirst ["② Barista phone — scan first"]
    direction TB
    D4["/cup/{nfcTagValue}<br/>→ checkout + auto scan"] --> D4B["cup.currentCafeId = cafe<br/>CheckoutCupScan PENDING"]
  end

  subgraph squareTerminal ["③ Square Terminal — payment"]
    direction TB
    B1["Barista rings up coffee"] --> B2["Tap Retrocycle Cup Deposit/Surcharge"]
    B2 --> B3["Customer pays on terminal<br/>$1.00 deposit + $0.20 surcharge"]
    B3 --> B4["Square order + payment COMPLETED"]
  end

  subgraph squarePlatform ["④ Square → Retrocycle webhook"]
    direction TB
    C1["Square stores order & payment"] --> C2["Webhook POST<br/>payment.updated / order.updated"]
    C2 --> C3["POST /api/webhooks/square"]
  end

  subgraph retrocycleLink ["⑤ Retrocycle — record + link"]
    direction TB
    D1["Create PosSaleEvent"] --> D2["Ledger + daily activity"]
    D2 --> D3["Auto-link if terminal cafe<br/>matches cup.currentCafeId"]
  end

  subgraph returnFlow ["⑥ Cup return — barista phone at counter"]
    direction TB
    F0["Customer returns cup to barista"] --> F1["Barista taps NFC → /cup/{nfcTagValue}<br/>→ /return/{nfcTagValue}"]
    F1 --> F2["POST /api/nfc-read"]
    F2 --> F3["Lookup PosSaleEvent by cupId"]
    F3 --> F4["Square Refunds API<br/>deposit → original card"]
    F4 --> F5["Ledger + Stripe reconciliation log"]
  end

  subgraph settlement ["⑦ Settlement — periodic"]
    direction TB
    G1["/admin/settlements<br/>POST /api/settlements"] --> G2["Stripe Checkout or transfer<br/>POST /api/settlements/{id}/stripe"]
  end

  setup --> scanFirst
  scanFirst --> squareTerminal
  B4 --> C1
  C3 --> D1
  D3 --> returnFlow
  D2 --> settlement
  F5 --> settlement
  F5 -.->|"cup AVAILABLE"| scanFirst
```

### Flow summary

| Phase | Where | What happens |
|-------|--------|----------------|
| **Setup** | Retrocycle + Square + Stripe | Link Square location, terminal button, Stripe Connect, NFC tags |
| **Checkout (scan)** | Barista phone | Tap cup → `/cup/{id}` → auto `POST /api/checkout/scan` |
| **Checkout (payment)** | Square Terminal | Retrocycle line item; cafe collects deposit + surcharge |
| **Checkout (link)** | Square webhook → Retrocycle | Auto-link when terminal cafe = `currentCafeId` |
| **Return** | Barista phone at any cafe | Tap cup → `/cup/{id}` → return; Square refunds deposit |
| **Settlement** | Stripe Connect | Periodic surcharge collection / cafe payouts |

**Manual fallback:** Toast/Clover/Manual cafes skip Square webhook phases; staff enter daily POS totals at `/admin/daily-activity` instead.

## Local demo (no NFC hardware)

After `npm run db:seed`, use the seeded cup **`demo-cup-001`**:

1. Open **`/cup/demo-cup-001`** — routes to checkout and auto-registers scan (select cafe once if prompted)
2. **`/admin/square`** → **Simulate terminal sale** for that cafe
3. Checkout page shows **linked** when webhook processing completes
4. Open **`/cup/demo-cup-001`** again — routes to return (cup is now in circulation)
5. Confirm return → deposit refund (simulated without Square keys)

## Setup

```bash
cp .env.example .env
npm run db:migrate   # or: npm run db:push
npm run db:seed
npm run dev
```

Set `SQUARE_*`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `NEXT_PUBLIC_APP_URL`.

## Routes

| Path | Purpose |
|------|---------|
| `/admin/cafes` | Create cafes, set POS provider |
| `/admin/square` | Link Square location, create terminal button, view POS events |
| `/admin/checkout` | Checkout scan workflow guide |
| `/cup/[nfcTagValue]` | **Primary NFC URL** — routes to checkout or return by cup status |
| `/checkout/[nfcTagValue]` | Checkout UI (direct URL / after cup router redirect) |
| `/admin/stripe` | Stripe Connect onboarding for cafes |
| `/admin/cups` | View pool, bulk-generate NFC URLs, export CSV |
| `/admin/daily-activity` | Manual POS totals (non-Square fallback) |
| `/return/[nfcTagValue]` | Barista phone — scan cup at return counter |
| `/admin/settlements` | Generate reports + collect/pay via Stripe Connect |
| `/admin/ledger` | Audit: activity, POS sales, returns, ledger, events |
| `/admin/exceptions` | Unknown tags, duplicates, missing checkout link |

## NFC tags

Physical tags are encoded once (factory or ops) as NDEF URLs:

```
https://{app-domain}/cup/{unique-id}
```

**One URL for the full lifecycle:** at checkout the router opens checkout and auto-registers the scan; when the cup is out with a customer, the same tap opens return. The barista selects their checkout cafe once per phone (stored in browser).

Optional per-cafe phone bookmark: `https://{app-domain}/cup/{unique-id}?cafeId={cafe-uuid}` — server registers the scan before redirect (cafe ID fixed in the bookmark).

Cups can also self-register on first NFC tap if the tag is new to the database.

## Automated deposit refund (Square → customer, Stripe → ledger)

When a cup is returned, Retrocycle refunds the **$1.00 deposit** to the customer's **original payment method** — no card entry on the return page.

### How it works

| Step | System | Action |
|------|--------|--------|
| 1 | **Checkout scan** | `PosSaleEvent.cupId` links cup to Square `externalPaymentId` |
| 2 | **Return (NFC)** | Barista scans cup on cafe phone; confirms return with auto-refund (default) |
| 3 | **Match payment** | Resolve sale by **cupId** (deterministic when checkout scan completed) |
| 4 | **Square Refunds API** | Partial refund of deposit only to original card |
| 5 | **Retrocycle ledger** | `REFUND_OWED_TO_CUSTOMER` + `REFUND_PAID_BY_CAFE` |
| 6 | **Stripe Connect** | Reconciliation logged for settlement (Stripe does not charge customer) |

### Fallback when cup was not scanned at checkout

If no `PosSaleEvent` is linked to the cup, auto-refund is skipped and a `CUP_NOT_ASSIGNED_AT_CHECKOUT` exception is recorded. Staff can:

1. Provide Square order ID from receipt on the return page, or
2. Use **manual refund** (cash/register — ledger only)

## API

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/api/webhooks/square` | Square Terminal webhook receiver |
| POST | `/api/webhooks/stripe` | Stripe Connect webhook receiver |
| POST | `/api/checkout/scan` | Register cup scan (auto from cup router / checkout page) |
| POST | `/api/checkout/assign` | Manual link cup ↔ Square sale |
| PATCH | `/api/cafes/[cafeId]/square` | Link Square location to cafe |
| POST | `/api/cafes/[cafeId]/square` | Create Retrocycle catalog button in Square |
| POST | `/api/cafes/[cafeId]/stripe/connect` | Start Stripe Connect onboarding |
| POST | `/api/settlements/[id]/stripe` | Execute Stripe settlement (Checkout or transfer) |
| POST | `/api/square/simulate` | Simulate a terminal sale (dev/demo) |
| POST | `/api/daily-activity` | Manual cafe POS totals |
| POST | `/api/nfc-read` | Process return after barista scans cup |
| GET | `/api/pos-sales?unassigned=true` | Recent sales awaiting cup link |
| POST | `/api/settlements` | Generate settlement report |
