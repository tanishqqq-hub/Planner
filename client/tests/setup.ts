// jsdom setup - shared stubs for browser APIs not present in jsdom

const w = globalThis as unknown as Record<string, any>;
if (!w.matchMedia) {
  w.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as any;
}

class RO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!w.ResizeObserver) w.ResizeObserver = RO;

if (!w.IntersectionObserver) w.IntersectionObserver = RO;
