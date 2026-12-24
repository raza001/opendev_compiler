import initSqlJs, { SqlValue } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import type { LocalOutput } from './localEngine';

// Runs one SQL script in a new, empty in-memory SQLite database.

const MAX_ROWS = 1000;

const post = (message: LocalOutput) => self.postMessage(message);

const formatCell = (value: SqlValue) => {
  if (value === null) return 'NULL';
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  return String(value);
};

const formatTable = (columns: string[], rows: string[][]) => {
  const widths = columns.map((column, i) =>
    rows.reduce((width, row) => Math.max(width, row[i].length), column.length));
  const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i])).join(' | ').trimEnd();
  return [line(columns), widths.map(width => '-'.repeat(width)).join('-+-'), ...rows.map(line)].join('\n');
};

self.onmessage = async ({ data }: MessageEvent<{ code: string }>) => {
  try {
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });
    const db = new SQL.Database();
    // One statement at a time, so results before an error are still shown.
    for (const statement of db.iterateStatements(data.code)) {
      const rows: string[][] = [];
      let hasMore = false;
      while (statement.step()) {
        if (rows.length === MAX_ROWS) {
          hasMore = true;
          break;
        }
        rows.push(statement.get().map(formatCell));
      }
      const columns = statement.getColumnNames();
      if (columns.length) {
        const note = hasMore ? `\n(only the first ${MAX_ROWS} rows are shown)` : '';
        post({ stdout: `${formatTable(columns, rows)}${note}\n\n`, stderr: '' });
      }
    }
    post({ done: true });
  } catch (error) {
    post({ stdout: '', stderr: `Error: ${error instanceof Error ? error.message : error}\n` });
    post({ done: true, error: 'The script stopped at this error' });
  }
};
