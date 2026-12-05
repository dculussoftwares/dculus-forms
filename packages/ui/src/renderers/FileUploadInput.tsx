import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { isFileTypeAllowed } from '@dculus/types';
import { useFormResponseStore } from '../stores/useFormResponseStore';

const WRAP_TEXT_CLASS = 'leading-snug break-words [overflow-wrap:anywhere]';

export interface FileUploadInputProps {
  fieldId: string;
  /** Stored keys (already uploaded) mixed with newly picked File objects. */
  value: unknown;
  onChange: (next: (string | File)[]) => void;
  maxFiles: number;
  maxMb: number;
  allowedMimeTypes: string[];
  isInteractive: boolean;
  hasError: boolean;
  /**
   * Uploads a picked file and resolves with its storage key, which then
   * replaces the File in the value. Without it, picked Files stay in the value.
   */
  uploadFile?: (file: File, fieldId: string) => Promise<string>;
}

type UploadState = { status: 'uploading' } | { status: 'failed'; message: string };

const nameFromKey = (k: string) => (k.split('/').pop() ?? k).replace(/^\d{13}-[0-9a-f-]{36}-/i, '');

const FileChip: React.FC<{
  name: string;
  upload?: UploadState;
  onRemove?: () => void;
  onRetry?: () => void;
}> = ({ name, upload, onRemove, onRetry }) => (
  <div
    className="rounded-lg px-3 py-2 text-xs"
    style={{
      backgroundColor: '#f7f7f8',
      border: `1px solid ${upload?.status === 'failed' ? '#b42318' : 'rgba(81,76,84,0.12)'}`,
      color: '#4c414e',
    }}
    data-upload-status={upload?.status ?? 'done'}
  >
    <div className="flex items-center justify-between">
      <span className="flex min-w-0 items-center gap-2">
        {upload?.status === 'uploading' && (
          <Loader2 className="h-3.5 w-3.5 flex-shrink-0 animate-spin" aria-hidden="true" style={{ color: '#655d67' }} />
        )}
        <span data-testid="file-upload-chip-name" className={`min-w-0 ${WRAP_TEXT_CLASS}`}>{name}</span>
        {upload?.status === 'uploading' && (
          <span className="flex-shrink-0" style={{ color: '#655d67' }} role="status">Uploading…</span>
        )}
      </span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${name}`}
          className="ml-2 flex-shrink-0 transition-colors text-lg leading-none"
          style={{ color: '#655d67' }}
          onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = '#ce5d55'}
          onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = '#655d67'}
        >
          &times;
        </button>
      )}
    </div>
    {upload?.status === 'failed' && (
      <div role="alert" className="mt-1 flex flex-wrap items-center gap-x-2" style={{ color: '#b42318' }}>
        <span className={WRAP_TEXT_CLASS}>{upload.message}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="font-medium underline underline-offset-2">
            Try again
          </button>
        )}
      </div>
    )}
  </div>
);

/**
 * File upload control. Files that break the size, type or count limits are
 * not silently dropped: the reason is shown under the drop zone. With
 * `uploadFile`, each accepted file uploads straight away and its storage key
 * replaces it in the value; a failed upload keeps the File and offers a retry.
 */
/**
 * Swaps an uploaded File for its key wherever the response store holds it,
 * for an upload that finishes after its control left the screen (the
 * respondent moved to another page): the answer and any draft keep the file.
 */
function swapUploadedFileInStore(file: File, key: string): void {
  const { responses, setFieldValue } = useFormResponseStore.getState();
  for (const [pageId, page] of Object.entries(responses)) {
    for (const [answerFieldId, answer] of Object.entries(page ?? {})) {
      if (Array.isArray(answer) && answer.includes(file)) {
        setFieldValue(pageId, answerFieldId, answer.map(item => (item === file ? key : item)));
      }
    }
  }
}

export const FileUploadInput: React.FC<FileUploadInputProps> = ({
  fieldId,
  value,
  onChange,
  maxFiles,
  maxMb,
  allowedMimeTypes,
  isInteractive,
  hasError,
  uploadFile,
}) => {
  const [rejections, setRejections] = useState<string[]>([]);
  const [uploads, setUploads] = useState<ReadonlyMap<File, UploadState>>(new Map());
  // Display names of files this control uploaded; a stored key only keeps a sanitised name.
  const [uploadedNames, setUploadedNames] = useState<ReadonlyMap<string, string>>(new Map());

  const raw: (string | File)[] = Array.isArray(value) ? value : [];
  const existing = raw.filter((v): v is string => typeof v === 'string');
  const pending = raw.filter((v): v is File => v instanceof File);
  const total = existing.length + pending.length;

  // An upload finishes later; it must swap its File in the value as it is then.
  const valueRef = useRef(raw);
  valueRef.current = raw;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const setUpload = useCallback((file: File, state: UploadState | null) => {
    setUploads(prev => {
      const next = new Map(prev);
      if (state) next.set(file, state);
      else next.delete(file);
      return next;
    });
  }, []);

  const startUpload = useCallback(
    (file: File) => {
      if (!uploadFile) return;
      setUpload(file, { status: 'uploading' });
      uploadFile(file, fieldId).then(
        key => {
          if (!mountedRef.current) {
            swapUploadedFileInStore(file, key);
            return;
          }
          setUpload(file, null);
          const current = valueRef.current;
          // Removed while uploading: the stored copy is left for the server to clean up.
          if (!current.includes(file)) return;
          setUploadedNames(prev => new Map(prev).set(key, file.name));
          const next = current.map(item => (item === file ? key : item));
          // Another upload may finish before the next render: it must build on this value.
          valueRef.current = next;
          onChangeRef.current(next);
        },
        (error: unknown) => {
          if (!mountedRef.current) return;
          // Removed while uploading: nothing is left to retry.
          if (!valueRef.current.includes(file)) {
            setUpload(file, null);
            return;
          }
          const message =
            error instanceof Error && error.message ? error.message : `Could not upload "${file.name}". Please try again.`;
          setUpload(file, { status: 'failed', message });
        }
      );
    },
    [uploadFile, fieldId, setUpload]
  );

  // Files already in the value when it mounts (kept across a sign-in) upload too.
  useEffect(() => {
    if (!uploadFile) return;
    for (const item of valueRef.current) {
      if (item instanceof File) startUpload(item);
    }
    // Only on mount: later picks start their own upload.
  }, []);

  const onFiles = (files: FileList | null) => {
    if (!files || !isInteractive) return;
    const problems: string[] = [];
    const accepted: File[] = [];

    for (const file of Array.from(files)) {
      if (file.size > maxMb * 1024 * 1024) {
        problems.push(`"${file.name}" is larger than ${maxMb} MB and was not added.`);
      } else if (!isFileTypeAllowed(file.type, allowedMimeTypes)) {
        problems.push(`"${file.name}" is not an allowed file type and was not added.`);
      } else {
        accepted.push(file);
      }
    }

    const room = Math.max(maxFiles - total, 0);
    if (accepted.length > room) {
      const skipped = accepted.length - room;
      problems.push(
        `Only ${maxFiles} file${maxFiles > 1 ? 's are' : ' is'} allowed here. ${skipped} extra file${skipped > 1 ? 's were' : ' was'} not added.`
      );
    }

    setRejections(problems);
    const added = accepted.slice(0, room);
    if (added.length > 0) {
      onChange([...existing, ...pending, ...added]);
      added.forEach(startUpload);
    }
  };

  const remove = (next: (string | File)[]) => {
    setRejections([]);
    // Forget the upload state of removed files, so a failed one is not kept around.
    const removed = pending.filter(file => !next.includes(file));
    if (removed.length > 0) {
      setUploads(prev => {
        const kept = new Map(prev);
        removed.forEach(file => kept.delete(file));
        return kept;
      });
    }
    valueRef.current = next;
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {existing.map((key, i) => (
        <FileChip
          key={key}
          name={uploadedNames.get(key) ?? nameFromKey(key)}
          onRemove={isInteractive ? () => remove([...existing.filter((_, j) => j !== i), ...pending]) : undefined}
        />
      ))}
      {pending.map((file, i) => (
        <FileChip
          key={`${i}-${file.name}`}
          name={file.name}
          upload={uploads.get(file)}
          onRemove={isInteractive ? () => remove([...existing, ...pending.filter((_, j) => j !== i)]) : undefined}
          onRetry={isInteractive && uploadFile ? () => startUpload(file) : undefined}
        />
      ))}

      {isInteractive && total < maxFiles && (
        <label
          htmlFor={`ff-${fieldId}`}
          data-testid={`file-upload-drop-zone-${fieldId}`}
          className="border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-all duration-150 block"
          style={{
            borderColor: hasError || rejections.length ? '#ce5d55' : 'rgba(81,76,84,0.18)',
            backgroundColor: hasError ? 'rgba(206,93,85,0.03)' : '#f7f7f8',
          }}
          onDragOver={e => { e.preventDefault(); e.stopPropagation(); }}
          onDrop={e => { e.preventDefault(); e.stopPropagation(); onFiles(e.dataTransfer.files); }}
        >
          <Upload className="w-7 h-7 mx-auto mb-2" style={{ color: '#dedcde' }} />
          <p className="text-sm font-medium" style={{ color: '#655d67' }}>
            {existing.length > 0 ? 'Add more files' : 'Click or drag files here'}
          </p>
          <p className="text-xs mt-0.5" style={{ color: '#655d67', opacity: 0.65 }}>
            Up to {maxFiles} file{maxFiles > 1 ? 's' : ''} · max {maxMb} MB each
            {allowedMimeTypes.length > 0 && ` · ${allowedMimeTypes.join(', ')}`}
          </p>
          <input
            id={`ff-${fieldId}`}
            data-testid={`file-upload-input-${fieldId}`}
            type="file"
            multiple={maxFiles > 1}
            accept={allowedMimeTypes.length ? allowedMimeTypes.join(',') : undefined}
            className="hidden"
            disabled={!isInteractive}
            onChange={e => {
              onFiles(e.target.files);
              // Lets the same file be picked again after it was rejected or removed.
              e.target.value = '';
            }}
          />
        </label>
      )}

      {rejections.length > 0 && (
        <div role="alert" data-testid={`file-upload-rejections-${fieldId}`} className="space-y-0.5">
          {rejections.map((message, i) => (
            <p key={i} className="text-xs" style={{ color: '#ce5d55' }}>{message}</p>
          ))}
        </div>
      )}

      {!isInteractive && total === 0 && (
        <div
          className="border-2 border-dashed rounded-xl p-5 text-center opacity-50 cursor-not-allowed"
          style={{ borderColor: 'rgba(81,76,84,0.18)', backgroundColor: '#f7f7f8' }}
        >
          <Upload className="w-7 h-7 mx-auto mb-1.5" style={{ color: '#dedcde' }} />
          <p className="text-sm" style={{ color: '#655d67' }}>File upload</p>
        </div>
      )}
    </div>
  );
};
