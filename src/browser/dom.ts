export function find<T extends Element>(type: abstract new () => T, selector: string, root: ParentNode = document): T {
  const element = root.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`Expected ${type.name} at ${selector}`);
  }
  return element;
}

export function findAll<T extends Element>(type: abstract new () => T, selector: string, root: ParentNode = document): T[] {
  return [...root.querySelectorAll(selector)].filter((element): element is T => element instanceof type);
}

export function closestOf<T extends Element>(type: abstract new () => T, target: EventTarget | null, selector: string): T | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const match = target.closest(selector);
  return match instanceof type ? match : null;
}

export const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const isPhone = (): boolean => innerWidth < 760;

export const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
