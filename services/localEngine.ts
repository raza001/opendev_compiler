import { ExecutionResult, Language } from '../types';
import type { Engine } from './execution';

/** What the workers send back: pieces of output, then one `done`. */
export type LocalOutput =
  | { stdout: string; stderr: string }
  | { done: true; error?: string };

const TIME_LIMIT_MS = 10_000;

/** Node modules and globals that don't exist in a browser. */
export const needsNode = (code: string): boolean =>
  /\brequire\s*\(|\bprocess\s*\.|\bBuffer\s*[.(]|\b__(?:dirname|filename)\b|\bmodule\s*\.\s*exports\b|^\s*(?:import|export)\b/m
    .test(code);

/** Runs code in a background thread of the visitor's own browser. */
export const localEngine: Engine = {
  name: 'this device',
  // A safety net. The time limit below normally ends the program first.
  timeoutMs: 2 * TIME_LIMIT_MS,
  supports: ({ language, code }) =>
    language === Language.SQL ||
    ((language === Language.JAVASCRIPT || language === Language.TYPESCRIPT) && !needsNode(code)),

  run: ({ code, language, signal }) =>
    new Promise<ExecutionResult>((resolve, reject) => {
      signal.throwIfAborted();
      const worker = language === Language.SQL
        ? new Worker(new URL('./sql.worker.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./js.worker.ts', import.meta.url), { type: 'module' });

      let stdout = '';
      let stderr = '';
      const stop = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        worker.terminate();
      };
      const finish = (error?: string) => {
        stop();
        resolve({ status: error ? 'error' : 'success', stdout, stderr, compilerOutput: '', message: error });
      };
      const onAbort = () => {
        stop();
        reject(signal.reason);
      };
      const timer = setTimeout(
        () => finish(`Stopped: still running after ${TIME_LIMIT_MS / 1000} seconds`),
        TIME_LIMIT_MS,
      );

      signal.addEventListener('abort', onAbort);
      worker.onmessage = ({ data }: MessageEvent<LocalOutput>) => {
        if ('done' in data) finish(data.error);
        else {
          stdout += data.stdout;
          stderr += data.stderr;
        }
      };
      worker.onerror = event => {
        stop();
        reject(new Error(event.message || 'could not start'));
      };
      worker.postMessage({ code, typescript: language === Language.TYPESCRIPT });
    }),
};
