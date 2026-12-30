import { getApiBaseUrl } from './config';
import type { CardOutcome } from './aiAgentTypes';

const post = (path: string, body: unknown): Promise<Response> =>
  fetch(`${getApiBaseUrl()}/api/ai/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(body),
  });

/** Tells the server its cached copy of the form is stale, so the next AI turn reads it again. */
export function invalidateAISchema(formId: string): void {
  post('invalidate-schema', { formId }).catch(() => undefined);
}

export interface CardOutcomeInput {
  conversationId: string;
  messageId: string;
  toolCallId: string;
  outcome: CardOutcome;
  resultId?: string;
}

/**
 * Remembers what the user decided on a card, for the next turn and after a reload. The decision
 * itself has already been applied, so a failure here is not shown; it is tried again for about a
 * minute, because the message may still be on its way to the database or the server restarting.
 */
export async function saveCardOutcome(input: CardOutcomeInput): Promise<void> {
  for (const wait of [0, 2000, 5000, 15000, 30000]) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    const response = await post('chat/outcome', input).catch(() => null);
    if (response?.ok || response?.status === 400 || response?.status === 401) return;
  }
}
