import React, { useEffect, useMemo, useState } from 'react';
import CodeMirror, { EditorView, Extension } from '@uiw/react-codemirror';
import { indentUnit } from '@codemirror/language';
import { tokyoNight } from '@uiw/codemirror-theme-tokyo-night';
import { Language } from '../types';

// Each grammar is its own chunk, so only the one in use is downloaded.
const GRAMMARS: Record<Language, () => Promise<Extension>> = {
  [Language.PYTHON]: async () => (await import('@codemirror/lang-python')).python(),
  [Language.JAVASCRIPT]: async () => (await import('@codemirror/lang-javascript')).javascript(),
  [Language.TYPESCRIPT]: async () =>
    (await import('@codemirror/lang-javascript')).javascript({ typescript: true }),
  [Language.JAVA]: async () => (await import('@codemirror/lang-java')).java(),
  [Language.CPP]: async () => (await import('@codemirror/lang-cpp')).cpp(),
  [Language.GO]: async () => (await import('@codemirror/lang-go')).go(),
  [Language.RUST]: async () => (await import('@codemirror/lang-rust')).rust(),
  [Language.SQL]: async () => {
    const { sql, SQLite } = await import('@codemirror/lang-sql');
    return sql({ dialect: SQLite });
  },
  [Language.HTML]: async () => (await import('@codemirror/lang-html')).html(),
};

const INDENT: Partial<Record<Language, string>> = {
  [Language.JAVASCRIPT]: '  ',
  [Language.TYPESCRIPT]: '  ',
  [Language.HTML]: '  ',
  [Language.GO]: '\t',
};

interface EditorProps {
  code: string;
  language: Language;
  onChange: (code: string) => void;
}

/** Give this `key={language}` so undo can't bring back another language's code. */
const Editor: React.FC<EditorProps> = ({ code, language, onChange }) => {
  const [grammar, setGrammar] = useState<Extension>([]);

  useEffect(() => {
    let current = true;
    GRAMMARS[language]().then(
      extension => current && setGrammar(extension),
      error => console.warn('Syntax highlighting is unavailable:', error),
    );
    return () => {
      current = false;
    };
  }, [language]);

  const extensions = useMemo(
    () => [
      grammar,
      indentUnit.of(INDENT[language] ?? '    '),
      EditorView.contentAttributes.of({ 'aria-label': 'Code editor' }),
    ],
    [grammar, language],
  );

  return (
    <CodeMirror
      className="code-editor"
      value={code}
      onChange={onChange}
      theme={tokyoNight}
      extensions={extensions}
      basicSetup={{ tabSize: 4 }}
    />
  );
};

export default Editor;
