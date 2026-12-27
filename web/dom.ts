// The page's elements: the one with an id, whether a panel is open where the person can come to see it, and a new one with properties, data-* attributes and children.

export const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export const inView = (panel: string): boolean => el<HTMLDetailsElement>(panel).open && el(panel).checkVisibility();

export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const { dataset, ...rest } = props as { dataset?: Record<string, string> };
  const e = Object.assign(document.createElement(tag), rest);
  Object.assign(e.dataset, dataset);
  // A label that is a button, of a file that the page takes, is one for the keyboard and a screen reader too (app.ts, pressesControl).
  if (tag === 'label' && e.classList.contains('button')) {
    e.tabIndex = 0;
    e.setAttribute('role', 'button');
  }
  e.append(...children);
  return e;
};
