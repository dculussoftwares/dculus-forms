/**
 * A picked file uploads straight away: the chip shows it is uploading, the
 * stored key replaces the File in the answer, and a failed upload can be retried.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// jsdom lacks these; @dculus/ui reads matchMedia at import time and Radix needs ResizeObserver.
vi.hoisted(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type FormPage, FileUploadField, FillableFormFieldValidation } from '@dculus/types';
import { RendererMode } from '@dculus/utils';
import { FormResponseContext, PageRenderer, useFormResponseStore } from '@dculus/ui';

const KEY = 'files/form-response/form-1/1764000000000-0b4c1b8e-6f8e-4c55-9f6c-1d2b3c4d5e6f-cv.pdf';

const pages: FormPage[] = [
  {
    id: 'p-1',
    title: 'Files',
    order: 0,
    fields: [new FileUploadField('cv', 'CV', '', '', new FillableFormFieldValidation(false), [], 5, 2)],
  },
];

const renderForm = (uploadFile?: (file: File, fieldId: string) => Promise<string>) =>
  render(
    <FormResponseContext.Provider
      value={{
        mode: RendererMode.SUBMISSION,
        formId: 'form-1',
        onFormSubmit: vi.fn(),
        hiddenFieldIds: new Set(),
        hiddenPageIds: new Set(),
        getHiddenFieldIds: () => new Set(),
        requiredOverrides: new Map(),
        getRequiredOverrides: () => new Map(),
        uploadFile,
      }}
    >
      <PageRenderer pages={pages} />
    </FormResponseContext.Provider>
  );

const pick = (file: File) =>
  act(async () => {
    fireEvent.change(screen.getByTestId('file-upload-input-cv'), { target: { files: [file] } });
  });

const storedAnswer = () => useFormResponseStore.getState().getPageResponses('p-1').cv;

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('file upload on pick', () => {
  beforeEach(() => {
    useFormResponseStore.getState().clearAllResponses();
  });

  it('uploads the picked file and keeps its key, under its own name', async () => {
    const upload = deferred<string>();
    const uploadFile = vi.fn(() => upload.promise);
    renderForm(uploadFile);
    const file = new File(['x'], 'My CV.pdf', { type: 'application/pdf' });

    await pick(file);

    expect(uploadFile).toHaveBeenCalledWith(file, 'cv');
    expect(screen.getByRole('status')).toHaveTextContent('Uploading…');

    await act(async () => upload.resolve(KEY));

    await waitFor(() => expect(storedAnswer()).toEqual([KEY]));
    expect(screen.queryByText('Uploading…')).not.toBeInTheDocument();
    expect(screen.getByTestId('file-upload-chip-name')).toHaveTextContent('My CV.pdf');
  });

  it('shows why an upload failed and uploads again on retry', async () => {
    const uploadFile = vi
      .fn<(file: File, fieldId: string) => Promise<string>>()
      .mockRejectedValueOnce(new Error('Uploads are busy right now. Please try again in a moment.'))
      .mockResolvedValueOnce(KEY);
    renderForm(uploadFile);

    await pick(new File(['x'], 'cv.pdf', { type: 'application/pdf' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Uploads are busy right now');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    });

    await waitFor(() => expect(storedAnswer()).toEqual([KEY]));
    expect(uploadFile).toHaveBeenCalledTimes(2);
  });

  it('drops the result of an upload whose file was removed meanwhile', async () => {
    const upload = deferred<string>();
    renderForm(() => upload.promise);

    await pick(new File(['x'], 'cv.pdf', { type: 'application/pdf' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove cv.pdf' }));
    });
    await act(async () => upload.resolve(KEY));

    expect(storedAnswer() ?? []).toEqual([]);
  });

  it('keeps the key of an upload that finishes after the respondent left the page', async () => {
    const upload = deferred<string>();
    const { unmount } = renderForm(() => upload.promise);

    await pick(new File(['x'], 'cv.pdf', { type: 'application/pdf' }));
    unmount();
    await act(async () => upload.resolve(KEY));

    expect(storedAnswer()).toEqual([KEY]);
  });

  it('keeps both keys when two uploads finish before the next render', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const uploadFile = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderForm(uploadFile);
    const a = new File(['a'], 'a.pdf', { type: 'application/pdf' });
    const b = new File(['b'], 'b.pdf', { type: 'application/pdf' });

    await act(async () => {
      fireEvent.change(screen.getByTestId('file-upload-input-cv'), { target: { files: [a, b] } });
    });
    await act(async () => {
      first.resolve(`${KEY}-a`);
      second.resolve(`${KEY}-b`);
    });

    await waitFor(() => expect(storedAnswer()).toEqual([`${KEY}-a`, `${KEY}-b`]));
  });

  it('shows nothing for a failed upload whose file was removed', async () => {
    const upload = deferred<string>();
    renderForm(() => upload.promise);

    await pick(new File(['x'], 'cv.pdf', { type: 'application/pdf' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove cv.pdf' }));
    });
    await act(async () => upload.reject(new Error('Uploads are busy right now.')));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('keeps the File for the host to upload at submit when no uploader is given', async () => {
    renderForm();
    const file = new File(['x'], 'cv.pdf', { type: 'application/pdf' });

    await pick(file);

    await waitFor(() => expect(storedAnswer()).toEqual([file]));
    expect(screen.queryByText('Uploading…')).not.toBeInTheDocument();
  });
});
