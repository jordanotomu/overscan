/**
 * Puts an engine frame on screen without throwing the old one away. Setting
 * innerHTML sixty times a second would work, but every <image> would be a new
 * element, and a new element can paint one blank frame while its file loads.
 */
export class FrameView {
  private readonly host: HTMLElement;
  private readonly parser = document.createElement('template');
  /** One element per photo, reused for as long as the view lives. */
  private readonly photos = new Map<string, Element>();
  private last = '';

  constructor(host: HTMLElement) {
    this.host = host;
  }

  show(svg: string): void {
    if (svg === this.last) return;
    this.last = svg;
    this.parser.innerHTML = svg;
    const next = this.parser.content.firstElementChild;
    if (!next) return;
    const current = this.host.firstElementChild;
    if (current) this.patch(current, next);
    else this.host.append(this.adopt(next));
  }

  /** Swap freshly parsed photos for the ones already loaded. */
  private adopt(node: Element): Element {
    for (const image of node.matches('image') ? [node] : [...node.querySelectorAll('image')]) {
      const known = this.photo(image);
      if (known === image) continue;
      if (image === node) return known;
      image.replaceWith(known);
    }
    return node;
  }

  private photo(image: Element): Element {
    const href = image.getAttribute('href') ?? '';
    const known = this.photos.get(href);
    // While a transition shows one photo twice, the second copy needs its own element.
    if (!known || known === image) {
      this.photos.set(href, image);
      return image;
    }
    if (known.isConnected && !this.leaving.has(known)) return image;
    copyAttributes(known, image);
    return known;
  }

  /** Elements about to be replaced during the current patch. */
  private readonly leaving = new Set<Element>();

  private patch(current: Element, next: Element): void {
    const sameKind = current.tagName === next.tagName;
    const samePhoto = current.tagName !== 'image' || current.getAttribute('href') === next.getAttribute('href');
    if (!sameKind || !samePhoto) {
      for (const el of [current, ...current.querySelectorAll('image')]) this.leaving.add(el);
      current.replaceWith(this.adopt(next));
      this.leaving.clear();
      return;
    }
    copyAttributes(current, next);
    const before = [...current.children];
    const after = [...next.children];
    after.forEach((child, i) => {
      const old = before[i];
      if (old) this.patch(old, child);
      else current.append(this.adopt(child));
    });
    for (const extra of before.slice(after.length)) extra.remove();
  }
}

function copyAttributes(to: Element, from: Element): void {
  for (const name of to.getAttributeNames()) if (!from.hasAttribute(name)) to.removeAttribute(name);
  for (const { name, value } of from.attributes) if (to.getAttribute(name) !== value) to.setAttribute(name, value);
}
