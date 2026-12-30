import { isToolFailed, isToolSettled, questionsOf, type ToolPart } from '../aiAgentTypes';

describe('AI tool part status helpers', () => {
  it('treats a tool that returned { error } as failed, not as a change', () => {
    const part = { state: 'output-available', output: { error: 'Field f-9 not found' } };
    expect(isToolSettled(part)).toBe(true);
    expect(isToolFailed(part)).toBe(true);
  });

  it('treats an SDK execution error as settled and failed', () => {
    const part = { state: 'output-error', errorText: 'boom' };
    expect(isToolSettled(part)).toBe(true);
    expect(isToolFailed(part)).toBe(true);
  });

  it('treats an operation output as a successful step', () => {
    const part = { state: 'output-available', output: { type: 'ADD_FIELD' } };
    expect(isToolSettled(part)).toBe(true);
    expect(isToolFailed(part)).toBe(false);
  });

  it('treats in-flight parts as unsettled', () => {
    expect(isToolSettled({ state: 'input-streaming' })).toBe(false);
    expect(isToolSettled({ state: 'input-available' })).toBe(false);
    expect(isToolFailed({ state: 'input-available' })).toBe(false);
  });
});

describe('questionsOf', () => {
  const ask = (state: ToolPart['state'], questions: unknown): ToolPart => ({ type: 'tool-askUser', toolCallId: 'q', state, input: { questions } });
  const question = { question: 'For what?', options: ['A', 'B'] };

  it('returns the questions once they are complete', () => {
    expect(questionsOf(ask('input-available', [question]))).toEqual([question]);
    expect(questionsOf(ask('input-streaming', [question]))).toBeNull();
  });

  it('ignores a rejected call, which the AI repeats correctly, and malformed questions', () => {
    expect(questionsOf(ask('output-error', [question]))).toBeNull();
    expect(questionsOf(ask('input-available', [{ question: 'No options' }]))).toBeNull();
    expect(questionsOf({ type: 'tool-addFields', toolCallId: 'a', state: 'input-available' })).toBeNull();
  });
});
