# OpenDev Compiler

Write and run code in the browser, with an AI assistant next to the editor.

Live site: https://compiler.opendev.co.in/

- Runs Python, JavaScript, TypeScript, Java, C++, Go, Rust and SQL (SQLite), with standard input
- Live preview for HTML/CSS
- Syntax highlighting, and code saved per language in your browser
- Gemini assistant that sees your code and last output, and can search the web

Press **Ctrl+Enter** (**Cmd+Enter** on a Mac) to run.

## Run locally

You need Node.js 22.12 or newer.

```
npm install
npm run dev
```

Then open http://localhost:3000.

| Command | What it does |
| --- | --- |
| `npm test` | Runs the unit tests |
| `npm run typecheck` | Checks types |
| `npm run build` | Builds the site into `dist` |

## Where code runs

| Language | Runs on |
| --- | --- |
| JavaScript, TypeScript, SQL | The visitor's own browser |
| Python, Java, C++, Go, Rust | [Compiler Explorer](https://godbolt.org) |
| HTML/CSS | The preview, in a sandboxed frame |

If that fails, code is sent to the public [Judge0](https://ce.judge0.com) server and then to [Wandbox](https://wandbox.org). These are free public services and none of them promises to stay available.

JavaScript and TypeScript that use Node features, such as `require`, `import` or `process`, can't run in a browser and go straight to Judge0 or Wandbox. TypeScript that runs in the browser is not type-checked.

For a busy site, host your own [Judge0](https://github.com/judge0/judge0) and set its address when building. All code then runs only there. The language IDs in `services/execution.ts` must exist on your server.

```
VITE_JUDGE0_URL=https://judge0.example.com
```

## Gemini API key

Visitors enter their own key in the chat panel. It is saved in their browser and sent only to Google.

For local development you can put a key in `.env.local`. It is used by `npm run dev` only and is never included in a build, because anything in a build is public.

```
GEMINI_API_KEY=your-key
```
