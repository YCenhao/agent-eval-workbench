import { randomUUID } from 'node:crypto';
import { scoreTrace } from './demo.ts';
import type { Comparison, Dataset, Trace } from './domain.ts';

function latestByInput(traces: Trace[], version: string) {
  const index = new Map<string, Trace>();
  for (const trace of traces) {
    if (trace.version !== version) continue;
    const previous = index.get(trace.input);
    if (!previous || Date.parse(trace.createdAt) > Date.parse(previous.createdAt)) {
      index.set(trace.input, trace);
    }
  }
  return index;
}

function recordedConfig(version: string) {
  return { id: version, name: version, topK: 0, description: 'Recorded trace' };
}

export function compareRecorded(dataset: Dataset, traces: Trace[], baseline: string, candidate: string): Comparison {
  const before = latestByInput(traces, baseline);
  const after = latestByInput(traces, candidate);
  const skipped: NonNullable<Comparison['skipped']> = [];
  const cases: Comparison['cases'] = [];
  for (const example of dataset.cases) {
    const left = before.get(example.input);
    const right = after.get(example.input);
    if (!left || !right) {
      const missing = [baseline, candidate].filter(version => version === baseline ? !left : !right);
      skipped.push({ title: example.title, missing });
      continue;
    }
    cases.push({
      example,
      baseline: scoreTrace(example, recordedConfig(baseline), left),
      candidate: scoreTrace(example, recordedConfig(candidate), right),
    });
  }
  return { id: randomUUID(), createdAt: new Date().toISOString(), datasetVersion: dataset.version, recorded: true, skipped, cases };
}
