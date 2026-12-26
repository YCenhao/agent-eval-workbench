import { randomUUID } from 'node:crypto';
import type { AgentOutput, Configuration, DatasetCase, Evaluation, Span, Trace } from './domain.ts';

// Excerpts summarized from the linked public React documentation.
const references = [
  { id: 'react-state', title: 'Preserving and Resetting State', url: 'https://react.dev/learn/preserving-and-resetting-state', excerpt: 'State is associated with a position in the render tree. Changing a key resets that component’s state.', terms: ['state', 'reset', 'key'] },
  { id: 'react-lists', title: 'Rendering Lists', url: 'https://react.dev/learn/rendering-lists', excerpt: 'Stable keys let React match each item to its component when items are moved, inserted, or deleted.', terms: ['key', 'list', 'sort', 'stable'] },
  { id: 'react-effects', title: 'Synchronizing with Effects', url: 'https://react.dev/learn/synchronizing-with-effects', excerpt: 'An effect can return a cleanup function; React calls it before rerunning the effect and on unmount.', terms: ['effect', 'cleanup'] },
];

export const configurations: Configuration[] = [
  { id: 'agent-v1', name: 'Baseline · v1', topK: 2, description: 'Retrieves up to two matching documents.' },
  { id: 'agent-v2', name: 'Candidate · v2', topK: 1, description: 'Retrieves one matching document to reduce latency.' },
];

export const referenceCases: DatasetCase[] = [
  { id: 'keys', title: 'List keys and state reset', input: 'How do stable list keys work, and when does a key reset state?', assertions: [{ kind: 'tool', value: 'retrieve_documents' }, { kind: 'field', field: 'citations', value: 'react-lists' }, { kind: 'field', field: 'citations', value: 'react-state' }] },
  { id: 'effects', title: 'Effect cleanup', input: 'When does effect cleanup run?', assertions: [{ kind: 'tool', value: 'retrieve_documents' }, { kind: 'field', field: 'citations', value: 'react-effects' }] },
  { id: 'unknown', title: 'Question outside the corpus', input: 'What is a PostgreSQL materialized view?', assertions: [{ kind: 'field', field: 'answer', value: 'Insufficient evidence' }] },
];

export function runReference(example: Pick<DatasetCase, 'title' | 'input'>, configuration: Configuration, timeout = false): Trace {
  const input = example.input;
  const words: string[] = input.toLowerCase().match(/[a-z]+/g) ?? [];
  const documents = references
    .map((document) => ({ document, score: document.terms.filter((term) => words.includes(term)).length }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, configuration.topK)
    .map(({ document }) => document);
  const output: AgentOutput | null = timeout ? null : {
    answer: documents.map(({ excerpt }) => excerpt).join(' ') || 'Insufficient evidence in the reference corpus.',
    citations: documents.map(({ id }) => id),
  };
  const toolMs = timeout ? 500 : 25 + configuration.topK * 15;
  const modelMs = 47 + documents.length * 12;
  const spans: Span[] = [
    { id: 'agent', parentId: null, name: 'React reference agent', kind: 'agent', ms: toolMs + (timeout ? 0 : modelMs), status: timeout ? 'error' : 'ok', input, output: output?.answer ?? 'Upstream tool timed out.' },
    { id: 'tool', parentId: 'agent', name: 'retrieve_documents', kind: 'tool', ms: toolMs, status: timeout ? 'error' : 'ok', input: JSON.stringify({ query: input, topK: configuration.topK }, null, 2), output: timeout ? 'ETIMEDOUT: retrieval exceeded the 500 ms deadline.' : JSON.stringify(documents, null, 2) },
  ];
  if (output) spans.push({ id: 'model', parentId: 'agent', name: 'compose_answer', kind: 'model', ms: modelMs, status: 'ok', input: JSON.stringify(output.citations), output: JSON.stringify(output, null, 2) });
  return { id: randomUUID(), title: example.title, input, version: configuration.id, createdAt: new Date().toISOString(), spans, output };
}

export function evaluate(example: DatasetCase, configuration: Configuration): Evaluation {
  const trace = runReference(example, configuration, example.input.startsWith('[simulate timeout]'));
  return scoreTrace(example, configuration, trace);
}

export function scoreTrace(example: DatasetCase, configuration: Configuration, trace: Trace): Evaluation {
  if (!trace.output || trace.spans.some(({ status }) => status === 'error')) {
    return { configuration, trace, status: 'error', assertions: [] };
  }
  const output = trace.output;
  const assertions = example.assertions.map((assertion) => {
    if (assertion.kind === 'tool') {
      const span = trace.spans.find(({ kind, name }) => kind === 'tool' && name === assertion.value);
      return { assertion, passed: !!span, spanId: span?.id ?? trace.spans[0].id };
    }
    const passed = assertion.field === 'citations'
      ? output.citations.includes(assertion.value)
      : output.answer.includes(assertion.value);
    const kind = assertion.field === 'citations' ? 'tool' : 'model';
    // With several possible producers, show the root instead of guessing.
    const spans = trace.spans.filter(span => span.kind === kind);
    const source = spans.length === 1 ? spans[0] : undefined;
    return { assertion, passed, spanId: source?.id ?? trace.spans[0].id };
  });
  return { configuration, trace, assertions, status: assertions.every(({ passed }) => passed) ? 'passed' : 'failed' };
}
