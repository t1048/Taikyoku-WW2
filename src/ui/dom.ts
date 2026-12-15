/** 小さな DOM の道具。文字列は必ずテキストとして入る（innerHTML は使わない）。 */
export type Child = Node | string | number | null | undefined | false;

type Props = Record<string, unknown>;

/** h('button.big.red', { onclick, title }, '文') */
export function h<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, props?: Props | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag as K);
  if (tag === 'button') (el as HTMLButtonElement).type = 'button';
  if (classes.length) el.className = classes.join(' ');
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null) continue;
      if (k === 'style') el.setAttribute('style', String(v));
      else if (k === 'cls') { if (v) el.className += (el.className ? ' ' : '') + String(v); }
      else if (k.includes('-') || k === 'role' || k === 'for') el.setAttribute(k, String(v));
      else (el as unknown as Props)[k] = v;
    }
  }
  put(el, ...children);
  return el;
}

export function put(el: Element, ...children: (Child | Child[])[]): void {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'number' ? String(c) : c);
  }
}

export function fill(el: Element, ...children: (Child | Child[])[]): void {
  el.replaceChildren();
  put(el, ...children);
}

/** 変わった時だけ書く */
export function setText(el: Element, s: string): void {
  if (el.textContent !== s) el.textContent = s;
}

/** 短い（…）の途中で折り返さない */
export function keepParens(s: string): Child[] {
  return s.split(/(（[^（）]{1,8}）)/).map((x) => (x.startsWith('（') && x.length <= 10 ? h('span.keep', null, x) : x));
}
