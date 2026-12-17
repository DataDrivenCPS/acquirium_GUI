import type { SeriesResponse, Stream } from '../../api/types'
import { unitName } from '../../format'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import { useRefreshMs } from '../../hooks/usePolledJson'
import Window from '../layout/Window'
import { placeOf } from '../plot/place'
import type { KeptGauge } from './dashboards'
import Gauge from './Gauge'
import { gaugeScale, type Limits, scaleWith } from './gauge'
import '../plot/Plot.css'

type GaugeWindowProps = {
  gauges: KeptGauge[] // the gauges of the dashboard, in order
  streams: Stream[] // the list of streams, where each gauge finds the name and the newest reading of its stream
  pending: boolean // whether the newest readings are still being read
  onRemove: (point: string) => void // take the gauge of this stream off
  onLimits: (point: string, limits: Limits) => void // set the limits of the gauge of this stream
}

// The gauges of a dashboard, in one block: one per stream that was added as a gauge, on its newest reading. The
// reading comes with the list of streams, which the page asks for again at the Refresh Rate setting (a stream of
// text that the list has no value for shows the state its history ends in).
// A dial runs between its limits where they were set. An end that was not set is where the stream has been: the
// lowest or the highest of its values over the last week, which the backend sends as one mean per bucket (the same
// answer the charts are drawn from). That is asked again at the refresh rate too, so those ends follow the readings.
function GaugeWindow({ gauges, streams, pending, onRemove, onLimits }: GaugeWindowProps) {
  const refreshMs = useRefreshMs()
  // Each gauge with its stream, or with undefined when the stream is no longer in the list
  const shown = gauges.map((gauge) => ({ gauge, stream: streams.find((stream) => stream.point === gauge.point) }))
  // Sorted, so the same gauges in another order ask nothing new (as in PlotWindow)
  const points = shown.flatMap(({ gauge, stream }) => (stream ? gauge.point : [])).sort()
  const result = useDebouncedPost<SeriesResponse>('/api/streams/series', points.length > 0 ? { points, range: 'week' } : null, 300, refreshMs)
  const answer = result.state === 'ok' ? result.data : null

  return (
    <Window title="Gauges" area="plot">
      <p className="muted gauges-note">
        Each gauge shows the newest reading of its stream. Without limits of its own, a dial runs from the lowest to the highest value of the last week.
      </p>
      {result.state === 'error' && <p className="text-error">{result.message}</p>}
      <div className="gauges">
        {shown.map(({ gauge, stream }) => {
          if (!stream) {
            return <Gauge key={gauge.point} title={gauge.point} detail="Not in the list of streams any more" unit="" value={null} time={null} scale={null} pending={false} onRemove={() => onRemove(gauge.point)} />
          }
          const name = stream.label ?? stream.point
          const line = answer?.series.find((one) => one.point === stream.point)
          // The list of streams has no newest value for some streams of text. The history then says which
          // state the stream was last read in, and when.
          const listed = stream.latest_value
          const newest = listed ?? line?.states?.newest ?? null
          const time = listed === null && line?.states ? line.states.until : stream.latest_time
          // where the stream has been; not known until the answer is in
          const been = line ? gaugeScale(line.values, typeof newest === 'number' ? newest : null) : null
          const limits: Limits = { low: gauge.low, high: gauge.high }
          return (
            <Gauge
              key={gauge.point}
              title={name}
              detail={placeOf(stream, name)}
              unit={stream.unit === null ? '' : unitName(stream.unit)}
              value={newest}
              time={time}
              scale={scaleWith(been, limits)}
              pending={pending}
              limits={limits}
              onLimits={(next) => onLimits(gauge.point, next)}
              onRemove={() => onRemove(gauge.point)}
            />
          )
        })}
      </div>
    </Window>
  )
}

export default GaugeWindow
