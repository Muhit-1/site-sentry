import { formatDuration } from '@sitesentry/shared';
import type { Mail } from './mail.service.js';

export const escape = (s: string): string =>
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

/** "2026-12-26 08:25 UTC": a time that means the same thing to everyone who gets the email. */
const when = (d: Date): string => `${d.toISOString().replace('T', ' ').slice(0, 16)} UTC`;

export interface AlertEmailData {
  monitorName: string;
  monitorUrl: string;
  incidentUrl: string;
  openedAt: Date;
}

/** Subjects are one line. A name with a line break in it must never be able to add mail headers. */
const oneLine = (s: string): string => s.replace(/[\r\n\u2028\u2029]+/g, ' ').trim();

const hello = (name: string | null): string => (name ? `Hi ${name},` : 'Hi,');

const FOOTER_TEXT = 'You get one email when a site goes down and one when it is back. Turn this off on the Alerts page.';
const FOOTER_HTML = `<p style="font-size:14px;color:#3f5a50">${escape(FOOTER_TEXT)}</p>`;

function facts(rows: [string, string][]): string {
  const cells = rows
    .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#3f5a50;vertical-align:top;white-space:nowrap">${escape(k)}</td><td style="padding:4px 0">${escape(v)}</td></tr>`)
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:16px 0">${cells}</table>`;
}

export function incidentOpenedEmail(to: string, name: string | null, d: AlertEmailData & { cause: string }): Mail {
  return {
    to,
    subject: `${oneLine(d.monitorName)} is down`,
    text: `${hello(name)}\n\n${d.monitorName} is failing its checks.\n\nAddress: ${d.monitorUrl}\nWhy: ${d.cause}\nSince: ${when(d.openedAt)}\n\nSee what is happening: ${d.incidentUrl}\n\n${FOOTER_TEXT}`,
    html: layout(
      `${d.monitorName} is down`,
      `<p>${escape(hello(name))}</p><p>${escape(d.monitorName)} is failing its checks.</p>${facts([
        ['Address', d.monitorUrl],
        ['Why', d.cause],
        ['Since', when(d.openedAt)],
      ])}${button(d.incidentUrl, 'See the incident')}${FOOTER_HTML}`,
    ),
  };
}

export function incidentResolvedEmail(to: string, name: string | null, d: AlertEmailData & { resolvedAt: Date }): Mail {
  const lasted = formatDuration(d.resolvedAt.getTime() - d.openedAt.getTime());
  return {
    to,
    subject: `${oneLine(d.monitorName)} is back up`,
    text: `${hello(name)}\n\n${d.monitorName} is back up after ${lasted}.\n\nAddress: ${d.monitorUrl}\nDown since: ${when(d.openedAt)}\nBack up: ${when(d.resolvedAt)}\n\nThe full timeline: ${d.incidentUrl}\n\n${FOOTER_TEXT}`,
    html: layout(
      `${d.monitorName} is back up`,
      `<p>${escape(hello(name))}</p><p>${escape(d.monitorName)} is back up after ${escape(lasted)}.</p>${facts([
        ['Address', d.monitorUrl],
        ['Down since', when(d.openedAt)],
        ['Back up', when(d.resolvedAt)],
      ])}${button(d.incidentUrl, 'See the timeline')}${FOOTER_HTML}`,
    ),
  };
}

export function testAlertEmail(to: string, name: string | null, channelName: string, alertsUrl: string): Mail {
  return {
    to,
    subject: 'Test alert from SiteSentry',
    text: `${hello(name)}\n\nThis is a test. The alert channel "${channelName}" works, and real alerts will reach you at this address.\n\nManage your alerts: ${alertsUrl}`,
    html: layout(
      'Test alert',
      `<p>${escape(hello(name))}</p><p>This is a test. The alert channel <strong>${escape(channelName)}</strong> works, and real alerts will reach you at this address.</p>${button(alertsUrl, 'Manage alerts')}`,
    ),
  };
}

export function inviteEmail(
  to: string,
  d: { workspaceName: string; invitedByName: string | null; role: string; url: string; days: number },
): Mail {
  const who = d.invitedByName ? oneLine(d.invitedByName) : 'Someone';
  const workspace = oneLine(d.workspaceName);
  return {
    to,
    subject: oneLine(`${who} invited you to ${workspace} on SiteSentry`),
    text: `Hi,\n\n${who} invited you to join ${workspace} on SiteSentry as ${d.role}.\n\nAccept the invitation:\n${d.url}\n\nThe link works for ${d.days} days. If you did not expect this, ignore this email.`,
    html: layout(
      `Join ${workspace}`,
      `<p>Hi,</p><p>${escape(who)} invited you to join <strong>${escape(workspace)}</strong> on SiteSentry as ${escape(d.role)}.</p>${button(d.url, 'Accept the invitation')}<p style="font-size:14px">The link works for ${d.days} days. If you did not expect this, ignore this email.</p>`,
    ),
  };
}

export function expiryWarningEmail(
  to: string,
  name: string | null,
  d: { kind: 'ssl' | 'domain'; monitorName: string; subject: string; expiresAt: Date; daysLeft: string; monitorUrl: string },
): Mail {
  const what = d.kind === 'ssl' ? `The SSL certificate for ${d.subject}` : `The domain ${d.subject}`;
  const past = d.daysLeft.endsWith('ago') || d.daysLeft === 'yesterday';
  const verb = past ? 'expired' : 'expires';
  const fix =
    d.kind === 'ssl'
      ? 'Renew the certificate (or check that automatic renewal is working) before visitors start seeing security warnings.'
      : 'Renew the registration with your domain registrar before the site and its email stop working.';
  const headline = oneLine(`${what} ${verb} ${d.daysLeft}`);
  return {
    to,
    subject: headline,
    text: `${hello(name)}\n\n${headline} (${when(d.expiresAt)}). It belongs to the monitor "${oneLine(d.monitorName)}".\n\n${fix}\n\nOpen the monitor: ${d.monitorUrl}`,
    html: layout(
      headline,
      `<p>${escape(hello(name))}</p><p>${escape(headline)} (${escape(when(d.expiresAt))}). It belongs to the monitor <strong>${escape(d.monitorName)}</strong>.</p><p>${escape(fix)}</p>${button(d.monitorUrl, 'Open the monitor')}`,
    ),
  };
}
