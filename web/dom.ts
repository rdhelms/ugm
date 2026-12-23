// The page's elements: the one with an id, and a new one with properties, data-* attributes and children.

export const el = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const { dataset, ...rest } = props as { dataset?: Record<string, string> };
  const e = Object.assign(document.createElement(tag), rest);
  Object.assign(e.dataset, dataset);
  e.append(...children);
  return e;
};
