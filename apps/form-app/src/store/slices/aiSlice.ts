/**
 * AI Slice
 *
 * The field the AI just changed, highlighted on the canvas for a moment. What the AI proposes is
 * not store state: the chat renders it from its messages.
 */
import type { AISlice, SliceCreator } from '../types/store.types';

export const createAISlice: SliceCreator<AISlice> = (set) => ({
  aiHighlightedFieldId: null,
  setAIHighlightedFieldId: (id) => set({ aiHighlightedFieldId: id }),
});
