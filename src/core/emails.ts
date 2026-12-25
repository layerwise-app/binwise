import type { Mail } from './context';
import { formatAmount } from './qty';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Table layout and inline styles, because mail apps ignore most other CSS. */
function layout(options: { heading: string; body: string; button: { label: string; url: string }; footer: string }): string {
  const mono = "Menlo,Consolas,'Courier New',monospace";
  return `<!doctype html><html lang="en"><body style="margin:0;background:#f1f3f5;padding:24px 12px;font-family:Helvetica,Arial,sans-serif;color:#0c0f12">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #cfd5da">
<tr><td style="padding:16px 24px;border-bottom:1px solid #0c0f12;font:700 13px ${mono};letter-spacing:.02em">BINWISE</td></tr>
<tr><td style="padding:28px 24px 8px;font-size:21px;line-height:27px;font-weight:700">${options.heading}</td></tr>
<tr><td style="padding:0 24px 20px;font-size:15px;line-height:23px">${options.body}</td></tr>
<tr><td style="padding:0 24px 28px"><a href="${escapeHtml(options.button.url)}" style="display:inline-block;background:#0c0f12;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:12px 18px">${escapeHtml(options.button.label)}</a></td></tr>
<tr><td style="padding:14px 24px;border-top:1px solid #cfd5da;font-size:12px;line-height:18px;color:#55606a">${options.footer}</td></tr>
</table></td></tr></table></body></html>`;
}

export function invitationMail(input: { to: string; workspace: string; invitedBy: string; role: string; url: string; days: number }): Mail {
  const workspace = oneLine(input.workspace);
  const invitedBy = oneLine(input.invitedBy);
  const can = {
    owner: 'You\u2019ll be able to manage everything, including people.',
    manager: 'You\u2019ll be able to manage items, orders, counts and settings.',
    staff: 'You\u2019ll be able to record stock movements and count shelves.'
  }[input.role] ?? '';
  const as = { owner: 'an owner', manager: 'a manager' }[input.role] ?? 'staff';
  const footer = `The link works once and expires in ${input.days} days. If you didn\u2019t expect it, you can ignore this email.`;
  return {
    to: input.to,
    subject: `${invitedBy} invited you to ${workspace} on Binwise`,
    html: layout({
      heading: `Join ${escapeHtml(workspace)}`,
      body: `${escapeHtml(invitedBy)} invited you to track stock together as <b>${as}</b>. ${can}`,
      button: { label: 'Accept the invitation', url: input.url },
      footer
    }),
    text: `${invitedBy} invited you to ${workspace} on Binwise as ${as}. ${can}\n\nAccept the invitation: ${input.url}\n\n${footer}`
  };
}

export function lowStockMail(input: {
  to: string; workspace: string; sku: string; name: string; unit: string;
  onHand: number; minQty: number; supplier: string | null; leadDays: number | null; url: string; settingsUrl: string;
}): Mail {
  const left = formatAmount(input.onHand, input.unit);
  const minimum = formatAmount(input.minQty, input.unit);
  const supplier = input.supplier
    ? `${input.supplier} usually delivers in ${input.leadDays} ${input.leadDays === 1 ? 'day' : 'days'}.`
    : 'No supplier is set for this item.';
  const cell = 'padding:9px 0;border-bottom:1px solid #dfe3e7;font-size:14px';
  const row = (label: string, value: string, tag = '') =>
    `<tr><td style="${cell};color:#55606a">${label}</td><td align="right" style="${cell};font-family:Menlo,Consolas,monospace">${value}${tag}</td></tr>`;
  const tag = ` <span style="background:#ff5c00;color:#0c0f12;font-weight:700;padding:2px 6px;margin-left:6px">${input.onHand === 0 ? 'OUT' : 'LOW'}</span>`;
  return {
    to: input.to,
    subject: input.onHand === 0 ? `Out of stock: ${oneLine(input.sku)}` : `Low stock: ${oneLine(input.sku)}, ${left} left`,
    html: layout({
      heading: escapeHtml(input.name),
      body: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px">${row('SKU', escapeHtml(input.sku))}${row('On hand', left, tag)}${row('Minimum', minimum)}</table>${escapeHtml(supplier)}`,
      button: { label: 'See the item', url: input.url },
      footer: `You asked for low-stock notices from ${escapeHtml(oneLine(input.workspace))}. You get one per item until its stock recovers. <a href="${escapeHtml(input.settingsUrl)}" style="color:#0c0f12">Turn them off</a>`
    }),
    text: `${input.name} (${input.sku})\n\nOn hand: ${left}\nMinimum: ${minimum}\n${supplier}\n\nSee the item: ${input.url}\n\nYou asked for low-stock notices from ${oneLine(input.workspace)}. You get one per item until its stock recovers. Turn them off: ${input.settingsUrl}`
  };
}
