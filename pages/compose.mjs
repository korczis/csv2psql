// The published site's pages, composed from the site-kit partials (site-kit/ui/) and derived from
// the gem itself: its version from lib/csv2psql/version.rb, its summary and description from
// .gemspec, the global options from lib/csv2psql/cli/shared.rb, every command and its options
// from lib/csv2psql/cli/cmd/*_cmd.rb, the value types from lib/csv2psql/analyzer/types/*.rb, the
// SQL templates from lib/csv2psql/templates/ and the example from data/sample.csv. Nothing on a
// page is typed twice; a source the parser cannot read is refused, never guessed.
//
//   node pages/compose.mjs <out dir> [commit]
//
// Writes <out>/index.html, <out>/commands/index.html and <out>/commands/<name>.html; pages/build.sh
// adds the stylesheet and the scripts, then the site-kit SEO step and the gate.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { esc } from './site-kit/core.mjs';
import { each, fill } from './site-kit/ui/slots.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.dirname(HERE);
export const REPO = 'https://github.com/korczis/csv2psql';
const NAME = 'csv2psql';
const MARK = 'C';
const LIB = 'lib/csv2psql';

/** The value of `pattern`'s first group in `text`, or a refusal naming `what`. */
function one(text, pattern, what) {
  const m = pattern.exec(text);
  if (!m) throw new Error(`${what}: not found`);
  return m[1];
}

/** The gem: version, summary, description, licence and the CLI's own description. */
export function gemOf(root) {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const spec = read('.gemspec');
  return {
    version: one(read(`${LIB}/version.rb`), /VERSION = '([^']+)'/, 'version.rb VERSION'),
    summary: one(spec, /s\.summary = '([^']+)'/, '.gemspec summary'),
    description: one(spec, /s\.description = '([^']+)'/, '.gemspec description'),
    license: one(spec, /s\.license = '([^']+)'/, '.gemspec license'),
    program: one(read(`${LIB}/cli/shared.rb`), /program_desc '([^']+)'/, 'shared.rb program_desc'),
  };
}

/** `[:t, :table]` or `['create-table']` -> ['t', 'table'] */
export const namesOf = (list) => [...list.matchAll(/:([\w-]+)|'([\w-]+)'/g)].map((m) => m[1] ?? m[2]);

/** The option as GLI prints it: `-t, --table=arg`, `--[no-]transaction`. */
export function usage({ kind, names }) {
  return names.map((n) => {
    if (n.length === 1) return `-${n}${kind === 'flag' && names.length === 1 ? ' arg' : ''}`;
    return kind === 'switch' ? `--[no-]${n}` : `--${n}=arg`;
  }).join(', ');
}

/** The global options of shared.rb: a `cmds` hash of descriptions, then one switch/flag each. */
export function globalOptionsOf(text) {
  const descs = new Map([...text.matchAll(/(?:^\s+(\w+):|^\s+'(\w+)' =>) \{\s*desc: '([^']+)'/gm)]
    .map((m) => [m[1] ?? m[2], m[3]]));
  return [...text.matchAll(/^(switch|flag) \[([^\]]+)\], cmds\[(?::(\w+)|'(\w+)')\]/gm)]
    .map((m) => {
      const key = m[3] ?? m[4];
      if (!descs.has(key)) throw new Error(`shared.rb: no description for cmds[${key}]`);
      return { kind: m[1], names: namesOf(m[2]), desc: descs.get(key) };
    });
}

/** A command file: its name, description and options (each `c.desc` before its flag/switch). */
export function commandOf(file, text) {
  const name = one(text, /^command :(\w+)/m, `${file} command`);
  const desc = one(text, /^desc '([^']+)'/m, `${file} desc`);
  const formats = [...text.matchAll(/^\s+'(\w+)' => lambda/gm)].map((m) => m[1]);
  const options = [];
  let pending = null;
  for (const line of text.split('\n')) {
    const d = /^\s+c\.desc (?:'([^']*)'|"([^"]*)")/.exec(line);
    if (d) pending = (d[1] ?? d[2]).replace("#{formats.keys.join(', ')}", formats.join(', '));
    const o = /^\s+c\.(flag|switch) \[([^\]]+)\]/.exec(line);
    if (o) {
      if (pending === null || pending.includes('#{')) {
        throw new Error(`${file}: an option without a readable c.desc: ${line.trim()}`);
      }
      options.push({ kind: o[1], names: namesOf(o[2]), desc: pending });
      pending = null;
    }
  }
  return { file, name, desc, options };
}

/** Every command of cli/cmd/, by name. */
export const commandsOf = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('_cmd.rb')).sort()
  .map((f) => commandOf(f, fs.readFileSync(path.join(dir, f), 'utf8')));

/** The value types the analyzer recognises: one per analyzer/types/*.rb with a TYPE. */
export const typesOf = (dir) => fs.readdirSync(dir)
  .filter((f) => f.endsWith('.rb') && f !== 'base_analyzer.rb').sort()
  .map((file) => ({ file, type: one(fs.readFileSync(path.join(dir, file), 'utf8'),
    /TYPE = :(\w+)/, `${file} TYPE`) }));

/** The SQL templates: one per templates/*.sql.erb. */
export const templatesOf = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith('.sql.erb'))
  .sort().map((file) => ({ file, name: file.slice(0, -'.sql.erb'.length).replaceAll('_', ' ') }));

/** Everything the pages show, read from the gem at `root`. */
export function modelOf(root = ROOT) {
  return {
    gem: gemOf(root),
    globals: globalOptionsOf(fs.readFileSync(path.join(root, `${LIB}/cli/shared.rb`), 'utf8')),
    commands: commandsOf(path.join(root, `${LIB}/cli/cmd`)),
    types: typesOf(path.join(root, `${LIB}/analyzer/types`)),
    templates: templatesOf(path.join(root, `${LIB}/templates`)),
    sample: fs.readFileSync(path.join(root, 'data/sample.csv'), 'utf8').trimEnd(),
  };
}

const C = {
  section: 'mx-auto max-w-screen-xl px-4 py-10 lg:px-6 lg:py-14',
  h1: 'mb-4 max-w-3xl text-4xl font-extrabold tracking-tight text-heading md:text-5xl',
  h2: 'mb-4 text-3xl font-extrabold tracking-tight text-heading',
  lead: 'mb-6 max-w-3xl text-lg text-body',
  card: 'flex h-full flex-col rounded-base border border-default bg-neutral-primary-soft p-6 ' +
    'shadow-xs',
  link: 'inline-flex min-h-11 items-center font-medium text-fg-brand hover:underline',
  code: 'overflow-x-auto rounded-base border border-default bg-neutral-secondary-soft p-4 ' +
    'text-sm text-heading',
  badge: 'inline-flex items-center rounded-base border border-default bg-neutral-secondary-medium ' +
    'px-2.5 py-1 text-sm font-medium text-heading',
  primary: 'inline-flex min-h-11 items-center justify-center rounded-base bg-brand px-5 ' +
    'text-base font-medium text-white shadow-xs hover:bg-brand-strong focus:outline-none ' +
    'focus:ring-4 focus:ring-brand-medium',
  secondary: 'inline-flex min-h-11 items-center justify-center rounded-base border ' +
    'border-default-medium bg-neutral-secondary-medium px-5 text-base font-medium text-heading ' +
    'shadow-xs hover:bg-neutral-tertiary-medium focus:outline-none focus:ring-4 ' +
    'focus:ring-neutral-tertiary',
  table: 'w-full text-left text-base text-body',
  thead: 'border-b border-default bg-neutral-secondary-soft text-sm font-medium text-heading',
  cell: 'px-4 py-3 align-top',
};

const src = (file) => `${REPO}/blob/master/${file}`;
const commandHref = (root, c) => `${root}commands/${c.name}.html`;

/** The options as a table that scrolls inside its card, never the page. */
function optionsTable(options, caption) {
  const rows = options.map((o) => `<tr class="border-b border-default">
            <td class="${C.cell} whitespace-nowrap font-mono text-sm text-heading">${esc(usage(o))}</td>
            <td class="${C.cell}">${esc(o.desc)}</td>
          </tr>`).join('\n          ');
  // A region that scrolls is focusable, so a keyboard can scroll it too (WCAG 2.1.1).
  return `<div class="overflow-x-auto rounded-base border border-default bg-neutral-primary-soft shadow-xs" tabindex="0" role="region" aria-label="${esc(caption)}">
      <table class="${C.table}">
        <caption class="sr-only">${esc(caption)}</caption>
        <thead class="${C.thead}"><tr><th scope="col" class="${C.cell}">Option</th><th scope="col" class="${C.cell}">What it does</th></tr></thead>
        <tbody>
          ${rows}
        </tbody>
      </table>
    </div>`;
}

/** A whole page around `main`: head, skip link, navbar, the main element, footer and scripts. */
function shell(m, { root, title, description, current, main, commit }) {
  const item = (href, text, key) => ({ href, text: esc(text),
    current: current === key ? 'aria-current="page"' : '' });
  const nav = each('nav-item', [
    item(`${root}commands/`, 'Commands', 'commands'),
    item(`${root}#options`, 'Options', 'options'),
    item(`${root}#types`, 'Types', 'types'),
    item(`${root}#example`, 'Example', 'example'),
  ]);
  const link = (href, text) => ({ href, text: esc(text) });
  const footer = fill('footer', {
    home: root || './',
    mark: MARK,
    name: NAME,
    about: esc(`${m.gem.summary}: ${m.commands.length} commands, ${m.types.length} value types ` +
      `recognised, ${m.templates.length} SQL templates. Version ${m.gem.version}.`),
    columns: [
      fill('footer-column', { title: 'Site', links: each('footer-link', [
        link(`${root}commands/`, 'Commands'), link(`${root}#options`, 'Global options'),
        link(`${root}sitemap.xml`, 'Sitemap'), link(`${root}llms.txt`, 'llms.txt')]) }),
      fill('footer-column', { title: 'Project', links: each('footer-link', [
        link(REPO, 'Source'), link(`${REPO}#readme`, 'README'),
        link(`${REPO}/issues`, 'Issues'), link('https://rubygems.org/gems/csv2psql', 'RubyGems')]) }),
      fill('footer-column', { title: 'Commands', links: each('footer-link',
        m.commands.map((c) => link(commandHref(root, c), c.name))) }),
    ].join('\n'),
    legal: `${esc(m.gem.license)} licence. Built from <a class="${C.link}" ` +
      `href="${REPO}/commit/${esc(commit)}">${esc(commit.slice(0, 7))}</a>.`,
    credits: '',
  });
  return `<!DOCTYPE html>
<html lang="en">
<head>
${fill('head', { stylesheet: `${root}assets/site.css`, theme_color: '#1d4ed8' })}
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
</head>
<body class="bg-neutral-primary text-body antialiased">
${fill('skip-link', { text: 'Skip to the content' })}
${fill('navbar', {
    home: root || './', mark: MARK, name: NAME, nav_items: nav,
    theme_toggle: fill('theme-toggle', { label: 'Dark mode' }),
    actions: fill('nav-cta', { href: REPO, text: 'Source on GitHub' }),
    menu_label: 'Open the main menu',
  })}
<main id="main" class="pt-16">
${main}
</main>
${footer}
${fill('scripts', { flowbite_js: `${root}assets/flowbite.min.js`, app_js: `${root}assets/app.js` })}
</body>
</html>
`;
}

/** The landing: what the gem is, its commands, global options, value types, templates, example. */
export function landing(m, commit) {
  const cards = m.commands.map((c) => `<li class="${C.card}">
          <h3 class="mb-2 font-mono text-xl font-bold tracking-tight text-heading">${esc(c.name)}</h3>
          <p class="mb-4 flex-1 text-body">${esc(c.desc)}</p>
          <a class="${C.link}" href="${commandHref('', c)}">csv2psql ${esc(c.name)}: ${c.options.length} options</a>
        </li>`).join('\n        ');
  const types = m.types.map((t) => `<li><a class="${C.link} font-mono" href="${src(`${LIB}/analyzer/types/${t.file}`)}">${esc(t.type)}</a></li>`)
    .join('\n        ');
  const templates = m.templates.map((t) => `<li><a class="${C.link}" href="${src(`${LIB}/templates/${t.file}`)}">${esc(t.name)}</a></li>`)
    .join('\n        ');
  const main = `  <section class="${C.section}">
    <p class="mb-4"><span class="${C.badge}">Version ${esc(m.gem.version)}</span></p>
    <h1 class="${C.h1}">${NAME}</h1>
    <p class="${C.lead}">${esc(m.gem.program)}. ${esc(m.gem.description)}.</p>
    <pre tabindex="0" class="${C.code} mb-6"><code>gem install csv2psql</code></pre>
    <div class="flex flex-col gap-3 sm:flex-row">
      <a class="${C.primary}" href="commands/">Every command</a>
      <a class="${C.secondary}" href="#example">See an example</a>
    </div>
  </section>
  <section id="commands" class="${C.section}" aria-labelledby="commands-title">
    <h2 id="commands-title" class="${C.h2}">Commands</h2>
    <p class="${C.lead}">Each command has its own page with its synopsis and options.</p>
    <ul class="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        ${cards}
    </ul>
  </section>
  <section id="options" class="${C.section}" aria-labelledby="options-title">
    <h2 id="options-title" class="${C.h2}">Global options</h2>
    <p class="${C.lead}">Given before the command, for every command: <code>csv2psql [global options] command [command options] [arguments...]</code></p>
    ${optionsTable(m.globals, 'Global options')}
  </section>
  <section id="types" class="${C.section}" aria-labelledby="types-title">
    <h2 id="types-title" class="${C.h2}">Value types</h2>
    <p class="${C.lead}">The analyzer counts, per column, the values that match each of these ${m.types.length} types; <code>schema</code> picks a column's type from those counts.</p>
    <ul class="flex flex-wrap gap-x-6">
        ${types}
    </ul>
  </section>
  <section id="templates" class="${C.section}" aria-labelledby="templates-title">
    <h2 id="templates-title" class="${C.h2}">SQL templates</h2>
    <p class="${C.lead}">The statements <code>convert</code> writes come from these ERB templates.</p>
    <ul class="flex flex-wrap gap-x-6">
        ${templates}
    </ul>
  </section>
  <section id="example" class="${C.section}" aria-labelledby="example-title">
    <h2 id="example-title" class="${C.h2}">Example</h2>
    <p class="${C.lead}">The repository's <a class="${C.link}" href="${src('data/sample.csv')}">data/sample.csv</a>, converted with <code>csv2psql convert data/sample.csv</code>; the README shows the SQL it writes.</p>
    <pre tabindex="0" class="${C.code}"><code>${esc(m.sample)}</code></pre>
  </section>`;
  return shell(m, {
    root: '', commit, current: null, main,
    title: `${NAME}: ${m.gem.summary}`,
    description: `${m.gem.summary}, version ${m.gem.version}: ` +
      `${m.commands.map((c) => c.name).join(', ')}, with the value types it recognises.`,
  });
}

/** The commands index. */
export function commandsPage(m, commit) {
  const crumb = fill('breadcrumb', { home: '../', home_text: NAME, items: '', current: 'Commands' });
  const rows = m.commands.map((c) => `<li class="${C.card}">
          <h2 class="mb-2 font-mono text-xl font-bold tracking-tight text-heading"><a class="${C.link}" href="${c.name}.html">${esc(c.name)}</a></h2>
          <p class="text-body">${esc(c.desc)}</p>
        </li>`).join('\n        ');
  const main = `  <section class="${C.section}">
    ${crumb}
    <h1 class="${C.h1}">Commands</h1>
    <p class="${C.lead}">Every command of <code>csv2psql</code> ${esc(m.gem.version)}, read from lib/csv2psql/cli/cmd/.</p>
    <ul class="grid gap-6 sm:grid-cols-2">
        ${rows}
    </ul>
  </section>`;
  return shell(m, {
    root: '../', commit, current: 'commands', main,
    title: `Commands of ${NAME}`,
    description: `Every command of ${NAME} ${m.gem.version}, with what it does: ` +
      `${m.commands.map((c) => `${c.name} (${c.desc})`).join(', ')}.`,
  });
}

/** One command's page. */
export function commandPage(m, c, commit) {
  const crumb = fill('breadcrumb', { home: '../', home_text: NAME,
    items: fill('breadcrumb-item', { href: './', text: 'Commands' }),
    current: `csv2psql ${esc(c.name)}` });
  const options = c.options.length ? optionsTable(c.options, `Options of ${c.name}`)
    : '<p class="text-body">This command takes no options of its own.</p>';
  const main = `  <section class="${C.section}">
    ${crumb}
    <h1 class="${C.h1} font-mono">csv2psql ${esc(c.name)}</h1>
    <p class="${C.lead}">${esc(c.desc)}.</p>
    <pre tabindex="0" class="${C.code} mb-8"><code>csv2psql [global options] ${esc(c.name)} [command options] [arguments...]</code></pre>
    <h2 class="${C.h2}">Options</h2>
    ${options}
    <p class="mt-6 text-body">Every <a class="${C.link}" href="../#options">global option</a> applies too. Defined in <a class="${C.link}" href="${src(`${LIB}/cli/cmd/${c.file}`)}">${LIB}/cli/cmd/${esc(c.file)}</a>.</p>
  </section>`;
  return shell(m, {
    root: '../', commit, current: 'commands', main,
    title: `csv2psql ${c.name}: ${c.desc}`,
    description: `${c.desc} with csv2psql ${m.gem.version}: the synopsis and ` +
      `${c.options.length ? c.options.map((o) => usage(o)).join(', ') : 'no options of its own'}.`,
  });
}

/** Writes every page from the gem at `root`; returns the written paths. */
export function compose(out, commit, root = ROOT) {
  const m = modelOf(root);
  const pages = {
    'index.html': landing(m, commit),
    'commands/index.html': commandsPage(m, commit),
    ...Object.fromEntries(m.commands.map((c) => [`commands/${c.name}.html`,
      commandPage(m, c, commit)])),
  };
  for (const [f, html] of Object.entries(pages)) {
    fs.mkdirSync(path.dirname(path.join(out, f)), { recursive: true });
    fs.writeFileSync(path.join(out, f), html);
  }
  return Object.keys(pages);
}

/** The command line: 0 written, 2 and a usage line without an out dir. */
export function main(argv, err = process.stderr) {
  const [out, commit = 'master'] = argv;
  if (!out) {
    err.write('usage: node pages/compose.mjs <out dir> [commit]\n');
    return 2;
  }
  compose(out, commit);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
