type SparklineProps = {
  curve: [time: string, value: number][]
  label: string // what the curve is of, for a screen reader
}

const [WIDTH, HEIGHT, ROOM] = [72, 18, 2] // in pixels; the room keeps the line off the edges

// A small curve without axes: only whether a value went up, down or nowhere. It is drawn over its own lowest and
// highest value, so two curves beside each other cannot be compared; the plot is for that.
function Sparkline({ curve, label }: SparklineProps) {
  if (curve.length < 2) return <span className="sparkline" />
  const times = curve.map(([time]) => Date.parse(time))
  const values = curve.map(([, value]) => value)
  const [first, last] = [times[0], times[times.length - 1]]
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const x = (time: number) => ROOM + ((time - first) / (last - first)) * (WIDTH - 2 * ROOM)
  const y = (value: number) => (high === low ? HEIGHT / 2 : ROOM + ((high - value) / (high - low)) * (HEIGHT - 2 * ROOM))
  const points = curve.map((_, index) => `${x(times[index]).toFixed(1)},${y(values[index]).toFixed(1)}`)
  return (
    <svg className="sparkline" width={WIDTH} height={HEIGHT} role="img" aria-label={label}>
      <polyline points={points.join(' ')} />
      <circle cx={x(last)} cy={y(values[values.length - 1])} r={2} />
    </svg>
  )
}

export default Sparkline
