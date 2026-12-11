import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FormLayout } from '@dculus/types';

vi.mock('../../hooks/useBackgroundVideo', () => ({
  useBackgroundVideo: () => ({ hasVideoBackground: false, videoUrl: '' }),
}));
vi.mock('./surface', () => ({
  BackgroundLayers: () => null,
  HeroMedia: () => null,
  buildOuterBackgroundStyle: () => ({}),
}));

import { CardStage } from './CardStage';

const stage = (layout: Partial<FormLayout>) =>
  renderToStaticMarkup(
    <CardStage layout={layout as FormLayout}>
      <p>statement</p>
    </CardStage>
  );

// What a dark stage has to restate so text stays readable: inherited text, greys, rich text
const DARK_COLOURS = [
  'text-foreground',
  '[--foreground:0_0%_98%]',
  '[--muted-foreground:0_0%_80%]',
  '.editor-heading-h1]:!text-white',
  '.editor-paragraph]:!text-gray-100',
  '.editor-quote]:!text-gray-200',
  '.editor-link]:!text-blue-200',
  '[role=combobox][data-placeholder]]:!text-gray-300',
];

describe('CardStage text colours', () => {
  it.each([
    ['the tinted hero layout', { code: 'L8', theme: 'light' }],
    ['a dark theme', { code: 'L9', theme: 'dark' }],
    [
      'a dark owner colour',
      { code: 'L9', theme: 'light', isCustomBackgroundColorEnabled: true, customBackGroundColor: '#101828' },
    ],
  ])('restates light text colours on %s', (_name, layout) => {
    const html = stage(layout as Partial<FormLayout>).replace(/&amp;/g, '&');
    for (const colour of DARK_COLOURS) expect(html).toContain(colour);
  });

  it('leaves a light stage alone', () => {
    const html = stage({ code: 'L9', theme: 'light' as FormLayout['theme'] });
    for (const colour of DARK_COLOURS) expect(html).not.toContain(colour);
  });
});
