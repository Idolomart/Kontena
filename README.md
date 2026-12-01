# Kontena

Group buying, staged escrow and a naira wallet for small importers in Nigeria and Ghana, with the escrow enforced by a Soroban smart contract on Stellar.

Built for the Stellar Buildathon. Status: **testnet**. Payments run in sandbox mode.

- Site: https://kontena.store
- API: https://api.kontena.store
- Escrow contract (Stellar testnet): `CCSOFSGVJDGW6OQ7U444HCNUET5SFCNGJMNZB2F3NKFLENL6BOUMDIXA`

## The problem

Small importers pay overseas suppliers first and hope the goods arrive. Minimum order quantities put good prices out of reach for one trader, and when an order goes wrong there is nobody to chase.

## What Kontena does

1. **Buy together.** A supplier opens a group order on a product. Several traders join until the target quantity is met, and everyone can see who joined.
2. **Pay locally.** Buyers pay in naira or cedis (card, bank transfer, USSD, Mobile Money) or from a naira wallet inside the app. Naira is converted to USDC with a path payment on Stellar's built-in exchange, so the supplier is paid in dollars and the buyer never touches them.
3. **Escrow.** The payment is locked in a Soroban contract. On supplier accept, a deposit is released so the supplier can buy materials. The balance stays locked.
4. **Proof and inspection.** The supplier uploads photos and documents. If inspection passes, the balance is released. If it fails, or a deadline is missed, the locked balance goes back to the buyer.
5. **Messages.** Buyers and suppliers can chat before and during an order, and each user has one inbox.

### Deposit tiers

The share of an order released to the supplier on accept depends on the supplier's record:

| Supplier record | Deposit released on accept |
|---|---|
| Fewer than 3 completed orders | 10% |
| 3 to 9 completed orders | 20% |
| 10 or more completed orders | 30% |

The tier is stored on each order and passed to the contract as `deposit_bps`. Everything above the deposit stays locked until inspection. Some older pages in `docs/` still describe a flat 30/70 split.

### Order states

`awaiting_payment` → `funded` → `accepted` → `inspection` → `shipped` → `delivered`

Exits: `cancelled` (unpaid only) and `refunded` (failed inspection or a missed deadline). Cron runs every 15 minutes and refunds orders where the supplier did not accept in 3 days, or missed the ship-by date.

## How it uses Stellar

| Piece | What it does |
|---|---|
| Escrow contract (`contracts/escrow`) | Holds USDC per order. Functions: `fund`, `accept`, `release`, `refund`, `expire`, `get`. |
| Path payment | Converts naira to USDC with `pathPaymentStrictReceive` on Stellar's exchange. |
| Fee sponsorship | Kontena's operator key signs escrow steps and pays network fees, so users never hold XLM. |
| Supplier accounts | `ensureVendorAccount` creates a testnet account per supplier (derived key, 2 XLM reserve from the operator, USDC trustline) when they open a store or get their first order. |
| Passkeys | Payments, releases and withdrawals can be confirmed with a fingerprint or face (WebAuthn). |
| Explorer links | Each on-chain step shows a "View on Stellar" link to stellar.expert. |

### What the contract guarantees

- Money can only move to the order's `seller` or its `refund_to` address. No function pays Kontena.
- An order's amounts and addresses cannot be changed after it is funded, and the contract has no upgrade function.
- `expire` can be called by anyone once a deadline has passed, so deadline refunds still happen if Kontena's servers are down.

### What it does not guarantee

- Kontena's operator key (the contract `admin`) can accept on a custodial supplier's behalf, release the balance, and trigger the inspection-failed `refund`. The inspection decision is therefore made by Kontena or by the buyer, not by the contract.
- An order goes on-chain only when the supplier has a Stellar wallet. Otherwise it stays on the off-chain escrow in the app. The protection fee is always off-chain.
- On testnet, every supplier gets a Stellar account that Kontena creates and manages for them (created with their store, with the USDC trustline). Their keys are derived from the operator secret, so suppliers never see a seed phrase, and Kontena controls those accounts. On mainnet suppliers must bring their own wallet. Buyers do not need a Stellar account: naira orders are converted to USDC by Kontena's operator. A buyer can optionally set up a FossaPay USDC wallet.
- Withdrawing USDC that was paid straight to a supplier's Stellar account is not wired yet. Earnings paid through the in-app ledger can be withdrawn.

## Architecture

| Layer | Tech |
|---|---|
| App | Flutter (web and Android builds; iOS, macOS, Linux and Windows scaffolds are present). Riverpod, go_router, Dio. |
| Backend | Cloudflare Worker (Hono, TypeScript), D1 database, R2 media bucket, cron trigger every 15 minutes |
| Contract | Rust, Soroban SDK (`contracts/escrow`) |
| Auth and push | Firebase Auth (email, Google) and FCM |
| Payments | Paystack (naira and cedis), FossaPay (Stellar USDC wallets), Yellow Card sandbox adapter for the USDC off-ramp |
| Email | Resend (order paid, payment failed, escrow locked) |
| Site | Static landing, login, signup and terms pages in `site/`, with the web app built into `site/app` |

```
app/        Flutter app
backend/    Worker API, migrations, tests
contracts/  Soroban escrow contract
site/       Landing page and built web app
scripts/    Site build, APK build, Stellar testnet setup
docs/       FLOW.md, STELLAR.md, NAIRA_WALLET.md, ANDROID.md
```

## Run it

### Backend

```bash
cd backend
npm install
npx wrangler d1 migrations apply kontena --local
npx wrangler dev
```

Run the tests (reset the local D1 state between runs):

```bash
npx tsx test/escrow.ts
npx tsx test/chain.ts
npx tsx test/naira.ts
npx tsx test/email.ts
npx tsx test/messages.ts
npx tsx test/inbox.ts
```

Deploy:

```bash
npx wrangler d1 migrations apply kontena --remote
npx wrangler deploy
```

Secrets are set with `npx wrangler secret put NAME`: `PAYSTACK_SECRET_KEY`, `FOSSAPAY_API_KEY`, `FOSSAPAY_WEBHOOK_SECRET`, `ESCROW_OPERATOR_SECRET`, `RESEND_API_KEY`, and optionally `YELLOWCARD_API_KEY`, `YELLOWCARD_SECRET`, `FCM_SERVICE_ACCOUNT_JSON`, `PASSKEY_SECRET`. Other settings live in `backend/wrangler.toml` under `[vars]`.

### Escrow contract

```bash
rustup target add wasm32v1-none
cargo install --locked stellar-cli
cd contracts && cargo test          # 5 tests
cd .. && bash scripts/stellar/deploy-testnet.sh
```

The deploy script creates the test assets and liquidity pool, deploys the contract and prints the values to put in `wrangler.toml`.

### App

```bash
cd app
flutter pub get
flutter run -d chrome
```

Build the website with the web app inside it, then deploy:

```bash
bash scripts/build-site.sh
firebase deploy --only hosting
```

Android APK: see `docs/ANDROID.md`.

## Demo path

1. Set up a passkey in Profile.
2. As a buyer, open a store, join a group order, and pay from the naira wallet.
3. Open the order and tap **View on Stellar** to see the path payment and the `fund` call.
4. As the supplier, accept. The deposit is paid to the supplier's wallet.
5. Upload proof, then pass inspection to release the balance, or fail it to see the refund.

## Known limitations

- **Testnet and sandbox only.** The escrow contract, the USDC and NGN test assets, and Paystack run in test mode. No real money moves.
- **Off-ramp unverified.** The USDC to naira and cedi conversion (Yellow Card adapter, or a manual queue) has not been tested against a live account.
- **Compliance.** Holding customers' naira in a wallet is regulated activity in Nigeria. Before taking real money Kontena needs a licensed partner or licence, KYC tiers and legal review. The Terms and Privacy pages are drafts. See `docs/NAIRA_WALLET.md`.
- **Email.** Sending needs a verified sender domain in Resend and the `RESEND_API_KEY` secret. Without a key, sends are logged as skipped. Each email is sent once per order and event, so retest with a new order.
- **Static FX rates.** `USD_NGN` and `USD_GHS` are fixed values in `wrangler.toml`, not live rates.
- **Supplier bond not built.** The deposit tiers cap exposure to new suppliers, but there is no bond or slashing for a supplier who takes the deposit and disappears. That needs a contract change.
- **Android application ID** is still `com.example.kontena` and must change before a public release.

## Documentation

- `docs/FLOW.md`: product flow for buyers, suppliers and admins
- `docs/STELLAR.md`: how the contract, path payments and passkeys fit together
- `docs/NAIRA_WALLET.md`: wallet ledger model and set-up checklist
- `docs/ANDROID.md`: building and publishing the APK

## Team

Gideon Jeremiah Jones, software engineer and founder.
