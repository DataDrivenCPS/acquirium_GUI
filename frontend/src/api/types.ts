// Shapes of the JSON the backend sends back. Keep these in sync with backend/acquirium_gui/server.py.

// GET /api/server-health
export type Health = { ok: boolean }

// One of Acquirium's two text-matching (embedding) indexes
export type EmbeddingIndex = {
  state: 'idle' | 'building' | 'ready' | 'error'
  concepts: number
  surfaces: number
  error: string | null
}

// GET /api/embedding-status
export type EmbeddingStatus = {
  semantic: boolean // false when Acquirium runs exact-only (no fuzzy matching)
  graph: EmbeddingIndex // index over the plant graph
  qudt: EmbeddingIndex // index over units (QUDT)
}

// GET /api/graph-status
export type GraphStatus = {
  source_version: number // goes up every time the graph data changes
  published_version: number // the data version the query cache was last built from
  is_current: boolean
  rebuild_in_progress: boolean
}

// GET /api/runtime-info
export type RuntimeInfo = {
  config: string | null // null means no config file: Acquirium's built-in defaults
  acquirium_address: string
  mode: 'managed' | 'attached' // managed: the backend started Acquirium; attached: it joined a running one (--address)
}

// Where a response's rows came from: Acquirium itself, or made-up sample rows the
// backend sends while Acquirium has no live data (the page flags those)
export type Source = 'live' | 'sample'

// One stream (measurement property) with its newest reading
export type Stream = {
  point: string // short URI, e.g. 'ns1:cpu_percent'
  label: string | null
  quantity_kind: string | null // e.g. 'quantitykind:Pressure'
  unit: string | null // e.g. 'unit:BAR'
  data_source: string | null // origin tag, e.g. 'SCADA' or 'Lab'
  substance: string | null // what is measured in the water, e.g. 'watr:Constituent-OrganicCarbon'
  described: boolean // false for a raw channel: a stream that is stored but that the plant model says nothing about
  property_type: string | null // the class of its property in the plant model, e.g. 's223:EnumeratedObservableProperty'; null for a raw channel
  host: string | null // what the stream sits on, e.g. 'ns1:feed-pump'; null when the plant model does not place it
  host_label: string | null // e.g. 'UF feed pump'
  host_type: string | null // e.g. 'watr:Pump'
  processes: string[] // the treatment steps of the host, or the nearest ones upstream of it, e.g. ['watr:Process-Ozonation']
  flow_position: number | null // how many units from the plant inlet the stream sits; null when the plant's flow does not reach it
  latest_time: string | null // ISO 8601 time of the newest reading; null when there is none yet
  latest_value: number | string | null
}

// GET /api/streams; with ?readings=false the backend skips the newest readings (latest_time and latest_value are
// null for every stream) and answers much sooner (see useStreams)
export type StreamsResponse = { source: Source; streams: Stream[] }

// The ranges the plot of the Streams page offers by name: this far back from the newest reading
export type SeriesRange = 'day' | 'week' | 'month' | 'year'

// The text readings of one stream, as the backend summarizes them. names has the states the stream goes through
// (the texts it reads, like OFF and ON) in alphabetical order, and spans has for each of them runs of buckets with
// the share of their time the stream is in that state. A run is [first, last, share]: bucket numbers counted from
// the start of the answer in steps of every_seconds, ends included, and a share from just above 0 to 1. A valve
// that is ON for one minute of a 5-minute bucket has 0.2 of that bucket as ON and 0.8 as OFF.
// newest is the state of the newest reading and until its time (ISO 8601). cut is null or, for a stream that
// changes too often to read all of it, the time before which its states are not known.
export type SeriesStates = { names: string[]; spans: [first: number, last: number, share: number][][]; newest: string; until: string; cut: string | null }

// The history of one stream, as the backend summarizes it: the start of each bucket of time that has numbers
// (ISO 8601, in order) and the mean of them; a bucket with no number is left out. states is about its text
// readings, and null for a stream that has none in the stretch of time.
export type Series = { point: string; times: string[]; values: number[]; states: SeriesStates | null }

// POST /api/streams/series answers this for { points, range } or { points, start, end }: one line per stream, all
// over the same stretch of time (start to end; for a named range, end is the newest reading any of them has), in
// buckets of every_seconds, a size the backend picks so that there are about 300 of them
export type SeriesResponse = {
  start: string
  end: string
  every_seconds: number
  aggregate: 'mean'
  series: Series[]
}

// One piece of equipment in the plant model
export type GraphNode = {
  id: string
  label: string
  class: string | null // null when no class
}

// A connection from one piece of equipment to another
export type GraphEdge = {
  source: string
  target: string
}

// POST /api/graph answers this for { steps }
export type GraphResponse = { source: Source; nodes: GraphNode[]; edges: GraphEdge[]}

// One driver: a process that feeds data into Acquirium
export type Driver = {
  name: string
  spec: string // Python import path of the driver class
  interval: number // seconds between polls
  started_at: string // ISO 8601
  status: string // 'running', 'stopped', or 'failed: <reason>'
}

// GET /api/drivers
export type DriversResponse = { source: Source; drivers: Driver[] }

// GET /api/query/attributes returns a list of these: what query steps can filter on
export type QueryAttribute = {
  name: string // e.g. 'medium'
  roles: ('entity' | 'data')[] // which kind of node it applies to: entities, measurements (data), or both
  doc: string // one-line description
}

// ---------- query builder ----------
// Each step becomes one call on Acquirium's query, e.g. .entity('Pump', alias='p').
// Blank text means "not set"; the backend then uses Acquirium's default.

export type Direction = 'upstream' | 'downstream'

// One attribute filter, e.g. medium = 'brine'. exclude flips it to "medium is NOT brine".
// value is what the user sees; value_uri is the identifier of the node they picked from the closest
// matches ('' when they typed the text themselves), sent instead of value and never shown.
export type Filter = { attr: string; value: string; value_uri: string; exclude: boolean }

// cls is what the user sees in the Class box; cls_uri is the identifier of the node they picked from the
// closest matches ('' when they typed the text themselves). Only cls_uri's identifier is sent, never shown.
export type EntityStep = { kind: 'entity'; cls: string; cls_uri: string; uri: string; alias: string; filters: Filter[] }
export type RelatedStep = {
  kind: 'related'
  cls: string
  cls_uri: string
  uri: string
  alias: string
  frm: string // alias to start from; blank = the previous step's node
  via: string // predicate to follow; blank = any
  direction: Direction | ''
  max_depth: number | null
  nearest: boolean | null // null = Acquirium's default
  filters: Filter[]
}
export type MeasurementStep = {
  kind: 'measurement'
  frm: string
  alias: string
  direction: Direction | ''
  max_depth: number | null
  nearest: boolean | null
  filters: Filter[]
}
export type WhereStep = { kind: 'where'; target: string; filters: Filter[] }
export type IncludeStep = { kind: 'include'; names: string[]; of: string; required: boolean }
export type RefocusStep = { kind: 'refocus'; alias: string } // point the query at an existing alias

// A union type: a step is exactly one of these, and its `kind` says which
export type QueryStep = EntityStep | RelatedStep | MeasurementStep | WhereStep | IncludeStep | RefocusStep
export type StepKind = QueryStep['kind'] // 'entity' | 'related' | ...

// One node that typed text could mean. score runs 0 to 1.
export type Candidate = { uri: string; label: string; score: number; source: string | null } // source: the ontology it comes from, in plain words

// POST /api/query/python answers this for { steps }
export type PythonResponse = { python: string }

// POST /api/query/run answers this for { steps }
export type QueryResult = {
  source: Source
  columns: string[]
  rows: (string | null)[][]
  total_rows: number // rows matched; only the first results.max_rows (a setting, 1000 by default) are sent
  truncated: boolean
}

// ---------- result options ----------
// How a run is shaped. Sent as `options` next to `steps` (only when they differ from the defaults).

// metadata: which nodes and streams matched. readings: the timeseries values of the matched streams.
export type ResultView = 'metadata' | 'readings'
export type Aggregate = 'count' | 'mean' | 'min' | 'max' | 'sum' | 'first' | 'last'

// group_by is one column name here ('' = no grouping); the backend takes a list
export type ResultOptions = {
  view: ResultView
  limit: number | null // readings only: most readings per stream. null = the backend's default (100)
  order: 'asc' | 'desc' // readings only; desc = newest first
  shape: 'wide' | 'narrow' // readings only; wide = one column per stream
  group_by: string // readings only
  aggregate: Aggregate // used only when group_by is set
}

// ---------- settings ----------
// The values behind the Settings window, grouped the way the window groups them (GET/PUT /settings).
export type Settings = {
  resolution: { min_score: number; margin: number; candidate_count: number }
  results: { max_rows: number }
  refresh: { seconds: number } // how long the page waits between two updates of its live data
}
export type SettingsRange = { min: number; max: number }
// What GET /settings answers: the values in force, the defaults to reset to, and the range each value accepts
export type SettingsPayload = {
  values: Settings
  defaults: Settings
  limits: { [Group in keyof Settings]: { [Name in keyof Settings[Group]]: SettingsRange } }
}
