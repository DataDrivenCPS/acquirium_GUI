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
