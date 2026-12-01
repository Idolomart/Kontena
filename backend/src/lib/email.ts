/**
 * Transactional email through Resend (https://resend.com). Set the secret RESEND_API_KEY and verify the sending domain.
 * Without a key every send is skipped (and logged), so local tests and sandbox deploys keep working.
 * Each email is recorded in email_log with a dedupe key, so a repeated webhook or cron retry never sends twice.
 * Nothing here ever throws into the payment path.
 */
import type { Env } from "./env";
import { now, uid } from "./util";

type Row = { id: string; ref: string; buyer_id: string; total_cents: number; deposit_cents: number; balance_cents: number; deposit_pct: number | null;
  pay_currency: string | null; pay_amount_minor: number | null; funding: string | null; store_id: string };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const paid = (r: Row) => r.pay_currency === "NGN" && r.pay_amount_minor ? `₦${(r.pay_amount_minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`
  : r.pay_currency === "GHS" && r.pay_amount_minor ? `GH₵${(r.pay_amount_minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}` : usd(r.total_cents);

function shell(title: string, lead: string, rows: [string, string][], cta: { label: string; url: string }, tone: "ok" | "bad" | "info", note = "") {
  const accent = tone === "bad" ? "#D92D20" : tone === "ok" ? "#1FA463" : "#FF5B14";
  const tr = rows.map(([k, v]) => `<tr><td style="padding:10px 0;color:#6B6E76;font-size:14px;border-bottom:1px solid #F0F0EC">${esc(k)}</td><td align="right" style="padding:10px 0;font-weight:700;font-size:14px;border-bottom:1px solid #F0F0EC">${v}</td></tr>`).join("");
  return `<!doctype html><html><body style="margin:0;background:#F7F7F5;font-family:Inter,Arial,sans-serif;color:#101114">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%">
<tr><td style="padding:0 0 18px"><span style="display:inline-block;background:#FF5B14;color:#fff;font-weight:800;border-radius:10px;padding:6px 10px;font-size:15px">k</span> <span style="font-weight:800;font-size:20px;letter-spacing:-.04em;vertical-align:middle">kontena</span></td></tr>
<tr><td style="background:#fff;border-radius:22px;padding:32px">
<div style="width:46px;height:46px;border-radius:50%;background:${accent};color:#fff;font-size:24px;line-height:46px;text-align:center;font-weight:800">${tone === "bad" ? "!" : "✓"}</div>
<h1 style="font-size:26px;letter-spacing:-.04em;margin:18px 0 8px">${esc(title)}</h1>
<p style="font-size:15px;line-height:1.55;color:#4A4D55;margin:0 0 20px">${lead}</p>
<table width="100%" cellpadding="0" cellspacing="0">${tr}</table>
${note ? `<p style="font-size:13px;line-height:1.5;color:#6B6E76;margin:18px 0 0">${note}</p>` : ""}
<p style="margin:26px 0 0"><a href="${esc(cta.url)}" style="display:inline-block;background:#101114;color:#fff;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:999px;font-size:15px">${esc(cta.label)}</a></p>
</td></tr>
<tr><td style="padding:18px 8px;font-size:12px;color:#8A8D94;line-height:1.5">You are receiving this because you placed an order on Kontena. Questions? Reply to this email.</td></tr>
</table></td></tr></table></body></html>`;
}

async function send(env: Env, o: Row, kind: string, dedupe: string, subject: string, html: string, text: string) {
  try {
    const u = await env.DB.prepare("SELECT email,name FROM users WHERE id=?").bind(o.buyer_id).first<{ email: string; name: string }>();
    if (!u?.email) return;
    const claimed = await env.DB.prepare("INSERT OR IGNORE INTO email_log (id,user_id,order_id,kind,dedupe,status,created_at) VALUES (?,?,?,?,?,'skipped',?)")
      .bind(uid(), o.buyer_id, o.id, kind, dedupe, now()).run();
    if (!(claimed.meta.changes ?? 0)) return; // already handled
    let status = "skipped";
    if (env.RESEND_API_KEY) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: env.EMAIL_FROM ?? "Kontena <orders@kontena.store>", to: [u.email], subject, html, text, reply_to: env.EMAIL_REPLY_TO }),
      });
      status = res.ok ? "sent" : "failed";
      if (!res.ok) console.error("email failed", kind, res.status, (await res.text()).slice(0, 200));
    } else console.log("email skipped (no RESEND_API_KEY):", kind, u.email);
    await env.DB.prepare("UPDATE email_log SET status=? WHERE order_id=? AND kind=? AND dedupe=?").bind(status, o.id, kind, dedupe).run();
  } catch (e) {
    console.error("email error", kind, e);
  }
}

const load = (env: Env, id: string) => env.DB.prepare("SELECT o.*, s.name AS store_name FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.id=?").bind(id).first<Row & { store_name: string }>();
const link = (env: Env, id: string) => `${env.APP_URL}/#/order/${id}`;

/** Payment arrived. */
export async function emailOrderPaid(env: Env, orderId: string) {
  const o = await load(env, orderId); if (!o) return;
  const dep = o.deposit_pct ?? Number(env.DEPOSIT_PERCENT);
  await send(env, o, "order_paid", "1", `Order ${o.ref} confirmed. Payment received`,
    shell("Payment received", `Your order from <b>${esc(o.store_name)}</b> is confirmed. We have your payment and the supplier has been asked to accept it.`,
      [["Order", esc(o.ref)], ["Supplier", esc(o.store_name)], ["You paid", esc(paid(o))], ["Order value", usd(o.total_cents)]],
      { label: "View your order", url: link(env, o.id) }, "ok",
      `If the supplier doesn't accept within 3 days you get a full refund. About ${dep}% (${usd(o.deposit_cents)}) is released to them on accept; the other ${usd(o.balance_cents)} stays locked until inspection.`),
    `Payment received for ${o.ref} (${paid(o)}). View: ${link(env, o.id)}`);
}

/** Payment did not go through. `key` makes each distinct failed attempt send once. */
export async function emailOrderFailed(env: Env, orderId: string, reason: string, key: string) {
  const o = await load(env, orderId); if (!o) return;
  await send(env, o, "order_failed", key, `Payment for order ${o.ref} didn't go through`,
    shell("Payment failed", `We couldn't complete the payment for your order from <b>${esc(o.store_name)}</b>. You haven't been charged for it, or any amount taken will be returned.`,
      [["Order", esc(o.ref)], ["Amount", usd(o.total_cents)], ["Reason", esc(reason)]],
      { label: "Try again", url: link(env, o.id) }, "bad",
      "Your cart is saved. You can retry with another card or your Naira wallet."),
    `Payment for ${o.ref} failed: ${reason}. Retry: ${link(env, o.id)}`);
}

/** Funds are now held in escrow. `txUrl` is the Stellar explorer link when the escrow is on-chain. */
export async function emailEscrowLocked(env: Env, orderId: string, txUrl?: string) {
  const o = await load(env, orderId); if (!o) return;
  const rows: [string, string][] = [["Order", esc(o.ref)], ["Held in escrow", usd(o.total_cents)], ["Locked until inspection", usd(o.balance_cents)]];
  if (txUrl) rows.push(["On Stellar", `<a href="${esc(txUrl)}" style="color:#FF5B14">View transaction</a>`]);
  await send(env, o, "escrow_locked", "1", `Your money is now in escrow for ${o.ref}`,
    shell("Funds are in escrow", `Your payment for <b>${esc(o.store_name)}</b> is held safely in escrow${txUrl ? ", recorded on the Stellar network" : ""}. The supplier can't touch the locked balance until the goods are inspected.`,
      rows, { label: "Track this order", url: link(env, o.id) }, "info"),
    `Funds for ${o.ref} are in escrow.${txUrl ? ` ${txUrl}` : ""} ${link(env, o.id)}`);
}
