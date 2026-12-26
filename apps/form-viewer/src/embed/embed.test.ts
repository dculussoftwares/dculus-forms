import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The loader is served verbatim to host pages, so it is tested as a script, not imported.
const source = readFileSync(resolve(process.cwd(), 'src/embed/embed.js'), 'utf8');

type EmbedWindow = Window & { __dculusEmbedLoaded?: boolean; dculusForms?: { refresh(): void } };

const NativeObserver = window.MutationObserver;
let observers: MutationObserver[] = [];

/** Lets MutationObserver callbacks and the loader's deferred re-scan run. */
const settle = () => new Promise((done) => setTimeout(done, 20));

const container = (mode = 'inline') =>
  `<main><div data-dculus-form="abc123" data-dculus-mode="${mode}"></div></main>`;

function loadEmbedScript() {
  const script = document.createElement('script');
  script.src = 'https://viewer.example.test/embed.js';
  document.head.appendChild(script);
  new Function(source)();
}

describe('embed.js', () => {
  beforeEach(() => {
    observers = [];
    window.MutationObserver = class extends NativeObserver {
      constructor(callback: MutationCallback) {
        super(callback);
        observers.push(this);
      }
    };
  });

  afterEach(() => {
    observers.forEach((observer) => observer.disconnect());
    window.MutationObserver = NativeObserver;
    delete (window as EmbedWindow).__dculusEmbedLoaded;
    delete (window as EmbedWindow).dculusForms;
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('mounts a container that is already on the page', () => {
    document.body.innerHTML = container();
    loadEmbedScript();
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('mounts a container added after the script ran, without refresh()', async () => {
    loadEmbedScript();
    document.body.innerHTML = container();
    await settle();
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('mounts again after a client-side router swaps the body', async () => {
    document.body.innerHTML = container('lightbox');
    loadEmbedScript();

    for (const page of ['<main>About</main>', container('lightbox')]) {
      const body = document.createElement('body');
      body.innerHTML = page;
      document.body.replaceWith(body);
      await settle();
    }

    expect(document.querySelectorAll('[data-dculus-trigger]')).toHaveLength(1);
  });

  it('closes an open popup when its container is removed', async () => {
    document.body.innerHTML = container('lightbox');
    loadEmbedScript();
    document.querySelector<HTMLButtonElement>('[data-dculus-trigger]')!.click();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    document.querySelector('main')!.remove();
    await settle();

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });

  it('does not mount twice when the host also calls refresh()', async () => {
    loadEmbedScript();
    document.body.innerHTML = container();
    (window as EmbedWindow).dculusForms!.refresh();
    await settle();
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
  });

  it('asks the frame not to count views only for a preview container', () => {
    document.body.innerHTML =
      '<div data-dculus-form="abc123" data-dculus-preview="true"></div><div data-dculus-form="abc123"></div>';
    loadEmbedScript();
    const [preview, real] = [...document.querySelectorAll('iframe')].map((frame) => new URL(frame.src));
    expect(preview.searchParams.get('preview')).toBe('1');
    expect(real.searchParams.has('preview')).toBe(false);
  });

  it('pins a floating button to its corner, with readable text on a light colour', () => {
    document.body.innerHTML =
      '<div data-dculus-form="abc123" data-dculus-mode="lightbox" data-dculus-position="bottom-left" data-dculus-color="#ffee00"></div>';
    loadEmbedScript();
    const { style } = document.querySelector<HTMLButtonElement>('[data-dculus-trigger]')!;
    expect([style.position, style.left, style.right, style.bottom]).toEqual(['fixed', '20px', '', '20px']);
    expect(style.color).toBe('rgb(15, 23, 42)');
  });

  it('marks a floating button with its attention effect and colour', () => {
    document.body.innerHTML =
      '<div data-dculus-form="abc123" data-dculus-mode="lightbox" data-dculus-position="bottom-right" data-dculus-color="#ff0000" data-dculus-effect="glow"></div>';
    loadEmbedScript();
    const button = document.querySelector<HTMLButtonElement>('[data-dculus-trigger]')!;
    expect(button.getAttribute('data-dculus-effect')).toBe('glow');
    expect(button.style.getPropertyValue('--dculus-color')).toBe('#ff0000');
    expect(document.getElementById('dculus-embed-style')!.textContent).toContain('dculus-glow');
  });

  it.each([
    ['inline', 'iframe'],
    ['lightbox', '[data-dculus-trigger]'],
  ])('mounts the same %s element again after it was detached', async (mode, child) => {
    document.body.innerHTML = container(mode);
    loadEmbedScript();
    const element = document.querySelector('main')!;

    element.remove();
    await settle();
    document.body.appendChild(element);
    await settle();

    expect(element.querySelectorAll(child)).toHaveLength(1);
  });
});
