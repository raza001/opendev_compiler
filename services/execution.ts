import { ExecutionResult, Language } from '../types';
import { localEngine } from './localEngine';

export type RunnableLanguage = Exclude<Language, Language.HTML>;

interface RunRequest {
  code: string;
  language: RunnableLanguage;
  stdin: string;
  signal: AbortSignal;
}

export interface Engine {
  name: string;
  timeoutMs: number;
  supports(request: RunRequest): boolean;
  run(request: RunRequest): Promise<ExecutionResult>;
}

/** The service gave no result, usually because it is down or busy. */
class EngineUnavailableError extends Error {}

const requestJson = async (url: string, init: RequestInit): Promise<any> => {
  const response = await fetch(url, init);
  if (response.status === 429) throw new EngineUnavailableError('too many requests');
  if (!response.ok) throw new EngineUnavailableError(`HTTP ${response.status}`);
  return response.json();
};

const postJson = (url: string, body: unknown, signal: AbortSignal) =>
  requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

/**
 * Some engines don't save the program as Main.java, and Java refuses a public
 * type in a file of another name. Dropping `public` changes nothing in a one-file program.
 */
export const dropPublicFromJavaTypes = (code: string): string =>
  code.replace(
    /^([ \t]*)public[ \t]+(?=(?:(?:final|abstract|sealed|strictfp)[ \t]+)*(?:class|interface|enum|record)\b)/gm,
    '$1',
  );

// --- Compiler Explorer (godbolt.org) ----------------------------------------

const COMPILER_EXPLORER_IDS: Partial<Record<RunnableLanguage, { lang: string; id: string }>> = {
  [Language.PYTHON]: { lang: 'python', id: 'python315' },
  [Language.JAVA]: { lang: 'java', id: 'java2602' },
  [Language.CPP]: { lang: 'c++', id: 'g162' },
  [Language.GO]: { lang: 'go', id: 'gl1260' },
  [Language.RUST]: { lang: 'rust', id: 'r11000' },
};

/** Joins output lines and removes terminal color codes. */
const joinLines = (lines: { text: string }[] = []): string =>
  lines.map(line => line.text.replace(/\u001b\[[\d;]*[A-Za-z]/g, '')).join('\n');

const compilerExplorer: Engine = {
  name: 'Compiler Explorer',
  timeoutMs: 45_000, // It stops programs itself after 20 seconds.
  supports: ({ language }) => language in COMPILER_EXPLORER_IDS,
  async run({ code, language, stdin, signal }) {
    const { lang, id } = COMPILER_EXPLORER_IDS[language]!;
    const data = await postJson(
      `https://godbolt.org/api/compiler/${id}/compile`,
      {
        lang,
        source: language === Language.JAVA ? dropPublicFromJavaTypes(code) : code,
        // Run again every time. Otherwise clocks and random numbers never change.
        bypassCache: 2,
        allowStoreCodeDebug: false,
        options: {
          userArguments: '',
          executeParameters: { args: [], stdin },
          compilerOptions: { executorRequest: true },
          filters: { execute: true },
        },
      },
      signal,
    );
    if (typeof data.code !== 'number') throw new EngineUnavailableError('Unexpected response');

    const build = data.buildResult ?? {};
    const compilerOutput = [joinLines(build.stdout), joinLines(build.stderr)].filter(Boolean).join('\n');
    if (!data.didExecute) {
      // Without compiler errors to show, the service itself is at fault.
      if (!compilerOutput) throw new EngineUnavailableError('could not start the program');
      return { status: 'error', stdout: '', stderr: '', compilerOutput, message: 'Compilation failed' };
    }

    let message: string | undefined;
    if (data.timedOut) message = 'Stopped: time limit exceeded';
    else if (data.code !== 0) message = `Exited with code ${data.code}`;
    else if (data.truncated) message = 'The output was too long and has been cut off.';

    return {
      status: data.code === 0 && !data.timedOut ? 'success' : 'error',
      stdout: joinLines(data.stdout),
      stderr: joinLines(data.stderr),
      compilerOutput,
      message,
    };
  },
};

// --- Judge0 -----------------------------------------------------------------

const JUDGE0_LANGUAGE_IDS: Record<RunnableLanguage, number> = {
  [Language.PYTHON]: 109, // 3.13
  [Language.JAVASCRIPT]: 102, // Node 22
  [Language.TYPESCRIPT]: 101, // 5.6
  [Language.JAVA]: 91, // JDK 17
  [Language.CPP]: 105, // GCC 14
  [Language.GO]: 107, // 1.23
  [Language.RUST]: 108, // 1.85
  [Language.SQL]: 82, // SQLite 3.27
};

const JUDGE0_ACCEPTED = 3;
const JUDGE0_TIME_LIMIT = 5;
const JUDGE0_COMPILE_ERROR = 6;
const JUDGE0_INTERNAL_ERROR = 13;

export const encodeBase64 = (text: string): string => {
  let binary = '';
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
};

export const decodeBase64 = (encoded: string | null | undefined): string => {
  if (!encoded) return '';
  return new TextDecoder().decode(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)));
};

const judge0 = (baseUrl: string): Engine => ({
  name: 'Judge0',
  timeoutMs: 30_000,
  supports: () => true,
  async run({ code, language, stdin, signal }) {
    const data = await postJson(
      `${baseUrl.replace(/\/+$/, '')}/submissions?base64_encoded=true&wait=true`,
      {
        language_id: JUDGE0_LANGUAGE_IDS[language],
        source_code: encodeBase64(code),
        stdin: encodeBase64(stdin),
      },
      signal,
    );

    const statusId = data.status?.id;
    // Statuses 1 and 2 mean "still queued", which wait=true should rule out.
    if (typeof statusId !== 'number' || statusId < 3 || statusId === JUDGE0_INTERNAL_ERROR) {
      throw new EngineUnavailableError(data.status?.description ?? 'Unexpected response');
    }

    let message: string | undefined;
    if (statusId === JUDGE0_COMPILE_ERROR) message = 'Compilation failed';
    else if (statusId === JUDGE0_TIME_LIMIT) message = 'Stopped: time limit exceeded';
    else if (statusId !== JUDGE0_ACCEPTED) {
      message = data.exit_code ? `Exited with code ${data.exit_code}` : data.status.description;
    }

    return {
      status: statusId === JUDGE0_ACCEPTED ? 'success' : 'error',
      stdout: decodeBase64(data.stdout),
      stderr: decodeBase64(data.stderr),
      compilerOutput: decodeBase64(data.compile_output),
      message,
    };
  },
});

// --- Wandbox ----------------------------------------------------------------

const WANDBOX_URL = 'https://wandbox.org/api';

const WANDBOX_COMPILERS: Record<RunnableLanguage, RegExp> = {
  [Language.PYTHON]: /^cpython-3[\d.]+$/,
  [Language.JAVASCRIPT]: /^nodejs-[\d.]+$/,
  [Language.TYPESCRIPT]: /^typescript-[\d.]+$/,
  [Language.JAVA]: /^openjdk-jdk-[\d.+]+$/,
  [Language.CPP]: /^gcc-[\d.]+$/,
  [Language.GO]: /^go-[\d.]+$/,
  [Language.RUST]: /^rust-[\d.]+$/,
  [Language.SQL]: /^sqlite-[\d.]+$/,
};

/** Picks the newest release. Wandbox drops old patch versions, so none are pinned. */
export const pickWandboxCompiler = (names: string[], language: RunnableLanguage): string | undefined =>
  names
    .filter(name => WANDBOX_COMPILERS[language].test(name))
    .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0];

let wandboxCompilerNames: string[] | undefined;

const wandbox: Engine = {
  name: 'Wandbox',
  timeoutMs: 90_000, // Go and Rust can take 45 seconds here.
  supports: () => true,
  async run({ code, language, stdin, signal }) {
    if (!wandboxCompilerNames) {
      const list: { name: string }[] = await requestJson(`${WANDBOX_URL}/list.json`, { signal });
      wandboxCompilerNames = list.map(compiler => compiler.name);
    }
    const compiler = pickWandboxCompiler(wandboxCompilerNames, language);
    if (!compiler) throw new EngineUnavailableError(`No ${language} compiler available`);

    const data = await postJson(
      `${WANDBOX_URL}/compile.json`,
      {
        compiler,
        code: language === Language.JAVA ? dropPublicFromJavaTypes(code) : code,
        stdin,
        save: false,
      },
      signal,
    );
    if (data.status === undefined && !data.signal) {
      throw new EngineUnavailableError('Unexpected response');
    }

    const succeeded = data.status === '0' && !data.signal;
    const stdout: string = data.program_output ?? '';
    const stderr: string = data.program_error ?? '';
    const compilerOutput: string = data.compiler_message ?? '';

    let message: string | undefined;
    if (data.signal) message = `Stopped by signal: ${data.signal}`;
    else if (!succeeded && compilerOutput && !stdout && !stderr) message = 'Compilation failed';
    else if (!succeeded) message = `Exited with code ${data.status}`;

    return { status: succeeded ? 'success' : 'error', stdout, stderr, compilerOutput, message };
  },
};

// --- Choosing an engine -----------------------------------------------------

/** How long to skip an engine after it fails, so each run doesn't wait on it. */
const RETRY_AFTER_MS = 5 * 60_000;
const failedAt = new Map<string, number>();

const customJudge0Url = import.meta.env.VITE_JUDGE0_URL;
const engines: Engine[] = customJudge0Url
  ? [judge0(customJudge0Url)]
  : [localEngine, compilerExplorer, judge0('https://ce.judge0.com'), wandbox];

const failure = (message: string): ExecutionResult => ({
  status: 'error',
  stdout: '',
  stderr: '',
  compilerOutput: '',
  message,
});

/**
 * Runs code on the first engine that is up. Problems are reported in the
 * result; it only throws if the caller aborts `signal`.
 */
export const executeCode = async (request: RunRequest): Promise<ExecutionResult> => {
  const isCoolingDown = (engine: Engine) =>
    Date.now() - (failedAt.get(engine.name) ?? -Infinity) < RETRY_AFTER_MS;
  // Recently failed engines go last instead of being dropped.
  const ordered = engines
    .filter(engine => engine.supports(request))
    .sort((a, b) => Number(isCoolingDown(a)) - Number(isCoolingDown(b)));

  const problems: string[] = [];
  for (const engine of ordered) {
    const timeout = AbortSignal.timeout(engine.timeoutMs);
    const startedAt = Date.now();
    try {
      const result = await engine.run({ ...request, signal: AbortSignal.any([request.signal, timeout]) });
      failedAt.delete(engine.name);
      return { ...result, engine: engine.name, durationMs: Date.now() - startedAt };
    } catch (error) {
      if (request.signal.aborted) throw error;
      failedAt.set(engine.name, Date.now());
      const reason = timeout.aborted
        ? `no response after ${engine.timeoutMs / 1000} seconds`
        : error instanceof Error ? error.message : String(error);
      problems.push(`${engine.name}: ${reason}`);
    }
  }

  return failure(
    `Could not run your code (${problems.join('; ')}). ` +
      'The free servers may be busy, or your code may never finish. Wait a minute, then try again.',
  );
};
