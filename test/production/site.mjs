#!/usr/bin/env node
// The production check: the published site, read the way a visitor's browser reads it. Starting
// from the home page it opens every page the site links to under its own address (never a typed
// list), and each must answer 200 and raise no console error, page error or failed request; an
// HTML page carries a <title> and draws a heading, a JSON document parses. pages.yml's Verify
// production job runs it against the address it just deployed, once that address serves the
// commit it was built from (revision.txt).
//
// usage: node test/production/site.mjs <base-url>
//   exit 0 clean, 1 on any finding, 2 on bad arguments
import { chromium } from 'playwright';

const arg = process.argv[2];
if (!arg) {
  console.error('site.mjs: a base URL is required, e.g. https://korczis.github.io/csv2psql/');
  process.exit(2);
}
const base = new URL(arg.endsWith('/') ? arg : `${arg}/`);
const findings = [];
const fail = (where, what) => findings.push(`${where}: ${what}`);

// A page of this site: same origin, under the base path; the fragment and query do not make
// another page.
const own = (href) => {
  const u = new URL(href, base);
  if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) return null;
  u.hash = '';
  u.search = '';
  return u.href;
};

const browser = await chromium.launch();
const seen = new Set([base.href]);
const queue = [base.href];
try {
  while (queue.length) {
    const url = queue.shift();
    const where = url.slice(base.href.length) || 'index';
    const page = await browser.newPage();
    page.on('console', (m) => { if (m.type() === 'error') fail(where, `console error: ${m.text()}`); });
    page.on('pageerror', (e) => fail(where, `page error: ${e.message}`));
    page.on('requestfailed', (r) => fail(where, `request failed: ${r.url()} (${r.failure()?.errorText})`));
    const res = await page.goto(url, { waitUntil: 'networkidle' });
    if (!res || res.status() !== 200) {
      fail(where, `answered ${res ? res.status() : 'nothing'}`);
    } else {
      const type = res.headers()['content-type'] || '';
      if (type.includes('json')) {
        try { JSON.parse(await res.text()); } catch (e) { fail(where, `JSON does not parse: ${e.message}`); }
        await page.close();
        continue;
      }
      // A machine file the site links to (llms.txt, sitemap.xml) is read, not drawn: it answered
      // 200 and carries content; only an HTML page owes a <title> and a heading.
      if (!type.includes('html')) {
        if (!(await res.text()).trim()) fail(where, `empty ${type || 'response'}`);
        await page.close();
        continue;
      }
      if (!(await page.title()).trim()) fail(where, 'no <title>');
      // A heading drawn by the page, whether the template's <h1> or a client UI's (Swagger UI
      // renders the API's title as an <h2>), so an empty shell fails.
      if (!(await page.locator('h1, h2').count())) fail(where, 'no heading drawn');
      for (const href of await page.$$eval('a[href]', (as) => as.map((a) => a.href))) {
        const next = own(href);
        if (next && !seen.has(next)) { seen.add(next); queue.push(next); }
      }
    }
    await page.close();
  }
  // A page that does not exist answers 404, so the walk above is not reading a catch-all.
  const page = await browser.newPage();
  const missing = await page.goto(new URL('no-such-page.html', base).href);
  if (!missing || missing.status() !== 404) fail('no-such-page.html', `answered ${missing?.status()}, not 404`);
  await page.close();
} finally {
  await browser.close();
}

console.log(`site: ${seen.size} page(s) reached from ${base.href}`);
for (const f of findings) console.log(`FAIL ${f}`);
console.log(findings.length ? `FAIL ${findings.length} finding(s)` : 'PASS every page clean');
process.exit(findings.length ? 1 : 0);
