/**
 * Prints the size of every tool definition, as the model receives it.
 *
 * Run with `npm run schema:size`. Sizes are characters plus a rough token
 * estimate (characters / 3.8), which is good enough to compare changes.
 * MEMORY_HIDDEN_TOOLS is honoured, so advertised and hidden totals are
 * reported separately.
 */
import { zodToJsonSchema } from 'zod-to-json-schema';
import { ToolDefinitions } from '../src/Tools/ToolDefinitions.js';

const HIDDEN = new Set(
  (process.env.MEMORY_HIDDEN_TOOLS ?? 'topics,dreaming')
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
);

const rows = ToolDefinitions.map(t => {
  const inputSchema = zodToJsonSchema(t.inputSchema);
  delete inputSchema.$schema; // mcp.js strips this before advertising
  const size = JSON.stringify({ name: t.name, description: t.description, inputSchema }).length;
  return { name: t.name, size, hidden: HIDDEN.has(t.name) };
});

const tokens = (chars) => Math.round(chars / 3.8);

for (const row of rows.slice().sort((a, b) => b.size - a.size)) {
  console.log(
    `${row.hidden ? '·' : ' '} ${row.name.padEnd(10)} ${String(row.size).padStart(5)} chars` +
    `  ~${String(tokens(row.size)).padStart(4)} tokens`
  );
}

const total = (list) => list.reduce((sum, row) => sum + row.size, 0);
const advertised = rows.filter(row => !row.hidden);
const hidden = rows.filter(row => row.hidden);

console.log('');
console.log(`  advertised   ${String(total(advertised)).padStart(5)} chars  ~${tokens(total(advertised))} tokens`);
console.log(`  hidden       ${String(total(hidden)).padStart(5)} chars  ~${tokens(total(hidden))} tokens`);
console.log(`  total        ${String(total(rows)).padStart(5)} chars  ~${tokens(total(rows))} tokens`);
