/** The few properties of a book's style sheet that change what is read, not how it is laid out. */
export type Look = { i?: boolean; b?: boolean; none?: boolean; block?: boolean; float?: boolean; shift?: 'super' | 'sub'; plainList?: boolean };

export type Element = { name: string; id?: string; classes: string[] };

type Simple = { tag?: string; id?: string; classes: string[] };
type Rule = { path: Simple[]; look: Look; weight: number };

export type Styles = { byKey: Map<string, Rule[]>; /** The book writes the quotation marks of <q> itself. */ ownQuotes: boolean };

export function parseLook(css: string): Look {
  const look: Look = {};
  for (const part of css.split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    const name = part.slice(0, at).trim().toLowerCase();
    const value = part.slice(at + 1).replace(/!\s*important/i, '').trim().toLowerCase();
    if (name === 'font-style' && value !== 'inherit') look.i = /^(italic|oblique)/.test(value);
    else if (name === 'font-weight' && /^(bold|normal|lighter|\d+)/.test(value)) look.b = /^bold/.test(value) || Number(value) >= 600;
    else if (name === 'display') { look.none = value === 'none'; look.block = value === 'block'; }
    else if (name === 'float') look.float = value !== 'none';
    else if (name === 'vertical-align' && (value === 'super' || value === 'sub')) look.shift = value;
    else if ((name === 'list-style' || name === 'list-style-type')) look.plainList = /\bnone\b/.test(value);
  }
  return look;
}

function parseSimple(text: string): Simple | undefined {
  // Attributes, states and siblings are left out: a rule that cannot be checked is not applied.
  if (!/^[\w-]*(?:[.#][\w-]+)*$|^\*(?:[.#][\w-]+)*$/.test(text)) return undefined;
  const tag = /^[\w-]+/.exec(text)?.[0].toLowerCase();
  return { tag, id: /#([\w-]+)/.exec(text)?.[1], classes: [...text.matchAll(/\.([\w-]+)/g)].map((m) => m[1]) };
}

export function parseStyles(sheets: string[]): Styles {
  const byKey = new Map<string, Rule[]>();
  const css = sheets.join('\n').replace(/\/\*[\s\S]*?\*\/|<!--|-->/g, '').replace(/@(?:import|charset|namespace)[^;{]*;/gi, '');
  let order = 0;
  const add = (selectors: string, body: string) => {
    const look = parseLook(body);
    if (!Object.keys(look).length) return;
    for (const selector of selectors.split(',')) {
      const path = selector.replace(/>/g, ' ').trim().split(/\s+/).map(parseSimple);
      if (!path.length || path.some((p) => !p)) continue;
      const known = path as Simple[];
      const last = known[known.length - 1];
      const weight = known.reduce((a, p) => a + (p.id ? 1e8 : 0) + p.classes.length * 1e6 + (p.tag ? 1e4 : 0), 0) + order++ / 1e4;
      const key = last.classes.length ? `.${last.classes[0]}` : last.tag ?? (last.id ? `#${last.id}` : '*');
      byKey.set(key, [...(byKey.get(key) ?? []), { path: known, look, weight }]);
    }
  };
  // Blocks such as @media are skipped whole: most are for other devices.
  const re = /([^{}]*)\{([^{}]*)\}/g;
  const flat = css.replace(/@[\w-]+[^{};]*\{(?:[^{}]|\{[^{}]*\})*\}/g, '');
  for (let m = re.exec(flat); m; m = re.exec(flat)) add(m[1], m[2]);
  return { byKey, ownQuotes: /(^|[\s,}])q\s*::?(before|after)|quotes\s*:\s*none/i.test(css) };
}

const matches = (s: Simple, el: Element) => (!s.tag || s.tag === el.name) && (!s.id || s.id === el.id) && s.classes.every((c) => el.classes.includes(c));

/** `trail` goes from the root to the element. */
export function lookOf(styles: Styles, trail: Element[], inline?: string): Look {
  const el = trail[trail.length - 1];
  const found: Rule[] = [];
  for (const key of [el.name, '*', ...(el.id ? [`#${el.id}`] : []), ...el.classes.map((c) => `.${c}`)]) {
    for (const rule of styles.byKey.get(key) ?? []) {
      let p = rule.path.length - 1;
      if (!matches(rule.path[p], el)) continue;
      p--;
      for (let t = trail.length - 2; t >= 0 && p >= 0; t--) if (matches(rule.path[p], trail[t])) p--;
      if (p < 0) found.push(rule);
    }
  }
  found.sort((a, b) => a.weight - b.weight);
  return Object.assign({}, ...found.map((r) => r.look), inline ? parseLook(inline) : {});
}
