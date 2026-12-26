import test from 'node:test'
import assert from 'node:assert/strict'
import { compareRecorded } from './recorded.ts'
import { referenceCases, configurations, runReference } from './demo.ts'

const dataset = { version: 1, cases: referenceCases }
test('score latest pair by timestamp, retain imported span IDs and exclude unmatched inputs', () => {
  const baseline = runReference(referenceCases[0], configurations[0])
  const candidate = runReference(referenceCases[0], configurations[1])
  candidate.spans[1].id = 'external-tool-id'
  const earlier = { ...baseline, version: candidate.version, createdAt: '2000-01-01T00:00:00Z' }
  const other = { ...candidate, input: candidate.input + ' ', createdAt: '2099-01-01T00:00:00Z' }
  const result = compareRecorded(dataset, [earlier, baseline, candidate, other], baseline.version, candidate.version)
  assert.equal(result.cases.length, 1)
  assert.equal(result.cases[0].baseline.status, 'passed')
  assert.equal(result.cases[0].candidate.status, 'failed')
  assert.equal(result.cases[0].candidate.assertions.find(a => !a.passed).spanId, 'external-tool-id')
  assert.equal(result.skipped.length, 2)
  assert.deepEqual(result.skipped[0].missing, [baseline.version, candidate.version])
})

test('errors count as paired, missing and ambiguous steps link to the actual root', () => {
  const left = runReference(referenceCases[0], configurations[0], true)
  const right = runReference(referenceCases[0], configurations[1])
  right.spans = [{ ...right.spans[0], id: 'root-2' }]
  const compare = () => compareRecorded(dataset, [left, right], left.version, right.version).cases[0]
  assert.equal(compare().baseline.status, 'error')
  assert.ok(compare().candidate.assertions.every(a => a.spanId === 'root-2'))
  for (const id of ['t1', 't2']) right.spans.push({ ...left.spans[1], status: 'ok', id, parentId: 'root-2' })
  assert.equal(compare().candidate.assertions[1].spanId, 'root-2')
})
