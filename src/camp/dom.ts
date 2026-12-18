// Small DOM helpers shared by the camp's screens.
import { heroCrestSvg } from '../ui/crests';

export type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'data') for (const [d, x] of Object.entries(v as Record<string, string>)) el.dataset[d] = x;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k in el) (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.filter((c): c is Node | string => c !== null && c !== undefined && c !== false));
  return el;
}
export const btn = (text: string, onclick: () => void, cls = 'btn', extra: Record<string, unknown> = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, text);
export const crest = (classId: string) => { const d = h('span', { class: 'crest', 'aria-hidden': 'true' }); d.innerHTML = heroCrestSvg(classId); return d; };
