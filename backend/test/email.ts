/** Emails + tiered deposits. Run: rm -rf .wrangler && npx wrangler d1 migrations apply kontena --local && npx tsx test/email.ts */
import { getPlatformProxy } from "wrangler";
import * as o from "../src/lib/orders";
import { uid } from "../src/lib/util";

const { env } = await getPlatformProxy<any>();
const sent: any[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init: any) => {
  if (String(url).includes("api.resend.com")) { sent.push(JSON.parse(init.body)); return new Response("{}", { status: 200 }); }
  return realFetch(url, init);
}) as any;
const E = { ...env, PLATFORM_FEE_PERCENT: "1.5", DEPOSIT_PERCENT: "30", USD_NGN: "1500", USD_GHS: "15", PAYSTACK_SECRET_KEY: "x", FOSSAPAY_API_KEY: "x",
  RESEND_API_KEY: "re_test", APP_URL: "https://kontena.store/app", ESCROW_CONTRACT_ID: undefined, ESCROW_OPERATOR_SECRET: undefined };
const db: D1Database = E.DB;
let fails = 0;
const eq = (n: string, a: unknown, b: unknown) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) fails++; console.log(ok ? "PASS" : "FAIL", n, ok ? "" : `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };

const t = Math.floor(Date.now() / 1000);
const [buyer, vend, store, prod] = [uid(), uid(), uid(), uid()];
await db.prepare("INSERT INTO users (id,email,name,role,created_at) VALUES (?,?,?,?,?)").bind(buyer, "buyer@t.co", "Ada", "customer", t).run();
await db.prepare("INSERT INTO users (id,email,role,created_at) VALUES (?,?,?,?)").bind(vend, "v@t.co", "vendor", t).run();
await db.prepare("INSERT INTO stores (id,owner_id,slug,name,created_at) VALUES (?,?,?,?,?)").bind(store, vend, "s" + store.slice(0, 6), "Li Wei Trading", t).run();
await db.prepare("INSERT INTO products (id,store_id,name,price_cents,min_qty,lead_days,created_at) VALUES (?,?,?,?,?,?,?)").bind(prod, store, "Bags", 100000, 1, 14, t).run();

// tiers
const first = await o.createOrder(E, buyer, { storeId: store, items: [{ productId: prod, qty: 1 }] });
eq("new supplier: 10% deposit", [first.deposit_pct, first.deposit_cents, first.balance_cents], [10, 10000, 90000]);
for (let i = 0; i < 3; i++) await db.prepare("UPDATE orders SET status='delivered' WHERE id=?").bind((await o.createOrder(E, buyer, { storeId: store, items: [{ productId: prod, qty: 1 }] })).id).run();
eq("3 completed: 20%", await o.depositPercentFor(E, vend), 20);
for (let i = 0; i < 7; i++) await db.prepare("UPDATE orders SET status='delivered' WHERE id=?").bind((await o.createOrder(E, buyer, { storeId: store, items: [{ productId: prod, qty: 1 }] })).id).run();
eq("10 completed: full 30%", await o.depositPercentFor(E, vend), 30);
const bad = await o.createOrder(E, buyer, { storeId: store, items: [{ productId: prod, qty: 1 }] });
await db.prepare("UPDATE orders SET status='refunded' WHERE id=?").bind(bad.id).run();
await o.addEvent(E, bad.id, "inspection_failed", "x");
eq("a failed inspection drops the tier", await o.depositPercentFor(E, vend), 20);

// emails
const ord = await o.createOrder(E, buyer, { storeId: store, items: [{ productId: prod, qty: 2 }] });
await o.markPaymentFailed(E, ord.id, "Card declined", "ps:ref1");
await o.markPaymentFailed(E, ord.id, "Card declined", "ps:ref1");
eq("failed email sent once", sent.filter((m) => m.subject.includes("didn't go through")).length, 1);
await o.markFunded(E, ord.id, "card");
await o.markFunded(E, ord.id, "card");
eq("paid email once", sent.filter((m) => m.subject.includes("Payment received")).length, 1);
eq("escrow email once", sent.filter((m) => m.subject.includes("in escrow")).length, 1);
eq("sent to buyer", sent[0].to, ["buyer@t.co"]);
eq("link goes to the order", sent.every((m) => m.html.includes(`#/order/${ord.id}`)), true);
eq("deposit % shown matches order", sent.find((m) => m.subject.includes("Payment received")).html.includes("About 20%"), true);
const log = await db.prepare("SELECT kind,status FROM email_log WHERE order_id=? ORDER BY created_at, rowid").bind(ord.id).all<any>();
eq("log", log.results.map((r: any) => r.kind + ":" + r.status), ["order_failed:sent", "order_paid:sent", "escrow_locked:sent"]);
const noKey = { ...E, RESEND_API_KEY: undefined };
const ord2 = await o.createOrder(noKey, buyer, { storeId: store, items: [{ productId: prod, qty: 1 }] });
await o.markFunded(noKey, ord2.id, "card");
eq("no key: skipped, no crash", (await db.prepare("SELECT status FROM email_log WHERE order_id=?").bind(ord2.id).all<any>()).results.every((r: any) => r.status === "skipped"), true);
console.log(fails ? `${fails} FAILED` : "ALL PASS"); process.exit(fails ? 1 : 0);
