// Small DOM helpers shared by the table's views.
export const $ = <E extends HTMLElement = HTMLElement>(s: string) => document.querySelector<E>(s)!;
export type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { aria?: Record<string, string>; data?: Record<string, string> } = {}, ...children: (Child | Child[])[]) {
  const el = document.createElement(tag);
  const { aria, data, ...rest } = props;
  Object.assign(el, rest);
  for (const [k, v] of Object.entries(aria ?? {})) el.setAttribute(`aria-${k}`, v);
  for (const [k, v] of Object.entries(data ?? {})) el.dataset[k] = v;
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
export const nodes = (...list: Child[]) => list.filter((c): c is Node | string => c !== null && c !== undefined && c !== false);
export const button = (text: string, onclick: () => void, props: Partial<HTMLButtonElement> & { aria?: Record<string, string> } = {}) => h('button', { type: 'button', textContent: text, onclick, ...props });
export const svgBox = (html: string, className: string) => {
  const wrap = h('span', { className });
  wrap.innerHTML = html;
  return wrap;
};
