import { describe, expect, it } from 'vitest'
import type { QueryStep } from '../../../src/api/types'
import type { Candidate, QueryAttribute, StepKind } from '../../../src/api/types'
import { attributesFor, fillPick, newStep, stepsContainText, toRequest } from '../../../src/components/query/steps'

describe('newStep', () => {
  it('starts an entity step blank, with no filters', () => {
    expect(newStep('entity')).toEqual({ kind: 'entity', cls: '', cls_uri: '', uri: '', alias: '', filters: [] })
  })

  it('starts a related step with Acquirium defaults left unset', () => {
    expect(newStep('related')).toEqual({
      kind: 'related', cls: '', cls_uri: '', uri: '', alias: '', frm: '', via: '', direction: '', max_depth: null, nearest: null, filters: [],
    })
  })

  it('starts a measurement step blank', () => {
    expect(newStep('measurement')).toEqual({
      kind: 'measurement', frm: '', alias: '', direction: '', max_depth: null, nearest: null, filters: [],
    })
  })

  it('starts a filter (where) step with one filter on the given attribute, since a where needs at least one', () => {
    expect(newStep('where', 'medium')).toEqual({
      kind: 'where', target: '', filters: [{ attr: 'medium', value: '', value_uri: '', exclude: false }],
    })
  })

  it('starts a refocus step with no alias', () => {
    expect(newStep('refocus')).toEqual({ kind: 'refocus', alias: '' })
  })

  it('gives every step its own filters array', () => {
    const [a, b] = [newStep('entity'), newStep('entity')]
    expect(a.kind === 'entity' && b.kind === 'entity' && a.filters !== b.filters).toBe(true)
  })
})

const PUMP: Candidate = { uri: 'urn:nawi-water-ontology#Pump', label: 'Pump', score: 0.82, source: 'Water ontology' }
const entity = (cls: string, cls_uri = ''): QueryStep => ({ ...(newStep('entity') as Extract<QueryStep, { kind: 'entity' }>), cls, cls_uri })
const related = (cls: string): QueryStep => ({ ...(newStep('related') as Extract<QueryStep, { kind: 'related' }>), cls })

const withFilter = (attrName: string, value: string): QueryStep => ({
  ...(newStep('measurement') as Extract<QueryStep, { kind: 'measurement' }>),
  filters: [{ attr: attrName, value, value_uri: '', exclude: false }],
})

describe('fillPick', () => {
  const steps: QueryStep[] = [entity('pmup'), related(' pmup '), entity('Tank'), newStep('measurement')]

  it('shows the chosen name in every entity and related step that used the failed class text, and keeps its identifier out of sight', () => {
    const filled = fillPick(steps, 'pmup', 'class', PUMP)
    expect(filled.map((s) => ('cls' in s ? [s.cls, s.cls_uri] : null))).toEqual([
      ['Pump', PUMP.uri], ['Pump', PUMP.uri], ['Tank', ''], null,
    ])
  })

  it('treats an error that does not say where the text came from as class text', () => {
    expect((fillPick(steps, 'pmup', null, PUMP)[0] as { cls: string }).cls).toBe('Pump')
  })

  it('does not change the steps it was given', () => {
    fillPick(steps, 'pmup', 'class', PUMP)
    expect('cls' in steps[0] && [steps[0].cls, steps[0].cls_uri]).toEqual(['pmup', ''])
  })

  it('returns the steps unchanged when no step used that text', () => {
    expect(fillPick(steps, 'zzz', 'class', PUMP)).toEqual(steps)
  })

  it('fills a filter value, in the filters on that attribute only', () => {
    const filled = fillPick([withFilter('type', 'pump'), withFilter('medium', 'pump')], 'pump', 'type', PUMP)
    expect(filled.map((s) => ('filters' in s ? [s.filters[0].value, s.filters[0].value_uri] : null))).toEqual([
      ['Pump', PUMP.uri], ['pump', ''],
    ])
  })

  it('leaves class text alone when the failed text was a filter value, and the other way round', () => {
    const mixed = [entity('pump'), withFilter('type', 'pump')]
    expect((fillPick(mixed, 'pump', 'type', PUMP)[0] as { cls: string }).cls).toBe('pump')
    expect((fillPick(mixed, 'pump', 'class', PUMP)[1] as { filters: { value: string }[] }).filters[0].value).toBe('pump')
  })
})

describe('stepsContainText', () => {
  it('finds the text in an entity class or a related class, ignoring surrounding spaces', () => {
    expect(stepsContainText([entity('pmp')], 'pmp', 'class')).toBe(true)
    expect(stepsContainText([entity('Tank'), related(' pmp ')], 'pmp', null)).toBe(true)
  })

  it('finds the text in a filter value only on the attribute it was typed for, like fillPick', () => {
    expect(stepsContainText([withFilter('type', 'pump')], 'pump', 'type')).toBe(true)
    expect(stepsContainText([withFilter('medium', 'pump')], 'pump', 'type')).toBe(false)
    expect(stepsContainText([entity('pump')], 'pump', 'type')).toBe(false)
  })

  it('does not find text that no step holds', () => {
    expect(stepsContainText([entity('Tank'), withFilter('type', 'pump'), newStep('refocus')], 'pmp', 'class')).toBe(false)
    expect(stepsContainText([], 'pmp', 'class')).toBe(false)
  })
})

describe('attributesFor', () => {
  it('offers equipment steps entity attributes, measurement steps data attributes, and a where step all of them', () => {
    const attributes: QueryAttribute[] = [
      { name: 'medium', roles: ['data', 'entity'], doc: '' },
      { name: 'process', roles: ['entity'], doc: '' },
      { name: 'unit', roles: ['data'], doc: '' },
    ]
    const names = (kind: StepKind) => attributesFor(kind, attributes).map((attribute) => attribute.name)
    expect(names('entity')).toEqual(['medium', 'process'])
    expect(names('related')).toEqual(['medium', 'process'])
    expect(names('measurement')).toEqual(['medium', 'unit'])
    expect(names('where')).toEqual(['medium', 'process', 'unit'])
  })
})

describe('toRequest', () => {
  it('sends the chosen identifier as the class, and not the field that held it', () => {
    const [sent] = toRequest([entity('Pump', PUMP.uri)]) as Record<string, unknown>[]
    expect(sent).toMatchObject({ kind: 'entity', cls: PUMP.uri })
    expect(sent).not.toHaveProperty('cls_uri')
  })

  it('sends the typed text when nothing was chosen', () => {
    const sent = toRequest([entity('tank'), related('pipe')]) as { cls: string }[]
    expect(sent.map((s) => s.cls)).toEqual(['tank', 'pipe'])
  })

  it('leaves other steps as they are', () => {
    const steps = [newStep('measurement'), newStep('refocus')]
    expect(toRequest(steps)).toEqual(steps)
  })

  it('sends a picked filter value as its identifier, and not the field that held it', () => {
    const step = { ...withFilter('type', 'Pump'), } as Extract<QueryStep, { kind: 'measurement' }>
    step.filters[0].value_uri = PUMP.uri
    const [sent] = toRequest([step]) as { filters: Record<string, unknown>[] }[]
    expect(sent.filters[0]).toEqual({ attr: 'type', value: PUMP.uri, exclude: false })
  })

  it('sends typed filter values as typed', () => {
    const [sent] = toRequest([withFilter('medium', 'brine')]) as { filters: Record<string, unknown>[] }[]
    expect(sent.filters[0]).toEqual({ attr: 'medium', value: 'brine', exclude: false })
  })
})
