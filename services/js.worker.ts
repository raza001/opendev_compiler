import inspect from 'object-inspect';
import { transform } from 'sucrase';
import type { LocalOutput } from './localEngine';

// Runs one JavaScript or TypeScript program, imitating Node: console output
// goes to stdout/stderr, and it ends once no timers or requests are pending.

const MAX_OUTPUT = 200_000;
const FLUSH_EVERY_MS = 100;

let buffered = { stdout: '', stderr: '' };
let written = 0;
let lastFlush = 0;
let finished = false;

const post = (message: LocalOutput) => self.postMessage(message);

const flush = () => {
  if (buffered.stdout || buffered.stderr) post(buffered);
  buffered = { stdout: '', stderr: '' };
  lastFlush = Date.now();
};

const finish = (error?: string) => {
  if (finished) return;
  flush();
  finished = true;
  post({ done: true, error });
};

const write = (stream: 'stdout' | 'stderr', text: string) => {
  if (finished) return;
  buffered[stream] += text;
  written += text.length;
  if (written > MAX_OUTPUT) finish('Stopped: too much output');
  else if (Date.now() - lastFlush > FLUSH_EVERY_MS) flush();
};

const describeError = (error: unknown): string => {
  if (!(error instanceof Error)) return `Uncaught ${inspect(error)}`;
  // The program is wrapped in a function whose header takes up two lines.
  const line = Number(/(?:<anonymous>|Function):(\d+):\d+/.exec(error.stack ?? '')?.[1]) - 2;
  return `${error.name}: ${error.message}${line > 0 ? `\n    at line ${line}` : ''}`;
};

const formatValue = (value: unknown) => {
  if (typeof value === 'string') return value;
  return value instanceof Error ? describeError(value) : inspect(value, { depth: 4 });
};

const format = (args: unknown[]): string => {
  const rest = [...args];
  let text = '';
  if (typeof rest[0] === 'string' && rest.length > 1) {
    text = (rest.shift() as string).replace(/%[sdifoOj%]/g, token => {
      if (token === '%%') return '%';
      if (!rest.length) return token;
      const value = rest.shift();
      if (token === '%i') return String(parseInt(String(value), 10));
      if (token === '%d' || token === '%f') return String(Number(value));
      return formatValue(value);
    });
    if (rest.length) text += ' ';
  }
  return text + rest.map(formatValue).join(' ');
};

const print = (stream: 'stdout' | 'stderr') => (...args: unknown[]) => write(stream, `${format(args)}\n`);
Object.assign(console, {
  log: print('stdout'), info: print('stdout'), debug: print('stdout'),
  table: print('stdout'), dir: (value: unknown) => print('stdout')(value),
  warn: print('stderr'), error: print('stderr'), trace: print('stderr'),
});

// --- Knowing when the program is finished -----------------------------------

const realSetTimeout = self.setTimeout.bind(self);
const realFetch = self.fetch.bind(self);
const timers = new Set<number>();
let pendingRequests = 0;

const finishIfIdle = () =>
  realSetTimeout(() => {
    if (!timers.size && !pendingRequests) finish();
  });

const fail = (error: unknown) => {
  write('stderr', `${describeError(error)}\n`);
  finish('Exited with code 1');
};

const callSafely = (callback: unknown, args: unknown[]) => {
  try {
    if (typeof callback === 'function') callback(...args);
  } catch (error) {
    fail(error);
  }
};

const { setInterval: realSetInterval, clearTimeout: realClearTimeout } = self;
const clear = (id?: number) => {
  realClearTimeout.call(self, id); // Also clears intervals.
  if (id !== undefined && timers.delete(id)) finishIfIdle();
};

Object.assign(self, {
  setTimeout: (callback: unknown, delay?: number, ...args: unknown[]) => {
    const id = realSetTimeout(() => {
      callSafely(callback, args);
      timers.delete(id);
      finishIfIdle();
    }, delay);
    timers.add(id);
    return id;
  },
  setInterval: (callback: unknown, delay?: number, ...args: unknown[]) => {
    const id = Number(realSetInterval.call(self, () => callSafely(callback, args), delay));
    timers.add(id);
    return id;
  },
  clearTimeout: clear,
  clearInterval: clear,
  fetch: (...args: Parameters<typeof fetch>) => {
    pendingRequests++;
    return realFetch(...args).finally(() => {
      pendingRequests--;
      // Give the program time to read the body before deciding it is done.
      realSetTimeout(finishIfIdle, 1000);
    });
  },
});

self.addEventListener('unhandledrejection', event => {
  event.preventDefault();
  fail(event.reason);
});

self.onmessage = ({ data }: MessageEvent<{ code: string; typescript: boolean }>) => {
  let program: () => Promise<void>;
  try {
    const { code } = transform(data.code, {
      transforms: data.typescript ? ['typescript'] : [],
      disableESTransforms: true,
    });
    const AsyncFunction = (async () => {}).constructor as FunctionConstructor;
    program = new AsyncFunction(code) as () => Promise<void>;
  } catch (error) {
    // Sucrase adds the position, as in "Unexpected token (3:5)".
    const message = error instanceof Error ? error.message.replace(/^Error transforming .*?: /, '') : String(error);
    write('stderr', `SyntaxError: ${message}\n`);
    finish('Exited with code 1');
    return;
  }
  program().catch(fail);
  finishIfIdle();
};
