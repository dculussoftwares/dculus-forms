import * as React from 'react';
import { cn } from '@dculus/utils';
import {
  SIGNATURE_FILE_NAME,
  SIGNATURE_MIME_TYPE,
  SIGNATURE_TYPED_NAME_MAX_LENGTH,
} from '@dculus/types';

/** Text the widget shows. The widget has no i18n framework, so callers may pass translated strings. */
export interface SignatureInputLabels {
  draw: string;
  type: string;
  clear: string;
  undo: string;
  replace: string;
  drawArea: string;
  /** Spoken name of the pad when the Type tab is switched off. */
  drawAreaNoTyping: string;
  /** Visible note under the pad when the Type tab is switched off (no keyboard way to sign). */
  drawOnlyNote: string;
  drawHint: string;
  typeLabel: string;
  typePlaceholder: string;
  onFile: string;
  signed: string;
}

export const DEFAULT_SIGNATURE_LABELS: SignatureInputLabels = {
  draw: 'Draw',
  type: 'Type',
  clear: 'Clear',
  undo: 'Undo',
  replace: 'Replace signature',
  drawArea: 'Signature drawing area. Draw with a mouse, finger or pen, or use the Type tab to type your name instead.',
  drawAreaNoTyping: 'Signature drawing area. Draw with a mouse, finger or pen.',
  drawOnlyNote:
    'This signature has to be drawn with a mouse, finger or pen. If you cannot draw it, contact the form owner.',
  drawHint: 'Sign here',
  typeLabel: 'Type your full name',
  typePlaceholder: 'Your full name',
  onFile: 'Signature on file',
  signed: 'Signature captured',
};

export interface SignatureInputProps {
  /** File[] while filling, string[] of stored keys when an earlier response is being edited. */
  value?: unknown;
  /** One PNG File, or [] when the signature is cleared. */
  onChange?: (value: File[]) => void;
  onBlur?: () => void;
  /** Offer the typed-name alternative (the keyboard and screen-reader path). */
  allowTyped?: boolean;
  disabled?: boolean;
  error?: boolean;
  id?: string;
  name?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  /** Ids of the hint and error text that describe this answer. */
  'aria-describedby'?: string;
  className?: string;
  labels?: Partial<SignatureInputLabels>;
}

type Point = { x: number; y: number };
type Stroke = Point[];

// The exported PNG is always this size; strokes are stored normalized (0..1) so the same
// signature looks identical at any on-screen width.
const EXPORT_WIDTH = 1000;
const EXPORT_HEIGHT = 400;
const INK = '#111827';
const TYPED_FONT_STACK = "'Brush Script MT', 'Segoe Script', 'Snell Roundhand', 'Lucida Handwriting', cursive";

const getContext = (canvas: HTMLCanvasElement | null) => {
  try {
    return canvas?.getContext?.('2d') ?? null;
  } catch {
    return null; // jsdom and some locked-down browsers
  }
};

const paintStrokes = (
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  width: number,
  height: number,
  background: string | null
) => {
  ctx.save();
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = Math.max(1.5, width * 0.0035);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    if (stroke.length === 1) {
      ctx.beginPath();
      ctx.arc(stroke[0].x * width, stroke[0].y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    ctx.beginPath();
    ctx.moveTo(stroke[0].x * width, stroke[0].y * height);
    for (let i = 1; i < stroke.length; i += 1) ctx.lineTo(stroke[i].x * width, stroke[i].y * height);
    ctx.stroke();
  }
  ctx.restore();
};

const canvasToFile = (canvas: HTMLCanvasElement): Promise<File | null> =>
  new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') return resolve(null);
    canvas.toBlob((blob) => {
      resolve(blob ? new File([blob], SIGNATURE_FILE_NAME, { type: SIGNATURE_MIME_TYPE }) : null);
    }, SIGNATURE_MIME_TYPE);
  });

const exportStrokes = (strokes: Stroke[]): Promise<File | null> => {
  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_WIDTH;
  canvas.height = EXPORT_HEIGHT;
  const ctx = getContext(canvas);
  if (!ctx) return Promise.resolve(null);
  paintStrokes(ctx, strokes, EXPORT_WIDTH, EXPORT_HEIGHT, '#ffffff');
  return canvasToFile(canvas);
};

const exportTypedName = (text: string): Promise<File | null> => {
  const canvas = document.createElement('canvas');
  canvas.width = EXPORT_WIDTH;
  canvas.height = EXPORT_HEIGHT;
  const ctx = getContext(canvas);
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, EXPORT_WIDTH, EXPORT_HEIGHT);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = 180;
  const maxWidth = EXPORT_WIDTH * 0.9;
  ctx.font = `italic ${size}px ${TYPED_FONT_STACK}`;
  while (size > 24 && ctx.measureText(text).width > maxWidth) {
    size -= 8;
    ctx.font = `italic ${size}px ${TYPED_FONT_STACK}`;
  }
  ctx.fillText(text, EXPORT_WIDTH / 2, EXPORT_HEIGHT / 2);
  return canvasToFile(canvas);
};

/**
 * Signature pad for the Signature field. Draw with mouse, touch or pen (Pointer Events), with
 * Undo and Clear, or type your name (rasterized to the same PNG). The value is always a single
 * PNG File, uploaded at submit exactly like a one-file upload field.
 *
 * Accessibility: drawing needs a pointer, so the Type tab is the keyboard and screen-reader
 * alternative (on by default). The tabs, buttons and text input are all native controls.
 */
export const SignatureInput = React.forwardRef<HTMLDivElement, SignatureInputProps>(
  (
    {
      value,
      onChange,
      onBlur,
      allowTyped = true,
      disabled = false,
      error = false,
      id,
      name,
      className,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      'aria-describedby': ariaDescribedBy,
      labels: labelOverrides,
    },
    ref
  ) => {
    const labels = { ...DEFAULT_SIGNATURE_LABELS, ...labelOverrides };
    // Ids for the description link, even when the caller passes no id
    const generatedId = React.useId();

    const [mode, setMode] = React.useState<'draw' | 'type'>('draw');
    const [strokes, setStrokes] = React.useState<Stroke[]>([]);
    const [typed, setTyped] = React.useState('');
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const drawingRef = React.useRef<Stroke | null>(null);
    const strokesRef = React.useRef<Stroke[]>([]);
    const commitTicket = React.useRef(0);

    const stored: unknown[] = Array.isArray(value) ? value : [];
    const storedKey = stored.find((v): v is string => typeof v === 'string');
    const hasPendingFile = stored.some((v) => typeof File !== 'undefined' && v instanceof File);
    const hasInk = mode === 'draw' ? strokes.length > 0 : typed.trim() !== '';
    // A stored key can't be drawn back (the image sits in a private bucket), and a pad that was
    // unmounted (page change) has lost its strokes; both show a chip with a Replace button instead
    const showStored = !hasInk && (Boolean(storedKey) || hasPendingFile);

    // Without the Type tab there is no keyboard way to sign; say so instead of leaving it silent
    const showDrawOnlyNote = !allowTyped && !disabled && !showStored;
    const drawOnlyNoteId = `${id ?? generatedId}-draw-only`;
    const describedBy =
      [ariaDescribedBy, showDrawOnlyNote ? drawOnlyNoteId : undefined].filter(Boolean).join(' ') || undefined;

    const renderCanvas = React.useCallback(() => {
      const canvas = canvasRef.current;
      const ctx = getContext(canvas);
      if (!canvas || !ctx) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const width = Math.max(1, Math.round(rect.width * dpr));
      const height = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      paintStrokes(ctx, strokesRef.current, width, height, null);
    }, []);

    React.useEffect(() => {
      renderCanvas();
      const canvas = canvasRef.current;
      if (!canvas || typeof ResizeObserver === 'undefined') return undefined;
      const observer = new ResizeObserver(() => renderCanvas());
      observer.observe(canvas);
      return () => observer.disconnect();
    }, [renderCanvas, mode, showStored]);

    // Writes the PNG out. A ticket drops results that a newer stroke has already superseded.
    const commit = React.useCallback(
      async (next: Stroke[]) => {
        const ticket = ++commitTicket.current;
        if (next.length === 0) {
          onChange?.([]);
          return;
        }
        const file = await exportStrokes(next);
        if (ticket === commitTicket.current && file) onChange?.([file]);
      },
      [onChange]
    );

    const setStrokeState = (next: Stroke[]) => {
      strokesRef.current = next;
      setStrokes(next);
      renderCanvas();
    };

    const pointFromEvent = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
      const rect = event.currentTarget.getBoundingClientRect();
      return {
        x: Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(rect.width, 1))),
        y: Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(rect.height, 1))),
      };
    };

    const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      const stroke: Stroke = [pointFromEvent(event)];
      drawingRef.current = stroke;
      strokesRef.current = [...strokesRef.current, stroke];
      renderCanvas();
    };

    const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const stroke = drawingRef.current;
      if (!stroke || disabled) return;
      event.preventDefault();
      stroke.push(pointFromEvent(event));
      renderCanvas();
    };

    const endStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
      const stroke = drawingRef.current;
      if (!stroke) return;
      drawingRef.current = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      const next = [...strokesRef.current];
      setStrokeState(next);
      void commit(next);
      onBlur?.();
    };

    const handleUndo = () => {
      const next = strokesRef.current.slice(0, -1);
      setStrokeState(next);
      void commit(next);
    };

    const handleClear = () => {
      if (mode === 'type') {
        setTyped('');
        commitTicket.current += 1;
        onChange?.([]);
        return;
      }
      setStrokeState([]);
      void commit([]);
    };

    const handleTyped = (text: string) => {
      const next = text.slice(0, SIGNATURE_TYPED_NAME_MAX_LENGTH);
      setTyped(next);
      const ticket = ++commitTicket.current;
      if (next.trim() === '') {
        onChange?.([]);
        return;
      }
      void exportTypedName(next.trim()).then((file) => {
        if (ticket === commitTicket.current && file) onChange?.([file]);
      });
    };

    const switchMode = (next: 'draw' | 'type') => {
      if (next === mode || disabled) return;
      setMode(next);
      // Each mode keeps its own input; the answer follows what the respondent switches to
      if (next === 'type') handleTyped(typed);
      else void commit(strokesRef.current);
    };

    return (
      <div
        ref={ref}
        id={id}
        tabIndex={-1}
        data-name={name}
        // A named group, so its name and hint are read when focus enters the tabs or the typed name
        role="group"
        aria-labelledby={ariaLabelledBy}
        aria-label={ariaLabelledBy ? undefined : ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={error || undefined}
        // Validation focuses then blurs this wrapper to mark the field touched, so a failed submit shows the error
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onBlur?.();
        }}
        className={cn(
          'min-w-0 space-y-2 outline-none',
          error && 'rounded-md ring-1 ring-[#ce5d55] ring-offset-2',
          className
        )}
      >
        {showStored ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-md border border-input bg-muted/40 px-3 py-2 text-sm">
            <span data-testid="signature-on-file" className="min-w-0 break-words">
              {storedKey ? labels.onFile : labels.signed}
            </span>
            {!disabled && (
              <button
                type="button"
                data-testid="signature-replace"
                onClick={() => onChange?.([])}
                className="ml-auto rounded text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {labels.replace}
              </button>
            )}
          </div>
        ) : (
          <>
            {allowTyped && (
              <div role="tablist" aria-label="Signature method" className="inline-flex gap-1 rounded-md bg-muted p-1">
                {(['draw', 'type'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={mode === tab}
                    data-testid={`signature-tab-${tab}`}
                    disabled={disabled}
                    onClick={() => switchMode(tab)}
                    className={cn(
                      'rounded px-3 py-1 text-xs font-medium transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      mode === tab ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab === 'draw' ? labels.draw : labels.type}
                  </button>
                ))}
              </div>
            )}

            {mode === 'draw' || !allowTyped ? (
              <div
                className={cn(
                  'relative w-full overflow-hidden rounded-md border border-dashed bg-background',
                  error ? 'border-[#ce5d55]' : 'border-input',
                  disabled && 'opacity-60'
                )}
                style={{ aspectRatio: '5 / 2' }}
              >
                <canvas
                  ref={canvasRef}
                  role="img"
                  aria-label={allowTyped ? labels.drawArea : labels.drawAreaNoTyping}
                  data-testid="signature-canvas"
                  className={cn('absolute inset-0 h-full w-full', disabled ? 'cursor-not-allowed' : 'cursor-crosshair')}
                  // touch-action none stops the page from scrolling while a finger draws
                  style={{ touchAction: 'none' }}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endStroke}
                  onPointerCancel={endStroke}
                />
                {!hasInk && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-muted-foreground">
                    <span className="mx-auto block w-4/5 border-t border-input pt-1">{labels.drawHint}</span>
                  </span>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <label data-df-muted="" className="block text-xs font-medium text-muted-foreground" htmlFor={id ? `${id}-typed` : undefined}>
                  {labels.typeLabel}
                </label>
                <input
                  id={id ? `${id}-typed` : undefined}
                  type="text"
                  data-testid="signature-typed-input"
                  value={typed}
                  maxLength={SIGNATURE_TYPED_NAME_MAX_LENGTH}
                  placeholder={labels.typePlaceholder}
                  disabled={disabled}
                  autoComplete="name"
                  onChange={(e) => handleTyped(e.target.value)}
                  onBlur={onBlur}
                  className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <div
                  aria-hidden="true"
                  className="flex min-h-[4.5rem] items-center justify-center overflow-hidden rounded-md border border-dashed border-input bg-background px-3 text-3xl italic"
                  style={{ fontFamily: TYPED_FONT_STACK }}
                >
                  <span className="max-w-full truncate">{typed.trim()}</span>
                </div>
              </div>
            )}

            {showDrawOnlyNote && (
              <p data-df-muted="" id={drawOnlyNoteId} className="text-xs text-muted-foreground" data-testid="signature-draw-only-note">
                {labels.drawOnlyNote}
              </p>
            )}

            {!disabled && (
              <div className="flex flex-wrap items-center gap-2">
                {mode === 'draw' && (
                  <button
                    type="button"
                    data-testid="signature-undo"
                    onClick={handleUndo}
                    disabled={strokes.length === 0}
                    className="rounded-md border border-input px-3 py-1 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {labels.undo}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="signature-clear"
                  onClick={handleClear}
                  disabled={!hasInk}
                  className="rounded-md border border-input px-3 py-1 text-xs font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {labels.clear}
                </button>
                {hasPendingFile && (
                  <span data-df-muted="" role="status" className="text-xs text-muted-foreground">
                    {labels.signed}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>
    );
  }
);
SignatureInput.displayName = 'SignatureInput';
