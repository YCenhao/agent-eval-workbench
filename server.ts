import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { z } from 'zod';
import { configurations, evaluate, referenceCases, runReference } from './demo.ts';
import type { Assertion, Comparison, Dataset, DatasetCase, Trace, Workspace } from './domain.ts';

const databasePath = resolve(process.env.WORKBENCH_DB ?? 'data/workbench.sqlite');
mkdirSync(dirname(databasePath), { recursive: true });
const database = new DatabaseSync(databasePath);
database.exec('CREATE TABLE IF NOT EXISTS documents (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
const read = database.prepare('SELECT value FROM documents WHERE key = ?');
const write = database.prepare('INSERT INTO documents (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
function get<T>(key: string, fallback: T): T {
  const row = read.get(key);
  return row ? JSON.parse(String(row.value)) as T : fallback;
}
function save(key: string, value: unknown) {
  write.run(key, JSON.stringify(value));
}
function makeComparison(dataset: Dataset): Comparison {
  return {
    id: randomUUID(), createdAt: new Date().toISOString(), datasetVersion: dataset.version,
    cases: dataset.cases.map((example) => ({
      example, baseline: evaluate(example, configurations[0]), candidate: evaluate(example, configurations[1]),
    })),
  };
}
if (!read.get('dataset')) {
  const dataset = { version: 1, cases: referenceCases };
  const comparison = makeComparison(dataset);
  save('dataset:1', dataset);
  save('dataset', dataset);
  save('comparison', comparison);
  save('traces', [
    ...comparison.cases.map(({ candidate }) => candidate.trace),
    runReference({ title: 'Retrieval timeout example', input: '[simulate timeout] How do list keys work?' }, configurations[1], true),
  ]);
}

const app = express();
app.use(express.json({ limit: '256kb' }));
app.get('/api/workspace', (_request, response) => {
  const workspace: Workspace = {
    traces: get<Trace[]>('traces', []),
    dataset: get<Dataset>('dataset', { version: 1, cases: [] }),
    configurations,
    comparison: get<Comparison | null>('comparison', null),
  };
  response.json(workspace);
});

function isAssertion(value: unknown): value is Assertion {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.value === 'string' && item.value.trim().length > 0 && item.value.length <= 500
    && (item.kind === 'tool' || (item.kind === 'field' && (item.field === 'answer' || item.field === 'citations')));
}

const spanSchema = z.object({
  id: z.string().min(1).max(120),
  parentId: z.string().min(1).max(120).nullable(),
  name: z.string().min(1).max(120),
  kind: z.enum(['agent', 'tool', 'model']),
  ms: z.number().nonnegative(),
  status: z.enum(['ok', 'error']),
  input: z.string().max(20_000),
  output: z.string().max(20_000),
});
const traceSchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().min(1).max(120),
  version: z.string().min(1).max(120),
  input: z.string().min(1).max(5_000),
  createdAt: z.iso.datetime({ offset: true }),
  output: z.object({ answer: z.string().max(20_000), citations: z.array(z.string().max(120)).max(100) }).nullable(),
  spans: z.array(spanSchema).min(1).max(100),
});

app.post('/api/traces', (request, response) => {
  const parsed = traceSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ error: 'Invalid trace payload.' });
  const trace = parsed.data;
  const seen = new Set<string>();
  for (const [index, span] of trace.spans.entries()) {
    if (seen.has(span.id) || (index === 0 ? span.parentId !== null : !span.parentId || !seen.has(span.parentId))) {
      return response.status(400).json({ error: 'Provide exactly one root, then unique spans in parent-before-child order.' });
    }
    seen.add(span.id);
  }
  const traces = get<Trace[]>('traces', []);
  if (traces.some(({ id }) => id === trace.id)) return response.status(409).json({ error: 'Trace ID already exists.' });
  save('traces', [trace, ...traces]);
  return response.status(201).json(trace);
});

app.post('/api/dataset/cases', (request, response) => {
  const { traceId, title, assertions } = request.body ?? {};
  const trace = get<Trace[]>('traces', []).find(({ id }) => id === traceId);
  if (!trace) return response.status(404).json({ error: 'Trace not found.' });
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || !Array.isArray(assertions)
    || assertions.length < 1 || assertions.length > 20 || !assertions.every(isAssertion)) {
    return response.status(400).json({ error: 'Enter a title and between one and twenty valid assertions.' });
  }
  const previous = get<Dataset>('dataset', { version: 1, cases: [] });
  const example: DatasetCase = { id: randomUUID(), title: title.trim(), input: trace.input, assertions };
  const dataset = { version: previous.version + 1, cases: [...previous.cases, example] };
  save(`dataset:${dataset.version}`, dataset);
  save('dataset', dataset);
  return response.status(201).json(dataset);
});

app.post('/api/comparisons', (_request, response) => {
  const comparison = makeComparison(get<Dataset>('dataset', { version: 1, cases: [] }));
  const traces = get<Trace[]>('traces', []);
  database.exec('BEGIN');
  try {
    save(`comparison:${comparison.id}`, comparison);
    save('comparison', comparison);
    save('traces', [...comparison.cases.flatMap(({ baseline, candidate }) => [candidate.trace, baseline.trace]), ...traces]);
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
  response.status(201).json(comparison);
});

app.use('/api', (_request, response) => response.status(404).json({ error: 'Endpoint not found.' }));
app.use(express.static(resolve('dist')));
app.get('/', (_request, response) => response.sendFile(resolve('dist/index.html')));
const port = Number(process.env.PORT ?? 3001);
app.listen(port, '0.0.0.0', () => console.log('Agent Eval Workbench listening on port ' + port));
