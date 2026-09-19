import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SmsInfoPage } from '../src/sms-info';

let generated: string;
beforeAll(() => {
  generated = mkdtempSync(join(tmpdir(), 'reservation-sms-pages-'));
  mkdirSync(join(generated, 'scripts'));
  mkdirSync(join(generated, 'dist'));
  // Exercise the actual post-build generator in an isolated output directory.
  copyFileSync(fileURLToPath(new URL('../scripts/prepare-routes.mjs', import.meta.url)), join(generated, 'scripts/prepare-routes.mjs'));
  writeFileSync(join(generated, 'dist/index.html'), '<html><body><div id="root"></div></body></html>');
  execFileSync(process.execPath, [join(generated, 'scripts/prepare-routes.mjs')]);
});
afterAll(() => rmSync(generated, { recursive: true, force: true }));

function articleText(html: string) {
  return html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/)?.[1]
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ').trim();
}

describe('generated carrier-review pages', () => {
  it.each(['/sms', '/sms/privacy', '/sms/terms'] as const)('%s ships full disclosures without JavaScript and matches the app copy', path => {
    const html = readFileSync(join(generated, 'dist', path.slice(1), 'index.html'), 'utf8');
    const appHtml = renderToStaticMarkup(createElement(SmsInfoPage, { path }));
    expect(articleText(html)).toBe(articleText(appHtml));
    expect(html).toContain('Setup pending. Controlled testers only.');
    expect(html).toContain('Bear Eberly Photos');
    expect(html).not.toMatch(/<script\b|<form\b|smsProofConsent|website checkbox|Checking the website consent box/i);
  });

  it('publishes the complete keyword consent action and separate booking cancellation instructions', () => {
    const html = readFileSync(join(generated, 'dist/sms/index.html'), 'utf8');
    const text = articleText(html)!;
    expect(text).toContain('START to +1 (209) 709-4194');
    expect(text).toContain('By texting START after reviewing these disclosures, you agree to receive automated SMS replies');
    expect(text).toContain('Message frequency varies with your requests. Message and data rates may apply.');
    expect(text).toContain('SMS participation is optional and is not a condition of purchase or web demo use.');
    expect(text).toContain('Reply STOP to opt out or HELP for help.');
    expect(text).toContain('does not enroll you in SMS');
    expect(text).toContain('The word CANCEL by itself stops SMS messages; it does not cancel a booking.');
    expect(html).toContain('href="/sms/privacy/"');
    expect(html).toContain('href="/sms/terms/"');
    expect(html).not.toContain('Proof only');
  });
});
