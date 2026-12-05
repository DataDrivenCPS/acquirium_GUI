import { useEffect, useRef, useState } from 'react'
import { ApiError, postJson } from '../../api/http'
import type { Candidate, QueryResult, QueryStep, ResultOptions } from '../../api/types'
import { DEFAULT_OPTIONS, READINGS_OPTIONS, toOptionsRequest } from './options'
import PythonWindow from './PythonWindow'
import QueryBuilderWindow, { type RunError } from './QueryBuilderWindow'
import QueryResultsWindow from './QueryResultsWindow'
import { fillPick, stepsContainText, toRequest } from './steps'
import GraphWindow from '../graph/GraphWindow'

// The four query windows: Graph, Query builder, Python and Query results. This component owns the steps and the
// result options, and runs them.
// - Run sends the steps to POST /api/query/run, and the results window shows the metadata (what matched). View
//   readings runs them again for the matched streams' values, which the aggregation panel shapes (Apply).
//   Nothing else sends a run, except picking a closest match, which carries on with the run.
// - Streams picked in the Streams window are the other source of results (POST /api/query/streams). Run takes the
//   results back to the builder's query; the steps are kept either way, and clearing the picks clears their results.
// - The Graph window draws the steps of the last Run; the Python window shows the current steps as a script.
function QueryWorkspace({ streams }: { streams: string[] }) {
  const [steps, setSteps] = useState<QueryStep[]>([])
  const [options, setOptions] = useState<ResultOptions>(DEFAULT_OPTIONS) // what the user has chosen, run or not; its view is metadata or readings
  const [result, setResult] = useState<QueryResult | null>(null) // the last run, if it succeeded
  const [ran, setRan] = useState<ResultOptions>(DEFAULT_OPTIONS) // the options that last run used, which say how to show its table
  const [error, setError] = useState<RunError | null>(null)
  const [running, setRunning] = useState(false)
  const [source, setSource] = useState<'builder' | 'streams'>('builder') // whose results the window shows
  const [resultsError, setResultsError] = useState<string | null>(null) // why a run started from the results window (or the picks) failed
  const latest = useRef(0) // the newest request; an answer to an older one (picks change faster than the backend answers) is dropped
  const hasMeasurements = steps.some((step) => step.kind === 'measurement') // only measurements have readings
  const [graphSteps, setGraphSteps] = useState<QueryStep[] | null>(null) // the steps of the last Run, for the graph window; null before any Run


  // Runs `toRun` with `used` options (a pick runs the steps it has just changed, which state does not hold yet).
  // `shownIn` is the window the user acted in, which shows a failure.
  async function run(toRun: QueryStep[], used: ResultOptions = options, shownIn: 'builder' | 'results' = 'builder') {
    setGraphSteps(toRun)
    await send('builder', '/api/query/run', { steps: toRequest(toRun), options: toOptionsRequest(used) }, used, shownIn)
  }

  // Shows the picked streams, with `used` options
  async function runStreams(points: string[], used: ResultOptions = options) {
    await send('streams', '/api/query/streams', { points, options: toOptionsRequest(used) }, used, 'results')
  }

  async function send(from: 'builder' | 'streams', url: string, body: unknown, used: ResultOptions, shownIn: 'builder' | 'results') {
    const request = ++latest.current
    setSource(from)
    setRunning(true)
    try {
      const answer = await postJson<QueryResult>(url, body)
      if (request !== latest.current) return
      setResult(answer)
      setRan(used)
      setError(null)
      setResultsError(null)
    } catch (caught) {
      if (request !== latest.current) return
      setResult(null) // a failed run must not leave the previous query's table up, as if it answered this one
      const failure = caught as Error
      const { candidates, text, field } = failure instanceof ApiError ? failure : { candidates: [], text: null, field: null }
      // Fixes: every failed run of the steps showed in the builder, so a bad Apply showed far from its options.
      // Unmatched text still goes to the builder, where its pick list is.
      if (shownIn === 'results' && text === null) {
        setResultsError(failure.message)
        setError(null)
      } else {
        setError({ message: failure.message, candidates, text, field })
        setResultsError(null)
      }
    } finally {
      if (request === latest.current) setRunning(false)
    }
  }

  // Show the streams whenever the picks change (the same points in a new array do not count). Their results
  // are asked for with the options as they are, so picking more streams while in the readings view stays in it.
  const picked = streams.join('\n')
  useEffect(() => {
    if (picked !== '') void runStreams(picked.split('\n'))
    // Fixes: taking off the last pick left a table of streams no longer picked; show an empty metadata view instead
    else if (source === 'streams') {
      latest.current++ // drops an answer still on its way
      setSource('builder')
      setRunning(false)
      setResultsError(null)
      setOptions(DEFAULT_OPTIONS)
      setRan(DEFAULT_OPTIONS)
      setResult(null)
    }
    // only a change of picks should ask again, not a change of options
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked])

  // Runs whatever the results window is showing again, with the given options
  function rerun(used: ResultOptions) {
    void (source === 'streams' ? runStreams(streams, used) : run(steps, used, 'results'))
  }

  // Editing the steps while readings are showing makes those readings stale, so go back to an empty metadata view.
  // A run error stays only while some step still holds its text where it was typed (an error with no text cannot
  // be traced to a step, so removing any step drops it).
  function editSteps(next: QueryStep[]) {
    setSteps(next)
    // Removing a step updates the graph at once (adding or editing waits for Run, since half-typed steps are often incomplete)
    if (graphSteps !== null && next.length < steps.length) {
      setGraphSteps(next.length === 0 ? null : next)
    }
    // Fixes: the text was only looked for when a step was removed, so editing it away left a stale pick list
    if (error && (error.text === null ? next.length < steps.length : !stepsContainText(next, error.text, error.field))) setError(null)
    if (source === 'builder' && options.view === 'readings') {
      setOptions(DEFAULT_OPTIONS)
      setRan(DEFAULT_OPTIONS)
      setResult(null)
    }
  }

  function viewReadings() {
    setOptions(READINGS_OPTIONS)
    rerun(READINGS_OPTIONS)
  }

  function backToMetadata() {
    setOptions(DEFAULT_OPTIONS)
    rerun(DEFAULT_OPTIONS)
  }

  // The user chose which node their unmatched text meant: show its name there and carry on with the run
  function pick({ text, field }: RunError, picked: Candidate) {
    const filled = fillPick(steps, text ?? '', field, picked)
    setSteps(filled)
    setError(null)
    void run(filled)
  }

  return (
    // <>...</> adds no element, so each window is placed directly in the operator grid
    <>
      <GraphWindow steps={graphSteps} />
      <QueryBuilderWindow steps={steps} onChange={editSteps} onRun={() => void run(steps)} running={running} error={error} onPick={pick} />
      <PythonWindow steps={steps} />
      <QueryResultsWindow
        result={result}
        ran={ran}
        options={options}
        onOptionsChange={setOptions}
        onApply={() => rerun(options)}
        canApply={!running}
        onViewReadings={viewReadings}
        canViewReadings={(source === 'streams' || hasMeasurements) && !running}
        onBackToMetadata={backToMetadata}
        label={source === 'streams' ? `${streams.length} ${streams.length === 1 ? 'stream' : 'streams'} selected` : null}
        error={resultsError}
        
      />
    </>
  )
}

export default QueryWorkspace
