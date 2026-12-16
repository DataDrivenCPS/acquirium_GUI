import { describe, expect, it } from 'vitest'
import type { Stream } from '../../../src/api/types'
import { alongTheFlow } from '../../../src/components/streams/order'
import { CPU, PUMP_STATE } from '../../support/fixtures'

const at = (label: string, flow_position: number | null): Stream => ({ ...PUMP_STATE, point: `plant:${label}`, label, flow_position })

describe('alongTheFlow', () => {
  it('puts the streams in the order the water passes them', () => {
    const streams = [at('effluent', 35), at('inlet', 3), at('after ozone', 5)]
    expect(alongTheFlow(streams).map((stream) => stream.label)).toEqual(['inlet', 'after ozone', 'effluent'])
  })

  it('keeps streams at the same place in the order they came, and puts last the ones the flow does not reach', () => {
    const streams = [at('raw a', null), at('column 2', 7), at('column 1', 7), at('inlet', 0), at('raw b', null)]
    expect(alongTheFlow(streams).map((stream) => stream.label)).toEqual(['inlet', 'column 2', 'column 1', 'raw a', 'raw b'])
  })

  it('leaves the list it was given as it was, and takes a stream with no position from an older backend as unplaced', () => {
    const { flow_position: _, ...older } = CPU
    const streams = [older as Stream, at('inlet', 0)]
    expect(alongTheFlow(streams).map((stream) => stream.label)).toEqual(['inlet', 'CPU usage'])
    expect(streams.map((stream) => stream.label)).toEqual(['CPU usage', 'inlet'])
  })
})
