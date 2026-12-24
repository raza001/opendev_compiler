import { describe, expect, it } from 'vitest';
import { buildHistory, describeChatError } from '../services/chat';
import { parseDrafts } from '../services/storage';
import { ChatMessage } from '../types';

const message = (role: ChatMessage['role'], text: string, isError?: boolean): ChatMessage =>
  ({ id: text, role, text, isError });

describe('buildHistory', () => {
  it('keeps answered questions and drops failed ones', () => {
    const history = buildHistory([
      message('user', 'q1'), message('model', 'a1'),
      message('user', 'q2'), message('model', 'network error', true),
      message('user', 'q3'), message('model', 'a3'),
      message('user', 'unanswered'),
    ]);
    expect(history.map(turn => turn.parts[0].text)).toEqual(['q1', 'a1', 'q3', 'a3']);
  });
});

describe('describeChatError', () => {
  it('shows the readable part of a Gemini error', () => {
    expect(describeChatError(new Error('{"error":{"code":400,"message":"API key not valid."}}'))).toBe('API key not valid.');
    expect(describeChatError(new Error('Failed to fetch'))).toBe('Failed to fetch');
  });
});

describe('parseDrafts', () => {
  it('ignores damaged or unknown saved data', () => {
    expect(parseDrafts('{oops')).toEqual({});
    expect(parseDrafts('null')).toEqual({});
    expect(parseDrafts('{"python":"x","go":5,"cobol":"y"}')).toEqual({ python: 'x' });
  });
});
