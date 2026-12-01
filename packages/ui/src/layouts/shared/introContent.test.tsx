import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RendererMode } from '@dculus/utils';
import { describe, expect, it, vi } from 'vitest';
import { IntroEditor, type IntroContentEditing } from './introContent';

vi.mock('../../rich-text-editor/LexicalRichTextEditor', async () => {
  const React = await import('react');
  return {
    LexicalRichTextEditor: ({ placeholder }: { placeholder?: string }) =>
      React.createElement('div', { 'data-placeholder': placeholder }),
  };
});

vi.mock('../../hooks/useRecall', () => ({
  hasRecallInHtml: () => true,
  useRecallHtml: () => '',
}));

const editing: IntroContentEditing = {
  isEditMode: false,
  setIsEditMode: vi.fn(),
  hasUnsavedChanges: false,
  tempContent: '<p>Welcome {{name}}</p>',
  editorKey: 0,
  handleContentChange: vi.fn(),
  handleSave: vi.fn(),
  handleCancel: vi.fn(),
  mentionFields: [],
};

describe('IntroEditor', () => {
  it('hides the empty rich-text placeholder when recalled content resolves blank', () => {
    const markup = renderToStaticMarkup(
      createElement(IntroEditor, { editing, mode: RendererMode.SUBMISSION })
    );

    expect(markup).toContain('data-placeholder=""');
  });

  it('keeps the normal placeholder in builder mode', () => {
    const markup = renderToStaticMarkup(
      createElement(IntroEditor, { editing, mode: RendererMode.BUILDER })
    );

    expect(markup).toContain('data-placeholder="Enter your content..."');
  });
});
