import { getApiBaseUrl } from './config';
import type { CardOutcome } from './aiAgentTypes';

const post = (path: string, body: unknown, signal?: AbortSignal): Promise<Response> =>
  fetch(`${getApiBaseUrl()}/api/ai/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
    signal,
  });

/** Tells the server its cached copy of the form is stale, so the next AI turn reads it again. */
export function invalidateAISchema(formId: string): void {
  post('invalidate-schema', { formId }).catch(() => undefined);
}

export interface PublishReviewResult {
  issueCount: number;
  /** The new conversation holding the findings; null when there are none. */
  conversationId: string | null;
}

/** Lets the AI check the form before publishing. Rejects with the server's answer as the message. */
export async function requestPublishReview(
  input: { formId: string; organizationId: string; message: string },
  signal?: AbortSignal
): Promise<PublishReviewResult> {
  const response = await post('publish-review', input, signal);
  if (!response.ok) throw new Error(await response.text());
  return response.json();
}

export interface CardOutcomeInput {
  conversationId: string;
  messageId: string;
  toolCallId: string;
  outcome: CardOutcome;
  resultId?: string;
}

interface PendingSave {
  /** The request on its way, if any. */
  request?: Promise<unknown>;
}

/** The newest decision per card. */
const latest = new Map<string, PendingSave>();

/**
 * Remembers what the user decided on a card, for the next turn and after a reload. The decision
 * itself has already been applied, so a failure here is not shown; it is tried again for about a
 * minute, because the message may still be on its way to the database or the server restarting.
 * A newer decision on the same card ends the retries of the older one and is sent after it.
 */
export async function saveCardOutcome(input: CardOutcomeInput): Promise<void> {
  const key = `${input.conversationId}/${input.messageId}/${input.toolCallId}`;
  const previous = latest.get(key)?.request;
  const own: PendingSave = { request: previous };
  latest.set(key, own);
  await previous;
  for (const wait of [0, 2000, 5000, 15000, 30000]) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    if (latest.get(key) !== own) return;
    const request = post('chat/outcome', input).catch(() => null);
    own.request = request;
    const response = await request;
    if (response?.ok || response?.status === 400 || response?.status === 401) break;
  }
  if (latest.get(key) === own) latest.delete(key);
}
