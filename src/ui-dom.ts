export function element<E extends Element>(selector: string, kind: { new(): E }, root: ParentNode = document): E {
  const node = root.querySelector(selector);
  if (!(node instanceof kind)) throw new Error(`Missing UI element ${selector}`);
  return node;
}

export function translate(root: ParentNode, text: Record<string, string>) {
  for (const [key, attribute] of [
    ["text", "textContent"],
    ["label", "aria-label"],
    ["title", "title"],
    ["description", "content"],
  ]) {
    for (const node of root.querySelectorAll(`[data-${key}]`)) {
      const value = node.getAttribute(`data-${key}`);
      if (!value) continue;
      const copy = Object.getOwnPropertyDescriptor(text, value)?.value;
      if (typeof copy !== "string") throw new Error(`Unknown UI text ${value}`);
      if (attribute === "textContent") node.textContent = copy;
      else node.setAttribute(attribute, copy);
    }
  }
}

export function iconMarkup(markup: string) {
  return markup
    .replace("<svg", '<svg aria-hidden="true"')
    .replace('class="lucide', 'class="icon lucide');
}
