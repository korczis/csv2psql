// compose.mjs: every page is derived from the gem (version, options, commands, types, templates,
// the sample), a source it cannot read is refused, and the pages pass the site-kit SEO step and
// gate.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  REPO, ROOT, commandOf, commandPage, commandsOf, commandsPage, compose, gemOf, globalOptionsOf,
  landing, main, modelOf, namesOf, templatesOf, typesOf, usage,
} from '../compose.mjs';
import { config } from '../site-kit/core.mjs';
import { check } from '../site-kit/links.mjs';
import { apply } from '../site-kit/seo.mjs';

const tmp = () => fs.mkdtempSync(path.join(process.env.SITE_KIT_TMP ?? os.tmpdir(), 'compose-'));
const sink = () => ({ text: '', write(chunk) { this.text += chunk; return true; } });
const LIB = path.join(ROOT, 'lib/csv2psql');

test('gemOf reads the version, the gemspec and the CLI description; a missing one is refused',
  () => {
    const gem = gemOf(ROOT);
    assert.match(gem.version, /^\d+\.\d+\.\d+$/);
    assert.ok(gem.summary && gem.description && gem.program);
    assert.equal(gem.license, 'MIT');
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'lib/csv2psql'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.gemspec'), '');
    fs.writeFileSync(path.join(dir, 'lib/csv2psql/version.rb'), 'VERSION = 1');
    assert.throws(() => gemOf(dir), /version\.rb VERSION: not found/);
  });

test('namesOf and usage print an option as GLI does', () => {
  assert.deepEqual(namesOf("[:t, :table]"), ['t', 'table']);
  assert.deepEqual(namesOf("['create-table']"), ['create-table']);
  assert.equal(usage({ kind: 'flag', names: ['t', 'table'] }), '-t, --table=arg');
  assert.equal(usage({ kind: 'flag', names: ['skip'] }), '--skip=arg');
  assert.equal(usage({ kind: 'flag', names: ['x'] }), '-x arg');
  assert.equal(usage({ kind: 'switch', names: ['h', 'header'] }), '-h, --[no-]header');
  assert.equal(usage({ kind: 'switch', names: ['transaction'] }), '--[no-]transaction');
});

test('globalOptionsOf pairs each switch and flag of shared.rb with its description', () => {
  const globals = globalOptionsOf(fs.readFileSync(path.join(LIB, 'cli/shared.rb'), 'utf8'));
  assert.ok(globals.length >= 6);
  assert.deepEqual(globals[0], { kind: 'switch', names: ['h', 'header'],
    desc: 'Header row included' });
  assert.ok(globals.some((o) => o.names.includes('skip')));
  assert.throws(() => globalOptionsOf("flag [:z, :zed], cmds[:z]\n"),
    /no description for cmds\[z\]/);
});

test('commandOf reads the name, the description and every option, formats resolved', () => {
  const commands = commandsOf(path.join(LIB, 'cli/cmd'));
  assert.deepEqual(commands.map((c) => c.name), ['analyze', 'convert', 'schema', 'version']);
  const schema = commands.find((c) => c.name === 'schema');
  assert.equal(schema.options[0].desc, 'Output format - json, sql, table');
  assert.equal(commands.find((c) => c.name === 'version').options.length, 0);
  assert.throws(() => commandOf('x.rb', "desc 'X'\ncommand :x do |c|\n  c.flag [:y]\n"),
    /x\.rb: an option without a readable c\.desc/);
  assert.throws(() => commandOf('x.rb', "desc 'X'\ncommand :x do |c|\n" +
    '  c.desc "Rows #{n}"\n  c.flag [:y]\n'), /without a readable c\.desc/);
  assert.throws(() => commandOf('x.rb', "command :x do |c|\n"), /x\.rb desc: not found/);
});

test('typesOf and templatesOf list the analyzer types and the SQL templates', () => {
  const types = typesOf(path.join(LIB, 'analyzer/types'));
  assert.ok(types.some((t) => t.type === 'bigint' && t.file === 'bigint.rb'));
  assert.ok(!types.some((t) => t.file === 'base_analyzer.rb'));
  const templates = templatesOf(path.join(LIB, 'templates'));
  assert.ok(templates.some((t) => t.name === 'create table'));
});

/** A small model with text that must be escaped. */
const MODEL = {
  gem: { version: '9.9.9', summary: 'Sum <b>', description: 'Desc & more', license: 'MIT',
    program: 'Prog' },
  globals: [{ kind: 'switch', names: ['h', 'header'], desc: 'Header <row>' }],
  commands: [
    { file: 'a_cmd.rb', name: 'a', desc: 'Does a', options: [
      { kind: 'flag', names: ['f', 'format'], desc: 'Format' }] },
    { file: 'b_cmd.rb', name: 'b', desc: 'Does b', options: [] },
  ],
  types: [{ file: 't.rb', type: 'tee' }],
  templates: [{ file: 'x_y.sql.erb', name: 'x y' }],
  sample: 'id,name\n1,"<x>"',
};

test('the pages show every fact of the model, escaped, with every partial filled', () => {
  const home = landing(MODEL, '0123456789abcdef');
  assert.equal((home.match(/<h1\b/g) ?? []).length, 1);
  assert.match(home, /Version 9\.9\.9/);
  assert.match(home, /Header &lt;row&gt;/);
  assert.match(home, /1,&quot;&lt;x&gt;&quot;/);
  // On the landing no menu item is the current page; on a command page, Commands is.
  assert.doesNotMatch(home, /aria-current="page"/);
  assert.match(home, /href="commands\/a\.html">csv2psql a: 1 options<\/a>/);
  assert.match(home, new RegExp(`href="${REPO}/blob/master/lib/csv2psql/analyzer/types/t\\.rb"`));
  assert.match(home, /2 commands, 1 value types recognised, 1 SQL templates/);
  assert.match(home, new RegExp(`${REPO}/commit/0123456789abcdef">0123456</a>`));
  const index = commandsPage(MODEL, 'c');
  assert.match(index, /aria-current="page"[^>]*>Commands</);
  assert.match(index, /href="a\.html">a</);
  const a = commandPage(MODEL, MODEL.commands[0], 'c');
  assert.match(a, /<h1[^>]*>csv2psql a<\/h1>/);
  assert.match(a, /-f, --format=arg/);
  assert.match(a, /aria-label="Breadcrumb"/);
  assert.match(commandPage(MODEL, MODEL.commands[1], 'c'), /takes no options of its own/);
  for (const html of [home, index, a]) assert.doesNotMatch(html, /\{\{|site-kit:doc|undefined/);
});

test('compose writes every page, and they pass the site-kit SEO step and gate', () => {
  const out = tmp();
  const written = compose(out, 'abc1234def');
  const names = modelOf().commands.map((c) => `commands/${c.name}.html`);
  assert.deepEqual(written, ['index.html', 'commands/index.html', ...names]);
  for (const f of ['assets/site.css', 'assets/flowbite.min.js', 'assets/app.js']) {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), '');
  }
  const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'pages/site-kit.json'), 'utf8'));
  const cfg = config({ ...raw, og: { ...raw.og, format: 'svg' } });
  apply(out, cfg);
  assert.deepEqual(check(out, cfg).findings, []);
  for (const f of ['sitemap.xml', 'robots.txt', 'llms.txt', '404.html']) {
    assert.ok(fs.existsSync(path.join(out, f)), f);
  }
});

test('the command line: usage without an out dir, the pages with one', () => {
  const err = sink();
  assert.equal(main([], err), 2);
  assert.match(err.text, /usage/);
  const out = tmp();
  assert.equal(main([out]), 0);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'),
    new RegExp(`${REPO}/commit/master">master</a>`));
});
