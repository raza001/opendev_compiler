import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Square,
  Code2,
  Globe,
  Keyboard,
  MessageSquare,
  PanelBottomClose,
  PanelBottomOpen,
  RotateCcw,
  Terminal,
} from 'lucide-react';
import { ChatMessage, ExecutionResult, IDLE_RESULT, Language, LANGUAGE_CONFIG } from './types';
import Editor from './components/Editor';
import LanguageSelector from './components/LanguageSelector';
import OutputConsole from './components/OutputConsole';
import WebPreview from './components/WebPreview';
import ChatInterface from './components/ChatInterface';
import { executeCode } from './services/execution';
import { askGemini, describeChatError } from './services/chat';
import {
  Drafts, loadApiKey, loadDrafts, loadLanguage, saveApiKey, saveDrafts, saveLanguage,
} from './services/storage';

type Tab = 'console' | 'input' | 'preview';

const TABS: Record<Tab, { label: string; Icon: typeof Terminal }> = {
  console: { label: 'Console', Icon: Terminal },
  input: { label: 'Input', Icon: Keyboard },
  preview: { label: 'Preview', Icon: Globe },
};

const defaultTab = (language: Language): Tab => (language === Language.HTML ? 'preview' : 'console');

/** What the assistant is told about the last run. */
const describeRun = ({ status, stdout, stderr, compilerOutput, message }: ExecutionResult) =>
  status === 'success' || status === 'error'
    ? [compilerOutput, stdout, stderr, message].filter(Boolean).join('\n').slice(-4000)
    : '';

function App() {
  const [language, setLanguage] = useState(loadLanguage);
  const [drafts, setDrafts] = useState<Drafts>(loadDrafts);
  const [stdin, setStdin] = useState('');
  const [result, setResult] = useState<ExecutionResult>(IDLE_RESULT);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [apiKey, setApiKey] = useState(() => loadApiKey() || __DEV_GEMINI_API_KEY__);

  const [showPanel, setShowPanel] = useState(true);
  const [activeTab, setActiveTab] = useState<Tab>(() => defaultTab(language));
  // On small screens the chat covers the editor, so it starts closed there.
  const [showChat, setShowChat] = useState(() => window.matchMedia('(min-width: 1024px)').matches);

  const currentRun = useRef<AbortController | null>(null);

  const { defaultCode } = LANGUAGE_CONFIG[language];
  const code = drafts[language] ?? defaultCode;
  const isRunning = result.status === 'running';
  const tabs: Tab[] = language === Language.HTML ? ['preview'] : ['console', 'input'];

  useEffect(() => saveLanguage(language), [language]);
  useEffect(() => {
    const timer = setTimeout(() => saveDrafts(drafts), 300);
    return () => clearTimeout(timer);
  }, [drafts]);

  const setCode = (newCode: string) => setDrafts(prev => ({ ...prev, [language]: newCode }));

  const stopRun = () => {
    currentRun.current?.abort();
    currentRun.current = null;
    setResult(IDLE_RESULT);
  };

  const handleLanguageChange = (newLanguage: Language) => {
    if (newLanguage === language) return;
    stopRun();
    setLanguage(newLanguage);
    setActiveTab(defaultTab(newLanguage));
  };

  const handleReset = () => {
    if (window.confirm(`Replace your ${LANGUAGE_CONFIG[language].name} code with the example?`)) {
      setCode(defaultCode);
    }
  };

  const handleRun = async () => {
    setShowPanel(true);
    setActiveTab(defaultTab(language));
    if (language === Language.HTML || isRunning) return;

    const run = new AbortController();
    currentRun.current = run;
    setResult({ ...IDLE_RESULT, status: 'running' });
    try {
      const finished = await executeCode({ code, language, stdin, signal: run.signal });
      if (currentRun.current === run) setResult(finished);
    } catch (error) {
      // Stopped by the user, who already sees the idle console.
      if (!run.signal.aborted) throw error;
    }
  };

  // Listen on the way down, before the editor uses Ctrl+Enter to add a line.
  const handleRunRef = useRef(handleRun);
  handleRunRef.current = handleRun;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) handleRunRef.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const handleSaveApiKey = (key: string) => {
    saveApiKey(key);
    setApiKey(key);
  };

  const handleSendMessage = async (text: string) => {
    const history = messages;
    const replyId = crypto.randomUUID();
    const showReply = (reply: Partial<ChatMessage> & { text: string }) =>
      setMessages(prev => [
        ...prev.filter(message => message.id !== replyId),
        { id: replyId, role: 'model', ...reply },
      ]);

    setMessages([...history, { id: crypto.randomUUID(), role: 'user', text }]);
    setIsChatLoading(true);

    const lastRun = describeRun(result);
    const message = [
      `[Current language: ${LANGUAGE_CONFIG[language].name}]`,
      `[Current code]:\n${code}`,
      lastRun && `[Output of the last run]:\n${lastRun}`,
      `User query: ${text}`,
    ].filter(Boolean).join('\n\n');

    try {
      showReply(await askGemini({ apiKey, message, history, onText: partial => showReply({ text: partial }) }));
    } catch (error) {
      showReply({ text: describeChatError(error), isError: true });
    } finally {
      setIsChatLoading(false);
    }
  };

  const handleExplainError = () => {
    setShowChat(true);
    if (apiKey && !isChatLoading) {
      handleSendMessage('Explain the error from the last run and show me how to fix it.');
    }
  };

  return (
    <div className="flex flex-col h-dvh w-full bg-slate-950 text-slate-200 overflow-hidden font-sans">
      <header className="shrink-0 h-14 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-2 px-3 sm:px-4 z-20">
        <div className="flex items-center gap-3">
          <div className="p-1.5 bg-indigo-600 rounded-lg">
            <Code2 size={20} className="text-white" />
          </div>
          <h1 className="hidden md:block text-lg font-bold">OpenDev Compiler</h1>
          <LanguageSelector selectedLanguage={language} onSelect={handleLanguageChange} />
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={handleReset}
            disabled={code === defaultCode}
            className="p-2 rounded-md text-slate-400 hover:text-white disabled:opacity-40 disabled:hover:text-slate-400"
            title="Reset to example code"
            aria-label="Reset to example code"
          >
            <RotateCcw size={18} />
          </button>
          <button
            onClick={() => setShowChat(!showChat)}
            className={`p-2 rounded-md ${showChat ? 'bg-slate-800 text-indigo-400' : 'text-slate-400 hover:text-white'}`}
            title="Toggle AI chat"
            aria-label="Toggle AI chat"
            aria-pressed={showChat}
          >
            <MessageSquare size={18} />
          </button>
          {isRunning ? (
            <button
              onClick={stopRun}
              className="flex items-center gap-2 px-4 py-1.5 bg-red-600 hover:bg-red-500 text-white font-medium rounded-md"
            >
              <Square size={14} fill="currentColor" />
              Stop
            </button>
          ) : (
            <button
              onClick={handleRun}
              title="Run (Ctrl+Enter)"
              className="flex items-center gap-2 px-4 py-1.5 bg-green-700 hover:bg-green-600 text-white font-medium rounded-md"
            >
              <Play size={16} fill="currentColor" />
              Run
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 flex min-h-0 relative">
        <main className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 min-h-0">
            <Editor key={language} code={code} language={language} onChange={setCode} />
          </div>

          <section
            className={`shrink-0 border-t border-slate-800 flex flex-col ${showPanel ? 'h-[35%]' : 'h-9'}`}
            aria-label="Output"
          >
            <div className="shrink-0 flex items-center justify-between px-2 bg-slate-900 border-b border-slate-800 h-9">
              <div className="flex h-full gap-1">
                {tabs.map(tab => {
                  const { label, Icon } = TABS[tab];
                  const isActive = showPanel && activeTab === tab;
                  return (
                    <button
                      key={tab}
                      onClick={() => {
                        setActiveTab(tab);
                        setShowPanel(true);
                      }}
                      aria-pressed={isActive}
                      className={`flex items-center gap-2 px-3 text-xs font-medium border-b-2 ${
                        isActive
                          ? 'border-indigo-400 text-indigo-300'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon size={14} />
                      {label}
                      {tab === 'input' && stdin && <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />}
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => setShowPanel(!showPanel)}
                className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800"
                aria-label={showPanel ? 'Minimize panel' : 'Open panel'}
              >
                {showPanel ? <PanelBottomClose size={14} /> : <PanelBottomOpen size={14} />}
              </button>
            </div>

            {showPanel && (
              <div className="flex-1 min-h-0 bg-slate-950">
                {activeTab === 'console' && (
                  <OutputConsole
                    result={result}
                    onClear={() => setResult(IDLE_RESULT)}
                    onExplainError={handleExplainError}
                  />
                )}
                {activeTab === 'input' && (
                  <textarea
                    value={stdin}
                    onChange={e => setStdin(e.target.value)}
                    spellCheck={false}
                    aria-label="Program input"
                    placeholder="Text your program reads from standard input, one line per prompt."
                    className="w-full h-full p-4 font-mono text-sm resize-none outline-none placeholder-slate-500"
                  />
                )}
                {activeTab === 'preview' && (
                  <div className="h-full p-2 bg-slate-900">
                    <WebPreview code={code} />
                  </div>
                )}
              </div>
            )}
          </section>
        </main>

        <aside
          className={`${showChat ? '' : 'hidden'} absolute inset-0 z-10 bg-slate-900 lg:static lg:w-[400px] lg:shrink-0 lg:border-l lg:border-slate-800`}
        >
          <ChatInterface
            messages={messages}
            onSendMessage={handleSendMessage}
            isLoading={isChatLoading}
            hasApiKey={!!apiKey}
            onSaveApiKey={handleSaveApiKey}
            onClose={() => setShowChat(false)}
          />
        </aside>
      </div>
    </div>
  );
}

export default App;
