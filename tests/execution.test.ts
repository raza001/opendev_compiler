import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Language } from '../types';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const b64 = (text: string) => Buffer.from(text).toString('base64');

const COMPILERS = [
  'cpython-head', 'cpython-3.9.25', 'cpython-3.14.10', 'cpython-3.14.9', 'cpython-2.7.18',
  'openjdk-jdk-21+35', 'openjdk-jdk-22+36',
].map(name => ({ name }));
const WANDBOX_OK = {
  status: '0', signal: '', compiler_message: '', program_output: 'hi\n', program_error: '',
};

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
let execution: typeof import('../services/execution');

/** Answers per service; Wandbox's compiler list is always available. */
const serve = (services: { explorer?: () => Response; judge0?: () => Response; wandbox?: () => Response }) =>
  fetchMock.mockImplementation(async (url, init) => {
    init.signal?.throwIfAborted();
    if (url.endsWith('/list.json')) return json(COMPILERS);
    const respond = url.includes('godbolt') ? services.explorer
      : url.includes('judge0') ? services.judge0 : services.wandbox;
    if (!respond) throw new TypeError('Failed to fetch');
    return respond();
  });

const run = (overrides = {}) =>
  execution.executeCode({
    code: 'print("hi")', language: Language.PYTHON, stdin: '', signal: new AbortController().signal, ...overrides,
  });

const bodyOf = (urlPart: string) =>
  JSON.parse(fetchMock.mock.calls.find(([url]) => url.includes(urlPart))![1].body as string);

beforeEach(async () => {
  vi.resetModules(); // Forget remembered outages.
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  execution = await import('../services/execution');
});

describe('Compiler Explorer', () => {
  const lines = (...texts: string[]) => texts.map(text => ({ text }));

  it('is used first and always runs the program again', async () => {
    serve({ explorer: () => json({ code: 0, didExecute: true, stdout: lines('a', 'b'), buildResult: { code: 0 } }) });
    expect(await run({ stdin: 'in' })).toMatchObject({
      status: 'success', stdout: 'a\nb', engine: 'Compiler Explorer',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodyOf('godbolt')).toMatchObject({ bypassCache: 2, options: { executeParameters: { stdin: 'in' } } });
  });

  it.each([
    [
      { code: -1, didExecute: false, buildResult: { code: 1, stderr: lines('\u001b[01m\u001b[Kbad\u001b[m\u001b[K') } },
      { compilerOutput: 'bad', message: 'Compilation failed' },
    ],
    [{ code: 143, timedOut: true, didExecute: true }, { message: 'Stopped: time limit exceeded' }],
    [{ code: 1, didExecute: true, stderr: lines('boom') }, { stderr: 'boom', message: 'Exited with code 1' }],
  ])('reports failures in the program %#', async (response, expected) => {
    serve({ explorer: () => json(response) });
    expect(await run()).toMatchObject({ status: 'error', engine: 'Compiler Explorer', ...expected });
  });
});

describe('needsNode', () => {
  it.each([
    ["const fs = require('fs')", true],
    ["import fs from 'node:fs'", true],
    ['process.stdout.write("x")', true],
    ['const processed = [1]; console.log(processed.length)', false],
    ['console.log("hi")', false],
  ])('%s: %s', async (code, expected) => {
    const { needsNode } = await import('../services/localEngine');
    expect(needsNode(code)).toBe(expected);
  });
});

describe('Judge0', () => {
  it('sends code and input as UTF-8 and decodes the output', async () => {
    serve({ judge0: () => json({ status: { id: 3 }, stdout: b64('héllo 🐍\n') }) });
    const result = await run({ code: 'é', stdin: '日本' });
    expect(result).toMatchObject({ status: 'success', stdout: 'héllo 🐍\n', engine: 'Judge0' });
    expect(bodyOf('judge0')).toMatchObject({ source_code: b64('é'), stdin: b64('日本') });
  });

  it('does not mistake the word "error" in the output for a failure', async () => {
    serve({ judge0: () => json({ status: { id: 3 }, stdout: b64('0 errors') }) });
    expect((await run()).status).toBe('success');
  });

  it.each([
    [{ status: { id: 6 }, compile_output: b64('bad') }, { compilerOutput: 'bad', message: 'Compilation failed' }],
    [{ status: { id: 5 } }, { message: 'Stopped: time limit exceeded' }],
    [{ status: { id: 11 }, exit_code: 1, stderr: b64('boom') }, { stderr: 'boom', message: 'Exited with code 1' }],
  ])('reports failures in the program %#', async (response, expected) => {
    serve({ judge0: () => json(response) });
    expect(await run()).toMatchObject({ status: 'error', engine: 'Judge0', ...expected });
    expect(fetchMock.mock.calls.some(([url]) => url.includes('wandbox'))).toBe(false);
  });
});

describe('switching engines', () => {
  it.each([
    ['is unreachable', undefined],
    ['returns an HTML error page', () => new Response('<!DOCTYPE html>', { status: 502 })],
    ['has an internal error', () => json({ status: { id: 13, description: 'Internal Error' } })],
  ])('uses Wandbox when Judge0 %s', async (_, judge0) => {
    serve({ judge0, wandbox: () => json(WANDBOX_OK) });
    expect(await run()).toMatchObject({ status: 'success', stdout: 'hi\n', engine: 'Wandbox' });
  });

  it('skips an engine that just failed', async () => {
    serve({ wandbox: () => json(WANDBOX_OK) });
    await run();
    fetchMock.mockClear();
    await run();
    expect(fetchMock.mock.calls.every(([url]) => url.includes('wandbox'))).toBe(true);
  });

  it('explains what happened when all are down', async () => {
    serve({});
    const result = await run();
    expect(result.status).toBe('error');
    expect(result.message).toMatch(/Compiler Explorer.*Judge0.*Wandbox/);
  });

  it('says so when the servers are rate limiting', async () => {
    const busy = () => new Response('', { status: 429 });
    serve({ judge0: busy, wandbox: busy });
    expect((await run()).message).toMatch(/too many requests.*Wait a minute/);
  });

  it('throws instead of switching when the user stops the run', async () => {
    serve({ wandbox: () => json(WANDBOX_OK) });
    await expect(run({ signal: AbortSignal.abort() })).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('Wandbox', () => {
  it('picks the newest stable compiler', () => {
    const names = COMPILERS.map(compiler => compiler.name);
    expect(execution.pickWandboxCompiler(names, Language.PYTHON)).toBe('cpython-3.14.10');
    expect(execution.pickWandboxCompiler(names, Language.JAVA)).toBe('openjdk-jdk-22+36');
    expect(execution.pickWandboxCompiler(names, Language.GO)).toBeUndefined();
  });

  it('drops `public` from Java types but not from their members', () => {
    expect(execution.dropPublicFromJavaTypes(
      'public class Main {\n  public static void main(String[] a) {}\n}\npublic final class B {}',
    )).toBe('class Main {\n  public static void main(String[] a) {}\n}\nfinal class B {}');
  });

  it('tells compile errors apart from runtime errors', async () => {
    serve({ wandbox: () => json({ ...WANDBOX_OK, status: '1', program_output: '', compiler_message: 'bad' }) });
    expect(await run()).toMatchObject({ status: 'error', message: 'Compilation failed' });
    serve({ wandbox: () => json({ ...WANDBOX_OK, status: '3' }) });
    expect(await run()).toMatchObject({ status: 'error', message: 'Exited with code 3' });
  });
});
