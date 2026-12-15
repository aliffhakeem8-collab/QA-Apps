/**
 * Sekawan forms backend (Cloudflare Worker + Resend)
 *
 * POST /contact    { name, email, company?, interest, message, website }
 *   -> emails the enquiry to TO_EMAIL, and sends the visitor a short confirmation
 * POST /subscribe  { email, website }
 *   -> adds the email to your Resend contacts (and segment, if set), sends a welcome email
 *
 * Settings (Cloudflare dashboard > your Worker > Settings > Variables and Secrets):
 *   RESEND_API_KEY   secret   your Resend API key (starts with re_)
 *   FROM_EMAIL       text     sender on your verified domain, e.g. "Sekawan <hello@sekawan.asia>"
 *   TO_EMAIL         text     where enquiries go, e.g. foodcaster.c@gmail.com
 *   ALLOWED_ORIGINS  text     comma-separated site addresses allowed to post, e.g.
 *                             https://sekawan.asia,https://www.sekawan.asia
 *   SEGMENT_ID       text     optional: Resend segment id for Foodcaster subscribers
 */

const json = (data, status, cors) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...cors },
  });

const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const isEmail = (v) => typeof v === 'string' && v.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

async function resend(env, path, body) {
  const r = await fetch('https://api.resend.com' + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Resend ${path} ${r.status}: ${await r.text()}`);
  return r.json();
}

const shell = (title, inner) => `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#13261D">
  <p style="font-size:20px;font-weight:800;margin:0 0 18px">Sekawan</p>
  <h1 style="font-size:22px;margin:0 0 12px">${title}</h1>
  ${inner}
  <p style="font-size:13px;color:#5C6B62;margin-top:28px;border-top:1px solid #D9D4C6;padding-top:14px">Sekawan &middot; Shah Alam, Malaysia</p>
</div>`;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const okOrigin = allowed.includes(origin);
    const cors = okOrigin
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin' }
      : {};

    if (request.method === 'OPTIONS') return new Response(null, { status: okOrigin ? 204 : 403, headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, cors);
    if (!okOrigin) return json({ ok: false, error: 'origin' }, 403, cors);

    let d;
    try {
      d = await request.json();
    } catch {
      return json({ ok: false, error: 'bad json' }, 400, cors);
    }
    // Honeypot: real people never fill the hidden "website" field. Pretend success for bots.
    if (d.website) return json({ ok: true }, 200, cors);

    const path = new URL(request.url).pathname.replace(/\/$/, '');

    try {
      if (path === '/contact') {
        const name = String(d.name || '').trim().slice(0, 100);
        const company = String(d.company || '').trim().slice(0, 150);
        const interest = String(d.interest || 'General').trim().slice(0, 50);
        const message = String(d.message || '').trim().slice(0, 3000);
        if (!name || !isEmail(d.email) || !message) return json({ ok: false, error: 'missing fields' }, 400, cors);

        await resend(env, '/emails', {
          from: env.FROM_EMAIL,
          to: [env.TO_EMAIL],
          reply_to: d.email,
          subject: `Website enquiry: ${interest} — ${name}`,
          html: shell(`New enquiry: ${esc(interest)}`, `
            <p><b>Name:</b> ${esc(name)}<br><b>Email:</b> ${esc(d.email)}${company ? `<br><b>Company:</b> ${esc(company)}` : ''}</p>
            <p style="white-space:pre-wrap;background:#F2F0EA;padding:14px;border-radius:8px">${esc(message)}</p>
            <p style="font-size:13px;color:#5C6B62">Reply to this email to answer ${esc(name)} directly.</p>`),
        });

        await resend(env, '/emails', {
          from: env.FROM_EMAIL,
          to: [d.email],
          subject: 'We got your message — Sekawan',
          html: shell(`Thanks, ${esc(name.split(' ')[0])}`, `
            <p>We&rsquo;ve received your message about <b>${esc(interest)}</b> and will get back to you soon.</p>
            <p style="color:#5C6B62">Your message:</p>
            <p style="white-space:pre-wrap;background:#F2F0EA;padding:14px;border-radius:8px">${esc(message)}</p>`),
        }).catch(() => {}); // the enquiry itself already went through

        return json({ ok: true }, 200, cors);
      }

      if (path === '/subscribe') {
        if (!isEmail(d.email)) return json({ ok: false, error: 'email' }, 400, cors);
        const contact = { email: d.email, unsubscribed: false };
        if (env.SEGMENT_ID) contact.segments = [{ id: env.SEGMENT_ID }];
        try {
          await resend(env, '/contacts', contact);
        } catch (e) {
          // Already subscribed is fine; anything else is a real error.
          if (!/already exists|409|422/.test(String(e))) throw e;
        }
        await resend(env, '/emails', {
          from: env.FROM_EMAIL,
          to: [d.email],
          subject: 'Welcome to Foodcaster updates',
          html: shell('You&rsquo;re on the list', `
            <p>Thanks for signing up. We&rsquo;ll let you know about new Foodcaster episodes and Sekawan news.</p>
            <p>Watch the latest videos on <a href="https://www.tiktok.com/@foodcaster.my" style="color:#2E6B47">TikTok @foodcaster.my</a>.</p>`),
        }).catch(() => {});
        return json({ ok: true }, 200, cors);
      }

      return json({ ok: false, error: 'not found' }, 404, cors);
    } catch (e) {
      console.error(e);
      return json({ ok: false, error: 'send failed' }, 502, cors);
    }
  },
};
