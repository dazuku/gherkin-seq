import type { Diagram, Element } from './model.js'
import { renderMermaid } from './mermaid.js'
import { renderStateMermaid } from './state-mermaid.js'
import type { StateDiagram } from './states.js'

/** The Mermaid build the page loads by default. The hash pins its content. */
const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.min.js'
const MERMAID_HASH = 'sha384-z0cuOi4jvuyyFKlaE/uufTDT1IuX+FasUgwIYWcQpTQbzihEruzZs4waB7YMxREO'

export interface PageFeature {
  /** Path shown in the list, e.g. `checkout/pay.feature`. */
  file: string
  diagrams: Diagram[]
  /** Drawn before the others. */
  states?: StateDiagram[]
}

export interface PageOptions {
  title?: string
  /**
   * Source of `mermaid.min.js`, put inside the page so it works offline.
   * Without it the page loads Mermaid from a CDN when opened.
   */
  mermaid?: string
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** A script body must not contain its own end tag, or open an HTML comment. */
const scriptBody = (source: string) => source.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '\\x3c!--')

function countArrows(elements: Element[]): number {
  return elements.reduce((n, el) => {
    if (el.kind === 'alt') return n + el.branches.reduce((sum, branch) => sum + countArrows(branch.elements), 0)
    return el.kind === 'message' ? n + 1 : n
  }, 0)
}

const STYLE = `
:root{color-scheme:light;--line:#d8dce2;--soft:#f4f6f8;--mute:#5a6472;--accent:#1b5fc1}
*{box-sizing:border-box}
body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#1a1f27;background:#fff;display:grid;grid-template-columns:320px minmax(0,1fr);height:100vh}
aside{border-right:1px solid var(--line);background:var(--soft);display:flex;flex-direction:column;min-height:0}
.top{padding:16px;border-bottom:1px solid var(--line)}
h1{font-size:17px;margin:0 0 10px}h2{font-size:22px;margin:0;overflow-wrap:anywhere}h3{font-size:16px;margin:0;overflow-wrap:anywhere}
input[type=search]{width:100%;padding:8px 10px;font:inherit;border:1px solid #8a94a1;border-radius:6px;background:#fff;color:inherit}
label{display:flex;gap:8px;margin-top:10px;font-size:14px}
nav{overflow:auto;padding:8px}
nav a{display:flex;justify-content:space-between;gap:10px;font-size:14px;color:inherit;text-decoration:none;padding:7px 8px;border-radius:6px;overflow-wrap:anywhere}
nav a:hover{background:#e6eaef}nav a[aria-current]{background:var(--accent);color:#fff}
nav span:last-child{font-variant-numeric:tabular-nums}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
main{overflow:auto;padding:24px 32px 60px}
.meta{color:var(--mute);margin:4px 0 24px;font-size:14px}.rule{color:var(--mute);font-size:13px}
section{border-top:1px solid var(--line);padding:20px 0}
.drawing{overflow-x:auto;min-height:120px;margin-top:12px}.drawing svg{display:block;height:auto;max-width:100%}
details{font-size:13px;margin-top:8px}pre{background:var(--soft);padding:12px;overflow:auto;border-radius:6px}
@media(max-width:760px){body{display:block;height:auto}aside{border-right:0}nav{max-height:38vh}main{padding:20px 16px}.drawing svg{max-width:none}}
`

/** Runs in the browser. Diagrams are drawn only when scrolled into view. */
const SCRIPT = `
const features = JSON.parse(document.getElementById('data').textContent);
const byId = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const ready = typeof mermaid !== 'undefined';
if (ready) mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', maxTextSize: 1e6, theme: 'default', sequence: { useMaxWidth: false, wrap: true, width: 220 }, state: { useMaxWidth: false } });

let count = 0;
let queue = Promise.resolve();
const observer = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(target);
    queue = queue.then(async () => {
      if (!target.isConnected) return;
      try {
        target.innerHTML = (await mermaid.render('drawing' + ++count, target.source)).svg;
      } catch (error) {
        target.textContent = 'Could not draw this diagram: ' + error.message;
      }
    });
  }
}, { rootMargin: '500px' });

function show() {
  const query = byId('search').value.trim().toLowerCase();
  const matches = (f, d) =>
    (!byId('arrows').checked || d.arrows > 0) &&
    (query === '' || [f.file, d.rule, d.title, d.source].join(' ').toLowerCase().includes(query));
  const shown = features.map((f) => ({ file: f.file, diagrams: f.diagrams.filter((d) => matches(f, d)) })).filter((f) => f.diagrams.length > 0);
  let wanted = '';
  try { wanted = decodeURIComponent(location.hash.slice(1)); } catch {}
  const current = shown.find((f) => f.file === wanted) ?? shown[0];

  byId('features').replaceChildren(...shown.map((f) => {
    const link = el('a');
    link.href = '#' + encodeURIComponent(f.file);
    if (f === current) link.setAttribute('aria-current', 'page');
    link.append(el('span', '', f.file), el('span', '', f.diagrams.length));
    return link;
  }));

  observer.disconnect();
  if (!current) {
    byId('main').replaceChildren(el('p', '', 'No scenarios match.'));
    return;
  }
  const arrows = current.diagrams.filter((d) => d.arrows > 0).length;
  byId('main').replaceChildren(
    el('h2', '', current.file),
    el('p', 'meta', 'Diagrams: ' + current.diagrams.length + ', with arrows: ' + arrows),
    ...(ready ? [] : [el('p', '', 'Mermaid could not be loaded, so only the source is shown. Check your connection, or build the page with --mermaid.')]),
    ...current.diagrams.map((d) => {
      const section = el('section');
      if (d.rule) section.append(el('div', 'rule', d.rule));
      section.append(el('h3', '', d.title));
      const details = el('details');
      details.open = !ready;
      details.append(el('summary', '', 'Mermaid source'), el('pre', '', d.source));
      if (ready) {
        const drawing = el('div', 'drawing');
        drawing.source = d.source;
        section.append(drawing);
        observer.observe(drawing);
      }
      section.append(details);
      return section;
    }),
  );
}

let timer;
byId('search').oninput = () => { clearTimeout(timer); timer = setTimeout(show, 150); };
byId('arrows').onchange = show;
addEventListener('hashchange', () => { show(); byId('main').scrollTop = 0; });
show();
`

/** All diagrams on one HTML page, with a list of features and a search box. */
export function renderPage(features: PageFeature[], options: PageOptions = {}): string {
  // The heading shows the title, so leave out Mermaid's title block.
  const untitled = (source: string) => source.replace(/^---\n[\s\S]*?\n---\n/, '')
  const data = features.map((f) => ({
    file: f.file,
    diagrams: [
      ...(f.states ?? []).map((d) => ({ title: d.title, rule: 'State diagram', arrows: d.transitions.length, source: untitled(renderStateMermaid(d)) })),
      ...f.diagrams.map((d) => ({ title: d.title, rule: d.rule ?? '', arrows: countArrows(d.elements), source: untitled(renderMermaid(d)) })),
    ],
  }))
  const title = escapeHtml(options.title ?? (features.some((f) => f.states?.length) ? 'Diagrams' : 'Sequence diagrams'))
  const library =
    options.mermaid === undefined
      ? `<script src="${MERMAID_URL}" integrity="${MERMAID_HASH}" crossorigin="anonymous"></script>`
      : `<script>${scriptBody(options.mermaid)}</script>`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<aside>
<div class="top">
<h1>${title}</h1>
<input type="search" id="search" aria-label="Search scenarios" placeholder="Search scenarios">
<label><input type="checkbox" id="arrows"> Only diagrams with arrows</label>
</div>
<nav id="features" aria-label="Features"></nav>
</aside>
<main id="main"></main>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
${library}
<script>${SCRIPT}</script>
</body>
</html>
`
}
