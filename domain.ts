export type Status = 'ok' | 'error';
export type Span = {
  id: string;
  parentId: string | null;
  name: string;
  kind: 'agent' | 'tool' | 'model';
  ms: number;
  status: Status;
  input: string;
  output: string;
};
export type AgentOutput = { answer: string; citations: string[] };
export type Trace = {
  id: string;
  title: string;
  version: string;
  input: string;
  createdAt: string;
  output: AgentOutput | null;
  spans: Span[];
};
export type Assertion =
  | { kind: 'tool'; value: string }
  | { kind: 'field'; field: 'citations'; value: string }
  | { kind: 'field'; field: 'answer'; value: string };
export type DatasetCase = {
  id: string;
  title: string;
  input: string;
  assertions: Assertion[];
};
export type Dataset = {
  version: number;
  cases: DatasetCase[];
};
export type Configuration = {
  id: string;
  name: string;
  topK: number;
  description: string;
};
export type Evaluation = {
  configuration: Configuration;
  trace: Trace;
  status: 'passed' | 'failed' | 'error';
  assertions: { assertion: Assertion; passed: boolean; spanId: string }[];
};
export type Comparison = {
  id: string;
  createdAt: string;
  datasetVersion: number;
  recorded?: boolean;
  skipped?: { title: string; missing: string[] }[];
  cases: { example: DatasetCase; baseline: Evaluation; candidate: Evaluation }[];
};
export type Workspace = {
  traces: Trace[];
  dataset: Dataset;
  configurations: Configuration[];
  comparison: Comparison | null;
  history: { id: string; createdAt: string; datasetVersion: number; baseline: string; candidate: string }[];
};
