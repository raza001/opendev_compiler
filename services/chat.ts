import { ChatMessage, ChatSource } from '../types';

const MODEL = 'gemini-3.5-flash-lite';

const SYSTEM_INSTRUCTION =
  'You are a helpful expert developer assistant integrated into a code editor. ' +
  'You can search the web for documentation, libraries, and solutions. ' +
  'Always provide sources when you use search results. ' +
  'Keep answers concise and relevant to coding.';

/**
 * Past turns in the shape Gemini expects: user and model strictly alternating.
 * Questions that failed are left out together with their error message.
 */
export const buildHistory = (messages: ChatMessage[]) =>
  messages.flatMap((message, i) => {
    const reply = messages[i + 1];
    if (message.role !== 'user' || reply?.role !== 'model' || reply.isError) return [];
    return [message, reply].map(({ role, text }) => ({ role, parts: [{ text }] }));
  });

interface AskOptions {
  apiKey: string;
  message: string;
  /** Messages before this one. */
  history: ChatMessage[];
  /** Called with the full reply so far as it streams in. */
  onText: (text: string) => void;
}

/** Asks Gemini, with Google Search available to it. Throws if the request fails. */
export const askGemini = async ({ apiKey, message, history, onText }: AskOptions) => {
  // Loaded on demand: it is large, and many visitors never open the chat.
  const { GoogleGenAI } = await import('@google/genai');
  const chat = new GoogleGenAI({ apiKey }).chats.create({
    model: MODEL,
    config: { tools: [{ googleSearch: {} }], systemInstruction: SYSTEM_INSTRUCTION },
    history: buildHistory(history),
  });

  let text = '';
  const sources = new Map<string, ChatSource>();
  for await (const chunk of await chat.sendMessageStream({ message })) {
    if (chunk.text) {
      text += chunk.text;
      onText(text);
    }
    for (const { web } of chunk.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
      if (web?.uri) sources.set(web.uri, { uri: web.uri, title: web.title || 'Web source' });
    }
  }
  if (!text) throw new Error('The assistant returned an empty reply. Please try again.');
  return { text, sources: [...sources.values()] };
};

/** Gemini errors carry a JSON body in `message`; show only the readable part. */
export const describeChatError = (error: unknown): string => {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    return JSON.parse(raw.slice(raw.indexOf('{'))).error?.message || raw;
  } catch {
    return raw;
  }
};
