import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FileChip, FileUploadInput, fileLimitsHelpId } from './FileUploadInput';

const attrsOf = (html: string, role: string) =>
  html.match(new RegExp(`<[^>]*role="${role}"[^>]*>`))?.[0] ?? '';

describe('FileChip upload progress', () => {
  it('shows a determinate progressbar named after the file once progress is known', () => {
    const html = renderToStaticMarkup(
      <FileChip
        name="My CV.pdf"
        upload={{ status: 'uploading', progress: 0.424 }}
      />
    );
    const bar = attrsOf(html, 'progressbar');
    expect(bar).toContain('aria-label="Uploading My CV.pdf"');
    expect(bar).toContain('aria-valuemin="0"');
    expect(bar).toContain('aria-valuemax="100"');
    expect(bar).toContain('aria-valuenow="42"');
    expect(bar).toContain('aria-valuetext="42%"');
    expect(html).toContain('42%');
    expect(html).toContain('data-upload-status="uploading"');
  });

  it('falls back to an indeterminate "Uploading…" without progress', () => {
    const html = renderToStaticMarkup(
      <FileChip name="cv.pdf" upload={{ status: 'uploading' }} />
    );
    expect(html).not.toContain('role="progressbar"');
    expect(attrsOf(html, 'status')).not.toBe('');
    expect(html).toContain('Uploading…');
    expect(html).toContain('data-upload-status="uploading"');
  });

  it('clamps progress into 0–100', () => {
    const html = renderToStaticMarkup(
      <FileChip name="cv.pdf" upload={{ status: 'uploading', progress: 1.7 }} />
    );
    expect(attrsOf(html, 'progressbar')).toContain('aria-valuenow="100"');
  });

  it('shows no progress for a finished or failed file', () => {
    expect(renderToStaticMarkup(<FileChip name="cv.pdf" />)).toContain(
      'data-upload-status="done"'
    );
    const failed = renderToStaticMarkup(
      <FileChip name="cv.pdf" upload={{ status: 'failed', message: 'Nope' }} />
    );
    expect(failed).not.toContain('role="progressbar"');
    expect(failed).toContain('data-upload-status="failed"');
  });
});

describe('FileUploadInput limits help line', () => {
  const render = (
    props: Partial<React.ComponentProps<typeof FileUploadInput>> = {}
  ) =>
    renderToStaticMarkup(
      <FileUploadInput
        fieldId="cv"
        value={[]}
        onChange={() => undefined}
        maxFiles={3}
        maxMb={5}
        allowedMimeTypes={['application/pdf', 'image/png', 'image/jpeg']}
        isInteractive
        hasError={false}
        {...props}
      />
    );

  it('names the accepted types, size and count before anything is picked', () => {
    const html = render();
    expect(html).toContain(`id="${fileLimitsHelpId('cv')}"`);
    expect(html).toContain('PDF, PNG, JPG · up to 5 MB each · up to 3 files');
  });

  it('describes the input with the help line, then the field hint and error', () => {
    const input =
      render({ ariaDescribedBy: 'cv-error cv-hint' }).match(
        /<input[^>]*>/
      )?.[0] ?? '';
    expect(input).toContain(
      'aria-describedby="cv-file-limits cv-error cv-hint"'
    );
    expect(render().match(/<input[^>]*>/)?.[0]).toContain(
      'aria-describedby="cv-file-limits"'
    );
  });

  it('says any file type when the field allows every type', () => {
    expect(render({ allowedMimeTypes: [], maxFiles: 1, maxMb: 10 })).toContain(
      'Any file type · up to 10 MB · 1 file'
    );
  });
});
