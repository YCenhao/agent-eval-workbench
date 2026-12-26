import { useEffect, useState, type FormEvent } from 'react';
import { Activity, ArrowDownRight, ArrowRight, ArrowUpRight, Beaker, Check, ChevronDown, ChevronRight, CircleAlert, Clock3, Database, GitCompareArrows, Layers3, Plus, Radio, SquareTerminal, X } from 'lucide-react';
import { createRoot } from 'react-dom/client';
import type { Assertion, Comparison, Evaluation, Span, Trace, Workspace } from '../domain.ts';
import './style.css';

type Page = 'comparisons' | 'traces' | 'dataset';
type Selection = { trace: Trace; spanId?: string };

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw new Error(problem.error ?? 'The request failed. Please try again.');
  }
  return response.json() as Promise<T>;
}

const views = [
  { id: 'comparisons' as const, label: 'Comparisons', icon: GitCompareArrows },
  { id: 'traces' as const, label: 'Traces', icon: Activity },
  { id: 'dataset' as const, label: 'Evaluation set', icon: Database },
];

function Status({ value }: { value: 'passed' | 'failed' | 'error' | 'ok' }) {
  const Icon = value === 'passed' || value === 'ok' ? Check : value === 'failed' ? X : CircleAlert;
  return <span className={`status status-${value}`}><Icon size={12} />{value === 'ok' ? 'Completed' : value}</span>;
}

function duration(trace: Trace) {
  return trace.spans.find(({ parentId }) => parentId === null)?.ms ?? 0;
}

function assertionLabel(assertion: Assertion) {
  return assertion.kind === 'tool' ? `Called ${assertion.value}` : `${assertion.field} includes ${assertion.value}`;
}

function ExperimentControls({ data, busy, run, open, selected }: {
  data: Workspace; busy: boolean; run: (options: object) => void;
  open: (id: string) => void; selected: string;
}) {
  const versions = [...new Set(data.traces.map(trace => trace.version))].sort();
  const [mode, setMode] = useState('reference');
  const [baseline, setBaseline] = useState(versions[0] ?? '');
  const [candidate, setCandidate] = useState(versions[1] ?? '');
  const recorded = mode === 'recorded';
  return <div className="controls">
    <div className="control-row">
      <label>Evaluation source<select value={mode} onChange={event => setMode(event.target.value)}>
        <option value="reference">Run reference agent</option>
        <option value="recorded">Score recorded traces</option>
      </select></label>
      {recorded && <>
        <label>Baseline<select value={baseline} onChange={event => setBaseline(event.target.value)}>
          {versions.map(version => <option key={version}>{version}</option>)}
        </select></label>
        <label>Candidate<select value={candidate} onChange={event => setCandidate(event.target.value)}>
          {versions.map(version => <option key={version}>{version}</option>)}
        </select></label>
      </>}
      <button className="primary" disabled={busy || (recorded && (!candidate || baseline === candidate))}
        onClick={() => run({ mode, baseline, candidate })}><Beaker size={17} />{busy ? 'Loading…' : 'Run comparison'}</button>
    </div>
    {recorded && <p className="muted">{versions.length < 2 ? 'Import a second version or run the reference agent first.' :
      baseline === candidate ? 'Choose two different versions.' :
      'Uses the latest trace per version and exact dataset input. Unpaired cases are excluded from rates.'}</p>}
    <label>Saved comparisons<select value={selected} disabled={busy} onChange={event => open(event.target.value)}>
      {data.history.map((item, index) => <option key={item.id} value={item.id}>
        {index === 0 ? 'Latest · ' : ''}{new Date(item.createdAt).toLocaleString()} · {item.baseline} → {item.candidate} · dataset v{item.datasetVersion} · {item.id.slice(0, 6)}
      </option>)}
    </select></label>
  </div>;
}

function TraceImport({ refresh }: { refresh: () => Promise<void> }) {
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  async function upload(file: File) {
    setPending(true);
    setMessage('');
    try {
      if (file.size > 256 * 1024) throw new Error('Choose a JSON file up to 256 KB.');
      const trace = await request<Trace>('/api/traces', JSON.parse(await file.text()));
      setMessage('Imported ' + trace.title);
      await refresh();
    } catch (error) {
      setMessage(error instanceof SyntaxError ? 'Invalid JSON file.' : (error as Error).message);
    } finally {
      setPending(false);
    }
  }
  return <div className="import">
    <label>Import one trace <input type="file" accept=".json,application/json" disabled={pending} onChange={event => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (file) void upload(file);
    }} /></label>
    <small role="status">{pending ? 'Importing…' : message}</small>
  </div>;
}

function outcomeOf({ baseline, candidate }: Comparison['cases'][number]) {
  if (baseline.status === 'passed' && candidate.status !== 'passed') return 'Regression';
  if (candidate.status === 'error' || baseline.status === 'error') return 'Run error';
  return baseline.status === candidate.status ? 'Unchanged' : 'Improved';
}

function App() {
  const [data, setData] = useState<Workspace | null>(null);
  const [page, setPage] = useState<Page>('comparisons');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [saving, setSaving] = useState<Trace | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function load() {
    return request<Workspace>('/api/workspace').then(setData);
  }

  useEffect(() => { load().catch((reason: Error) => setError(reason.message)); }, []);

  const [archived, setArchived] = useState<Comparison | null>(null);
  const visible = archived ?? data?.comparison;

  async function openComparison(id: string) {
    setBusy(true);
    setError('');
    try {
      setArchived(await request<Comparison>('/api/comparisons/' + id));
      setExpanded(null);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function compare(options: object) {
    setBusy(true);
    setError('');
    try {
      await request<Comparison>('/api/comparisons', options);
      setArchived(null);
      await load();
      setExpanded(null);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function navigate(target: Page) {
    setPage(target);
    setSelection(null);
    window.scrollTo(0, 0);
  }

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><span className="logo"><Activity size={24} strokeWidth={2.4} /></span><span>Tracebench<small>Agent evaluation</small></span></div>
      <nav aria-label="Workspace navigation">
        {views.map(({ id, label, icon: Icon }) => <button key={id} className={page === id ? 'nav active' : 'nav'} onClick={() => navigate(id)} aria-current={page === id ? 'page' : undefined}><Icon size={17} />{label}</button>)}
      </nav>
      <div className="sidebar-bottom"><Radio size={14} /><span>Local workspace</span></div>
    </aside>
    <main>
      <div className="topbar"><span><Layers3 size={15} /> Workspace <ChevronRight size={13} /> <strong>{views.find(({ id }) => id === page)?.label}</strong></span><span className="demo"><span /> Local data</span></div>
      <div className="content">
        <header className="page-title">
          <div>
            <h1>{page === 'comparisons' ? 'Version comparison' : page === 'traces' ? 'Run traces' : 'Evaluation set'}</h1>
            <p>{page === 'comparisons' ? 'Run the same cases on two configurations and inspect what changed.' : page === 'traces' ? 'Inspect model and tool calls, then save a run as an evaluation case.' : 'Ground regressions in repeatable inputs and deterministic assertions.'}</p>
          </div>
          {page === 'traces' && <TraceImport refresh={load} />}
        </header>
        {error && <div className="notice" role="alert">{error}<button className="text" onClick={() => load().then(() => setError('')).catch((reason: Error) => setError(reason.message))}>Retry</button></div>}
        {!data && !error && <p role="status">Loading workspace…</p>}
        {data && page === 'comparisons' && visible && <ExperimentControls data={data} busy={busy} run={compare} open={openComparison} selected={visible.id} />}
        {data && page === 'comparisons' && visible && <ComparisonView key={visible.id} comparison={visible} activeVersion={data.dataset.version} expanded={expanded} setExpanded={setExpanded} onInspect={setSelection} />}
        {data && page === 'traces' && <section className="panel">
          <div className="panel-head"><h2>Recorded runs</h2><span>{data.traces.length} runs</span></div>
          <div className="table-scroll"><table><thead><tr><th>Run</th><th>Version</th><th>Status</th><th>Duration</th><th><span className="sr-only">Open</span></th></tr></thead><tbody>
            {data.traces.map((trace) => <tr key={trace.id}><td><button className="row-label" onClick={() => setSelection({ trace })}>{trace.title}</button><small>{trace.id.slice(0, 8)}</small></td><td className="mono">{trace.version}</td><td><Status value={!trace.output || trace.spans.some(({ status }) => status === 'error') ? 'error' : 'ok'} /></td><td className="mono">{duration(trace)} ms</td><td><button className="icon-button" aria-label={`Inspect ${trace.title}`} onClick={() => setSelection({ trace })}><ArrowUpRight size={16} /></button></td></tr>)}
          </tbody></table></div>
        </section>}
        {data && page === 'dataset' && <section className="panel">
          <div className="panel-head"><div><h2>React reference cases</h2><p>Set revision v{data.dataset.version}</p></div><button className="secondary" onClick={() => navigate('traces')}>Add from a trace <ArrowRight size={15} /></button></div>
          {data.dataset.cases.map((example) => <article className="case-card" key={example.id}><h3>{example.title}</h3><p>{example.input}</p><div className="assertion-list">{example.assertions.map((assertion, index) => <span className="pill mono" key={index}>{assertionLabel(assertion)}</span>)}</div></article>)}
        </section>}
      </div>
    </main>
    {selection && <TraceDrawer key={selection.trace.id + selection.spanId} selection={selection} onClose={() => setSelection(null)} onSave={() => setSaving(selection.trace)} />}
    {saving && <SaveDialog trace={saving} onClose={() => setSaving(null)} onSaved={async () => { await load(); setSaving(null); navigate('dataset'); }} />}
  </div>;
}

function ComparisonView({ comparison, activeVersion, expanded, setExpanded, onInspect }: {
  comparison: Comparison; activeVersion: number; expanded: string | null; setExpanded: (id: string | null) => void; onInspect: (selection: Selection) => void;
}) {
  const [filter, setFilter] = useState('All');
  const filtered = comparison.cases.filter(row => {
    if (filter === 'Errors') return row.baseline.status === 'error' || row.candidate.status === 'error';
    if (filter === 'Regressions') return outcomeOf(row) === 'Regression';
    return true;
  });
  const total = comparison.cases.length;
  const baselinePasses = comparison.cases.filter(({ baseline }) => baseline.status === 'passed').length;
  const candidatePasses = comparison.cases.filter(({ candidate }) => candidate.status === 'passed').length;
  const regressions = comparison.cases.filter(({ baseline, candidate }) => baseline.status === 'passed' && candidate.status !== 'passed').length;
  const average = (side: 'baseline' | 'candidate') => total ? Math.round(comparison.cases.reduce((sum, row) => sum + duration(row[side].trace), 0) / total) : 0;
  const baseline = comparison.cases[0]?.baseline.configuration;
  const candidate = comparison.cases[0]?.candidate.configuration;
  return <>
    <div className="comparison-strip">
      <div className="version"><span className="version-icon"><SquareTerminal size={18} /></span><div><small>BASELINE</small><strong>{baseline?.id ?? 'agent-v1'}</strong><span>{comparison.recorded ? 'Recorded traces' : 'Retrieval top K = ' + baseline?.topK}</span></div></div>
      <ArrowRight size={18} className="version-arrow" />
      <div className="version"><span className="version-icon candidate"><SquareTerminal size={18} /></span><div><small>CANDIDATE</small><strong>{candidate?.id ?? 'agent-v2'}</strong><span>{comparison.recorded ? 'Recorded traces' : 'Retrieval top K = ' + candidate?.topK}</span></div></div>
      <div className="revision"><Database size={15} /> Dataset v{comparison.datasetVersion}</div>
    </div>
    {activeVersion !== comparison.datasetVersion && <div className="notice" role="status">Dataset v{activeVersion} is ready. Run a new comparison to include it.</div>}
    {!!comparison.skipped?.length && <details className="notice coverage">
      <summary>{comparison.skipped.length} unpaired cases excluded · show missing traces</summary>
      {comparison.skipped.map((item, index) => <p key={index}>{item.title} · missing {item.missing.join(', ')}</p>)}
    </details>}
    <div className="metrics">
      <Metric label="Baseline pass rate" value={`${total ? Math.round(baselinePasses / total * 100) : 0}%`} detail={`${baselinePasses} / ${total} cases passed`} icon={Check} />
      <Metric label="Candidate pass rate" value={`${total ? Math.round(candidatePasses / total * 100) : 0}%`} detail={`${candidatePasses} / ${total} cases passed`} icon={Beaker} />
      <Metric label="Regressions" value={String(regressions)} detail="Previously passing cases" icon={ArrowDownRight} accent />
      <Metric label="Candidate average duration" value={`${average('candidate')} ms`} detail={`${average('baseline')} ms baseline${comparison.recorded ? ' · logged' : ' · simulated'}`} icon={Clock3} />
    </div>
    <section className="panel results">
      <div className="panel-head"><div><h2>Case results</h2><p>{filtered.length} of {total} compared cases · dataset v{comparison.datasetVersion}</p></div>
        <select aria-label="Filter results" value={filter} onChange={event => setFilter(event.target.value)}>
          <option>All</option><option>Regressions</option><option>Errors</option>
        </select>
      </div>
      {!filtered.length && <p className="notice">No cases match this filter.</p>}
      <div className="table-scroll"><table>
        <thead><tr><th>Evaluation case</th><th>Baseline</th><th>Candidate</th><th>Outcome</th><th><span className="sr-only">Expand</span></th></tr></thead>
        {filtered.map(row => {
          const { example, baseline: before, candidate: after } = row;
          const open = expanded === example.id;
          const outcome = outcomeOf(row);
          const toggle = () => setExpanded(open ? null : example.id);
          return <tbody key={example.id}><tr>
            <td><button className="row-label" onClick={toggle} aria-expanded={open}>{example.title}</button><small>{example.assertions.length} assertions</small></td>
            <td><Status value={before.status} /></td><td><Status value={after.status} /></td>
            <td className={outcome === 'Regression' ? 'negative' : 'muted'}>{outcome}</td>
            <td><button className="icon-button" aria-label={`Toggle ${example.title} results`} onClick={toggle} aria-expanded={open}>{open ? <ChevronDown size={17} /> : <ChevronRight size={17} />}</button></td>
          </tr>
          {open && <tr><td colSpan={5} className="row-details"><p>{example.input}</p><div className="details-grid"><EvaluationDetails evaluation={before} onInspect={onInspect} /><EvaluationDetails evaluation={after} onInspect={onInspect} /></div></td></tr>}
          </tbody>;
        })}
      </table></div>
    </section>
  </>;
}

function Metric({ label, value, detail, icon: Icon, accent }: { label: string; value: string; detail: string; icon: typeof Check; accent?: boolean }) {
  return <article className="metric"><div><span>{label}</span><Icon size={15} /></div><strong className={accent ? 'negative' : undefined}>{value}</strong><small>{detail}</small></article>;
}

function EvaluationDetails({ evaluation, onInspect }: { evaluation: Evaluation; onInspect: (selection: Selection) => void }) {
  const firstError = evaluation.trace.spans.findLast(span => span.status === 'error');
  return <div className="evaluation"><header><strong>{evaluation.configuration.name}</strong><button className="text" onClick={() => onInspect({ trace: evaluation.trace, spanId: firstError?.id })}>Inspect trace <ArrowUpRight size={13} /></button></header>
     {evaluation.status === 'error' && <div className="notice">{firstError?.output || 'Missing run output'}</div>}
    {evaluation.trace.output && <details className="answer">
      <summary>View answer and citations</summary>
      <p>{evaluation.trace.output.answer}</p>
      <small>{evaluation.trace.output.citations.join(', ') || 'No citations'}</small>
    </details>}
    {evaluation.assertions.map(({ assertion, passed, spanId }, index) => <button className="assertion" key={index} onClick={() => onInspect({ trace: evaluation.trace, spanId })}>
      <Status value={passed ? 'passed' : 'failed'} /><span>{assertionLabel(assertion)}</span><ChevronRight size={14} />
    </button>)}
  </div>;
}

function TraceDrawer({ selection, onClose, onSave }: { selection: Selection; onClose: () => void; onSave: () => void }) {
  const { trace } = selection;
  const [spanId, setSpanId] = useState(selection.spanId ?? trace.spans[0]?.id);
  const selected = trace.spans.find(({ id }) => id === spanId);
  return <div className="overlay"><aside className="drawer" role="dialog" aria-modal="true" aria-label="Trace details">
    <div className="drawer-heading"><div><div className="mono muted">{trace.version} / {trace.id.slice(0, 8)}</div><h2>{trace.title}</h2></div><button className="icon-button" onClick={onClose} aria-label="Close trace"><X size={22} /></button></div>
    <p className="drawer-input">{trace.input}</p>
    <div className="trace-section"><h3>Call hierarchy</h3><TraceTree spans={trace.spans} selection={spanId} onSelect={setSpanId} parent={null} /></div>
    {selected && <div className="trace-section"><h3>{selected.name}</h3><small>INPUT</small><pre>{selected.input}</pre><small>{selected.status === 'error' ? 'ERROR' : 'OUTPUT'}</small><pre className={selected.status === 'error' ? 'negative' : undefined}>{selected.output}</pre></div>}
    <div className="drawer-footer"><button className="primary" onClick={onSave}><Plus size={16} />Add to evaluation set</button></div>
  </aside></div>;
}

function TraceTree({ spans, selection, onSelect, parent }: { spans: Span[]; selection: string | undefined; onSelect: (id: string) => void; parent: string | null }) {
  return <ul className="trace-tree">{spans.filter(({ parentId }) => parentId === parent).map((span) => <li key={span.id}>
    <button className={selection === span.id ? 'span selected' : 'span'} onClick={() => onSelect(span.id)}>
      <span><span className={`span-dot ${span.status}`} />{span.name}</span><small>{span.kind} · {span.ms} ms</small>
    </button>
    {spans.some(({ parentId }) => parentId === span.id) && <TraceTree spans={spans} selection={selection} onSelect={onSelect} parent={span.id} />}
  </li>)}</ul>;
}

function SaveDialog({ trace, onClose, onSaved }: { trace: Trace; onClose: () => void; onSaved: () => Promise<void> }) {
  const [title, setTitle] = useState(trace.title);
  const [kind, setKind] = useState('citations');
  const [value, setValue] = useState('');
  const [assertions, setAssertions] = useState<Assertion[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const draft = (): Assertion => {
    if (kind === 'tool') return { kind: 'tool', value: value.trim() };
    return { kind: 'field', field: kind === 'answer' ? 'answer' : 'citations', value: value.trim() };
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request('/api/dataset/cases', { traceId: trace.id, title, assertions: value.trim() ? [...assertions, draft()] : assertions });
      await onSaved();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="overlay modal-overlay"><form className="modal" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Add evaluation case">
    <div className="drawer-heading"><h2>Add evaluation case</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={20} /></button></div>
    <p className="muted">Reuse the original input and define the behavior expected on replay.</p>
    <label>Case name<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={120} /></label>
    <label>Assertion type<select value={kind} onChange={(event) => setKind(event.target.value)}><option value="citations">Citations include</option><option value="answer">Answer includes</option><option value="tool">Tool was called</option></select></label>
    <label>Expected value<input value={value} onChange={(event) => setValue(event.target.value)} placeholder={kind === 'tool' ? 'retrieve_documents' : kind === 'answer' ? 'Expected text' : 'react-state'} maxLength={500} /></label>
    {assertions.map((assertion, index) => <div className="assertion" key={index}><span>{assertionLabel(assertion)}</span><button type="button" className="icon-button" aria-label="Remove assertion" onClick={() => setAssertions(assertions.filter((_item, itemIndex) => itemIndex !== index))}><X size={14} /></button></div>)}
    {error && <div role="alert" className="notice">{error}</div>}
    <footer><button type="button" className="secondary" disabled={!value.trim() || assertions.length >= 19} onClick={() => { setAssertions([...assertions, draft()]); setValue(''); }}><Plus size={14} /> Another assertion</button><button className="primary" disabled={busy || (!value.trim() && !assertions.length)}>{busy ? 'Saving…' : 'Save case'}</button></footer>
  </form></div>;
}

createRoot(document.getElementById('root')!).render(<App />);
