# Sekawan forms: setup guide

The contact form and the "Notify me" signup on the homepage send to a small Cloudflare Worker,
which uses Resend to deliver the emails. Until this is set up, the website still works:
the contact form opens the visitor's email app, and the signup asks them to email you.

Do this **after** you've bought your domain.

## 1. Resend
1. Sign up at resend.com.
2. **Domains → Add domain**, enter your domain (`sekawan.asia`), and add the DNS records it shows at your domain registrar. Wait until it says **Verified**.
3. **API Keys → Create API key** (permission: *Full access*, so it can add contacts). Copy it; it starts with `re_`.
4. Optional: **Contacts → Segments → Create segment** called "Foodcaster updates" and copy its ID.

## 2. Cloudflare Worker
1. Sign up at cloudflare.com (free plan).
2. **Workers & Pages → Create → Create Worker**. Name it `sekawan-forms` and click **Deploy**.
3. Click **Edit code**, delete everything, paste the contents of `worker.js`, and click **Deploy**.
4. Go to the Worker's **Settings → Variables and Secrets** and add:

| Name | Type | Value |
|---|---|---|
| `RESEND_API_KEY` | Secret | your `re_...` key |
| `FROM_EMAIL` | Text | `Sekawan <hello@sekawan.asia>` (must use your verified domain) |
| `TO_EMAIL` | Text | `foodcaster.c@gmail.com` |
| `ALLOWED_ORIGINS` | Text | `https://sekawan.asia,https://www.sekawan.asia` |
| `SEGMENT_ID` | Text | optional, from step 1.4 |

5. Copy the Worker's address, e.g. `https://sekawan-forms.yourname.workers.dev`.

## 3. Connect the website
In `index.html`, find this line near the bottom:

```js
window.SEKAWAN_API = '';
```

Put your Worker address between the quotes, with no slash at the end:

```js
window.SEKAWAN_API = 'https://sekawan-forms.yourname.workers.dev';
```

Upload the file to GitHub. Then test both forms on the live site: you should receive the enquiry,
and the visitor address you used should get a confirmation.

## Notes
- **Never** put the `re_...` key in `index.html` or anywhere in the GitHub repo. It only lives in the Worker's secrets.
- If messages land in spam at first, check that all of Resend's DNS records show as verified.
- To stop bots later, you can add Cloudflare Turnstile. The form already has a hidden trap field that catches simple bots.
