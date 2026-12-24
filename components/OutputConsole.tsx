import React from 'react';
import { Terminal, Loader2, Sparkles, Trash2 } from 'lucide-react';
import { ExecutionResult } from '../types';

interface OutputConsoleProps {
  result: ExecutionResult;
  onClear: () => void;
  onExplainError: () => void;
}

const STATUS = {
  idle: { label: 'Ready', dot: 'bg-slate-700' },
  running: { label: 'Running...', dot: 'bg-yellow-500 animate-pulse' },
  success: { label: 'Finished', dot: 'bg-green-500' },
  error: { label: 'Failed', dot: 'bg-red-500' },
};

const OutputConsole: React.FC<OutputConsoleProps> = ({ result, onClear, onExplainError }) => {
  const { status, stdout, stderr, compilerOutput, message, engine, durationMs } = result;
  const isDone = status === 'success' || status === 'error';

  return (
    <div className="flex flex-col h-full bg-slate-950">
      <div className="flex items-center justify-between gap-3 px-4 py-2 bg-slate-900/50 border-b border-slate-800/50 text-xs">
        <div className="flex items-center gap-2 min-w-0 text-slate-400" role="status">
          <div className={`w-2 h-2 shrink-0 rounded-full ${STATUS[status].dot}`} />
          <span className="truncate">
            {STATUS[status].label}
            {isDone && engine && durationMs !== undefined &&
              ` in ${(durationMs / 1000).toFixed(1)}s on ${engine}`}
          </span>
        </div>
        {isDone && (
          <div className="flex items-center gap-4 shrink-0">
            {status === 'error' && engine && (
              <button
                onClick={onExplainError}
                className="flex items-center gap-1 text-indigo-400 hover:text-indigo-300 transition-colors"
              >
                <Sparkles size={12} />
                Explain error
              </button>
            )}
            <button
              onClick={onClear}
              className="flex items-center gap-1 text-slate-400 hover:text-red-400 transition-colors"
            >
              <Trash2 size={12} />
              Clear
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 p-4 font-mono text-sm overflow-auto">
        {status === 'idle' && (
          <div className="flex flex-col items-center justify-center h-full text-slate-500 gap-2">
            <Terminal size={32} />
            <p>Run code to see output</p>
          </div>
        )}

        {status === 'running' && (
          <div className="flex items-center gap-3 text-indigo-400">
            <Loader2 size={18} className="animate-spin" />
            <span>Running your code...</span>
          </div>
        )}

        {isDone && (
          <div className="space-y-2 whitespace-pre-wrap wrap-break-word leading-relaxed">
            {compilerOutput && (
              <pre className={`whitespace-pre-wrap ${status === 'error' ? 'text-red-400' : 'text-amber-300'}`}>
                {compilerOutput}
              </pre>
            )}
            {stdout && <pre className="whitespace-pre-wrap text-slate-200">{stdout}</pre>}
            {stderr && <pre className="whitespace-pre-wrap text-red-400">{stderr}</pre>}
            {message && <p className="text-slate-400">{message}</p>}
            {!compilerOutput && !stdout && !stderr && !message && (
              <p className="text-slate-400 italic">The program finished without printing anything.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default OutputConsole;
