import type { Mail } from './mail.service.js';

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Shared wrapper: plain, readable in any mail client, no remote images. */
export function layout(title: string, bodyHtml: string): string {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#eef0ea;font-family:system-ui,Segoe UI,Arial,sans-serif;color:#12322a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#f7f8f4;border:1px solid #ccd3c8;border-radius:16px">
<tr><td style="padding:28px 32px 8px;font-size:20px;font-weight:700;letter-spacing:-0.02em">SiteSentry</td></tr>
<tr><td style="padding:0 32px 4px;font-size:24px;font-weight:600;letter-spacing:-0.02em">${escape(title)}</td></tr>
<tr><td style="padding:12px 32px 32px;font-size:16px;line-height:1.55;color:#2e4840">${bodyHtml}</td></tr>
</table></td></tr></table></body></html>`;
}

export function button(href: string, label: string): string {
  return `<p style="margin:24px 0"><a href="${escape(href)}" style="display:inline-block;background:#12322a;color:#eef0ea;text-decoration:none;font-weight:600;padding:13px 24px;border-radius:999px">${escape(label)}</a></p>`;
}

export function verificationEmail(to: string, name: string | null, url: string): Mail {
  const hello = name ? `Hi ${name},` : 'Hi,';
  return {
    to,
    subject: 'Confirm your email address',
    text: `${hello}\n\nConfirm your email address to finish setting up SiteSentry:\n${url}\n\nThis link works for 24 hours. If you did not create an account, ignore this email.`,
    html: layout(
      'Confirm your email address',
      `<p>${escape(hello)}</p><p>Confirm your email address to finish setting up SiteSentry.</p>${button(url, 'Confirm email')}<p style="font-size:14px">This link works for 24 hours. If you did not create an account, ignore this email.</p>`,
    ),
  };
}
