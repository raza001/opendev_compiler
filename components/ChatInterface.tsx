import React, { useEffect, useRef, useState } from 'react';
import { Send, Bot, User, ExternalLink, Sparkles, Globe, KeyRound, X } from 'lucide-react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChatMessage } from '../types';

interface ChatInterfaceProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  isLoading: boolean;
  hasApiKey: boolean;
  /** An empty string removes the saved key. */
  onSaveApiKey: (key: string) => void;
  onClose: () => void;
}

const ApiKeyForm: React.FC<{ onSave: (key: string) => void }> = ({ onSave }) => {
  const [key, setKey] = useState('');
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (key.trim()) onSave(key.trim());
      }}
      className="p-4 border-t border-slate-800 space-y-3 text-sm"
    >
      <label htmlFor="gemini-key" className="block text-slate-300">
        Add your Gemini API key to use the assistant.{' '}
        <a
          href="https://aistudio.google.com/apikey"
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-400 underline"
        >
          Get a key
        </a>
      </label>
      <div className="flex gap-2">
        <input
          id="gemini-key"
          type="password"
          autoComplete="off"
          value={key}
          onChange={e => setKey(e.target.value)}
          className="flex-1 min-w-0 bg-slate-950 px-3 py-2 rounded-lg border border-slate-700 outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={!key.trim()}
          className="px-4 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg disabled:opacity-50"
        >
          Save
        </button>
      </div>
      <p className="text-xs text-slate-400">Saved in this browser and sent only to Google.</p>
    </form>
  );
};

const Message: React.FC<{ message: ChatMessage }> = ({ message }) => {
  const isUser = message.role === 'user';
  const bubble = isUser
    ? 'bg-indigo-600 text-white rounded-tr-sm'
    : message.isError
      ? 'bg-red-950/50 text-red-300 border border-red-900 rounded-tl-sm'
      : 'bg-slate-800 text-slate-200 border border-slate-700 rounded-tl-sm';

  return (
    <div className={`flex items-start gap-3 ${isUser ? 'flex-row-reverse' : ''}`}>
      <div
        className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
          isUser ? 'bg-indigo-600 text-white' : 'bg-slate-700 text-indigo-300'
        }`}
      >
        {isUser ? <User size={14} /> : <Bot size={14} />}
      </div>

      <div className="min-w-0 max-w-[85%] space-y-2">
        <div className={`px-4 py-2.5 rounded-2xl text-sm leading-relaxed wrap-break-word ${bubble}`}>
          {isUser || message.isError ? (
            <div className="whitespace-pre-wrap">{message.text}</div>
          ) : (
            <div className="chat-markdown">
              <Markdown
                remarkPlugins={[remarkGfm]}
                components={{
                  a: ({ href, children }) => (
                    <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
                  ),
                }}
              >
                {message.text}
              </Markdown>
            </div>
          )}
        </div>

        {!!message.sources?.length && (
          <div className="text-xs">
            <div className="flex items-center gap-1 text-slate-400 mb-1.5">
              <Globe size={12} /> Sources
            </div>
            <div className="flex flex-wrap gap-2">
              {message.sources.map(source => (
                <a
                  key={source.uri}
                  href={source.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={source.title}
                  className="flex items-center gap-1 px-2 py-1 bg-slate-800 hover:bg-slate-700 rounded text-indigo-400 border border-slate-700"
                >
                  <span className="truncate max-w-[150px]">{source.title}</span>
                  <ExternalLink size={10} />
                </a>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const ChatInterface: React.FC<ChatInterfaceProps> = ({
  messages, onSendMessage, isLoading, hasApiKey, onSaveApiKey, onClose,
}) => {
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages, isLoading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    onSendMessage(input.trim());
    setInput('');
  };

  // Once the reply starts streaming in, the text itself shows progress.
  const isWaiting = isLoading && messages.at(-1)?.role === 'user';

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-800">
        <Sparkles className="w-5 h-5 text-indigo-400" />
        <h2 className="text-sm font-semibold text-slate-100 mr-auto">AI Assistant</h2>
        {hasApiKey && (
          <button
            onClick={() => onSaveApiKey('')}
            className="flex items-center gap-1 text-xs text-slate-400 hover:text-white"
          >
            <KeyRound size={12} /> Change key
          </button>
        )}
        <button onClick={onClose} className="p-1 text-slate-400 hover:text-white lg:hidden" aria-label="Close chat">
          <X size={18} />
        </button>
      </div>

      <div ref={listRef} className="flex-1 overflow-y-auto p-4 space-y-6">
        {messages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center gap-4">
            <div className="p-4 bg-slate-800/50 rounded-full">
              <Bot size={32} className="text-indigo-400" />
            </div>
            <div>
              <p className="font-medium text-slate-300">Ask about your code</p>
              <p className="text-sm mt-1 max-w-[240px] text-slate-400">
                Get help with syntax and errors, or search the web for docs.
              </p>
            </div>
          </div>
        )}
        {messages.map(message => <Message key={message.id} message={message} />)}
        {isWaiting && <p className="text-sm text-slate-400 animate-pulse" role="status">Thinking...</p>}
      </div>

      {hasApiKey ? (
        <form onSubmit={handleSubmit} className="relative p-4 border-t border-slate-800">
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Ask about code or docs..."
            aria-label="Message"
            className="w-full bg-slate-950 pl-4 pr-12 py-3 rounded-xl border border-slate-800 outline-none focus:border-indigo-500 placeholder-slate-500 text-sm"
          />
          <button
            type="submit"
            disabled={!input.trim() || isLoading}
            aria-label="Send"
            className="absolute right-6 top-1/2 -translate-y-1/2 p-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg disabled:opacity-50"
          >
            <Send size={16} />
          </button>
        </form>
      ) : (
        <ApiKeyForm onSave={onSaveApiKey} />
      )}
    </div>
  );
};

export default ChatInterface;
