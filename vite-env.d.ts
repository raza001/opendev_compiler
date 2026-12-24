/// <reference types="vite/client" />

declare const __DEV_GEMINI_API_KEY__: string;

interface ImportMetaEnv {
  /** Base URL of your own Judge0 server. When set, code is sent only there. */
  readonly VITE_JUDGE0_URL?: string;
}
