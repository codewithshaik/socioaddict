/* The owner's own mailbox: new emails come into the Inbox, and an answer goes out only when the owner presses Send. */
import { createHash } from 'node:crypto';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { clean } from './gate.js';
import { now } from './db.js';
const fail = (status, m) => { throw Object.assign(new Error(m), { status }); };
/* Mailboxes that take an app password. Microsoft stopped accepting passwords for personal mail, so it is not in the list. */
const KNOWN = [[/^(gmail|googlemail)\.com$/, 'imap.gmail.com', 'smtp.gmail.com'], [/^(yahoo\.[a-z.]+|ymail\.com)$/, 'imap.mail.yahoo.com', 'smtp.mail.yahoo.com'], [/^(icloud|me|mac)\.com$/, 'imap.mail.me.com', 'smtp.mail.me.com', 587], [/^zoho(mail)?\.com$/, 'imap.zoho.com', 'smtp.zoho.com'], [/^zoho(mail)?\.in$/, 'imap.zoho.in', 'smtp.zoho.in']];
const HOST = /^(?=.{4,200}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i, ADDR = /^[^\s@<>"',;]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const imapOpts = m => ({ host: m.imap, port: m.imapPort ?? 993, secure: m.tls !== false, auth: { user: m.user || m.address, pass: m.pass }, logger: false, connectionTimeout: 20e3, greetingTimeout: 15e3, socketTimeout: 60e3, ...(m.tls === false ? { doSTARTTLS: false } : {}) });
const smtpOpts = m => { const port = m.smtpPort ?? 465; return { host: m.smtp, port, secure: m.tls !== false && port === 465, requireTLS: m.tls !== false && port !== 465, ignoreTLS: m.tls === false, auth: { user: m.user || m.address, pass: m.pass }, connectionTimeout: 20e3, greetingTimeout: 15e3, socketTimeout: 60e3, disableFileAccess: true, disableUrlAccess: true }; };
const why = e => e.authenticationFailed || e.code === 'EAUTH' ? 'The mailbox did not accept the address or the app password.' : 'The mail server did not answer. Check the server names and the internet connection.';
/** Newsletters, receipts and automatic answers are left out, so only people reach the Inbox. */
export const automatic = m => m.headers.has('list') || m.headers.has('list-unsubscribe') || m.headers.has('list-id') || (m.headers.has('auto-submitted') && m.headers.get('auto-submitted') !== 'no') || /^(bulk|list|junk)$/i.test(String(m.headers.get('precedence') ?? '')) || /^(no-?reply|do-?not-?reply|mailer-daemon|postmaster|notifications?|bounces?)\b/i.test(m.from?.value?.[0]?.address ?? '');
/** The new words only, without the older mails quoted below them. */
export const fresh = t => { t = String(t ?? '').replace(/\r/g, ''); const cut = [/\n\s*On [^\n]{5,200}(\n[^\n]{0,120})?wrote:\s*\n/, /\n-{2,}\s*Original Message\s*-{2,}/i, /\n_{10,}\s*\n\s*From:/, /\n>/].map(r => t.search(r)).filter(i => i > 0); return (cut.length ? t.slice(0, Math.min(...cut)) : t).replace(/\n{3,}/g, '\n\n').trim(); };

export function makeMail({ db, secrets, saveSecret, emit, practice, opts = {} }) {
  let pulling = null; const box = () => practice ? null : secrets().mail ?? null;
  async function open(m) { const c = new ImapFlow(imapOpts(m)); c.on('error', () => {}); try { await c.connect(); } catch (e) { fail(502, why(e)); } return c; }
  async function read() {
    const m = box(); if (!m) return; const c = await open(m); let n = 0;
    try {
      const lock = await c.getMailboxLock('INBOX', { readOnly: true });
      try {
        const ids = (await c.search({ since: new Date(Date.now() - 7 * 864e5) }, { uid: true }) || []).slice(-60);
        if (ids.length) for await (const x of c.fetch(ids, { uid: true, flags: true, envelope: true, internalDate: true, source: { start: 0, maxLength: 3e5 } }, { uid: true })) {
          const remote = x.envelope?.messageId || `${m.address}:${c.mailbox.uidValidity}:${x.uid}`; if (db.get("SELECT 1 x FROM talks WHERE kind='email' AND remote=?", remote)) continue; const p = await simpleParser(x.source, { skipImageLinks: true }); const from = p.from?.value?.[0]; if (!from?.address || from.address.toLowerCase() === m.address.toLowerCase() || automatic(p)) continue;
          const text = clean(fresh(p.text), 4000) || '(This email has no text.)', to = p.replyTo?.value?.[0]?.address || from.address; if (!ADDR.test(to)) continue;
          db.insert('talks', { kind: 'email', remote, account: m.address, platform: 'email', who: clean(from.name || from.address, 100), text, about: clean(p.subject, 200), addr: to, refs: clean([...(Array.isArray(p.references) ? p.references : p.references ? [p.references] : []), remote].join(' '), 2000), at: new Date(p.date ?? x.internalDate ?? Date.now()).toISOString(), state: x.flags.has('\\Answered') ? 'answered' : 'new' }); n++;
        }
      } finally { lock.release(); }
    } finally { await c.logout().catch(() => c.close()); }
    return n;
  }
  /** Reads new emails. Two calls at the same time share one visit. */
  const pull = () => pulling ??= (async () => { try { const n = await read(); db.save('mailPull', { at: now(), problem: '' }); if (n) emit('talks'); } catch (e) { db.save('mailPull', { at: now(), problem: e.message }); throw e; } finally { pulling = null; } })();
  return {
    on: () => !!box(), pull, view: () => ({ mail: box() ? { address: box().address, ...db.setting('mailPull', {}) } : null }),
    async connect(b) {
      if (practice) fail(409, 'Practice does not use your accounts.'); const address = clean(b.address, 200).trim(); if (!address) { saveSecret('mail', null); return emit('settings'); } if (!ADDR.test(address)) fail(400, 'Write your full email address.');
      const d = address.split('@')[1].toLowerCase(); if (/^(outlook|hotmail|live|msn)\./.test(d)) fail(400, 'Microsoft does not let other apps sign in to this mailbox with a password, so it cannot be connected.'); const k = KNOWN.find(x => x[0].test(d)), m = { address, pass: clean(b.pass, 300).trim(), imap: clean(b.imap, 200).trim() || k?.[1], smtp: clean(b.smtp, 200).trim() || k?.[2], ...(b.imap ? {} : k?.[3] ? { smtpPort: k[3] } : {}), ...opts };
      if (/gmail|google/.test(m.imap ?? '')) m.pass = m.pass.replace(/\s/g, ''); if (!m.pass) fail(400, 'Paste the app password.'); if (!m.imap || !m.smtp) fail(400, 'Add the names of the incoming and outgoing mail servers. Your email provider lists them.'); if (!HOST.test(m.imap) || !HOST.test(m.smtp)) fail(400, 'A mail server name looks like imap.example.com.');
      if (+b.smtpPort === 587) m.smtpPort = 587; const c = await open(m); await c.logout().catch(() => c.close()); const t = nodemailer.createTransport(smtpOpts(m)); try { await t.verify(); } catch (e) { fail(502, 'Reading works, but sending does not. ' + why(e)); } finally { t.close(); }
      saveSecret('mail', m); emit('settings'); await pull().catch(() => {});
    },
    /** Sends one answer. A second press while it is on its way does nothing. */
    async send(t, text) {
      const m = box() ?? fail(409, 'Connect your mailbox first.'); if (t.state === 'sending') fail(409, 'This answer is already on its way.'); if (t.reply && t.reply === text) fail(409, 'You already sent these words.'); db.update('talks', t.id, { state: 'sending' }); emit('talks');
      const s = nodemailer.createTransport(smtpOpts(m)), safe = x => x.replace(/[\r\n]+/g, ' ');
      try { const r = await s.sendMail({ from: m.address, to: { name: '', address: t.addr }, subject: safe(/^re:/i.test(t.about) ? t.about : `Re: ${t.about || 'your message'}`), text, ...(/^<[^<>\s]+>$/.test(t.remote) ? { inReplyTo: t.remote, references: t.refs.split(/\s+/).filter(x => /^<[^<>\s]+>$/.test(x)) } : {}), messageId: `<${createHash('sha256').update(`${t.remote}:${text}`).digest('hex').slice(0, 40)}@${m.address.split('@')[1]}>` }); if (!r.accepted?.length) throw Object.assign(new Error('refused'), { code: 'EENVELOPE' }); }
      catch (e) { db.update('talks', t.id, { state: 'new', draft: text }); emit('talks'); const early = ['EAUTH', 'EDNS', 'ECONNECTION', 'EENVELOPE', 'ETLS', 'ESOCKET'].includes(e.code) && e.command !== 'DATA'; fail(502, early ? 'The email was not sent. ' + (e.code === 'EENVELOPE' ? 'The mail server refused the address.' : why(e)) : 'The mail server went quiet while sending. Look in your Sent folder before you try again.'); } finally { s.close(); }
    },
  };
}
