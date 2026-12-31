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
  // What a site profile adds (see backend/acquirium_gui/site.py); missing without one. label is then the profile's
  // name for the stream, and model_label the one of the plant model.
  model_label?: string | null
  signal?: string | null // its name in the control system, e.g. 'UF-Feed Pressure (psi)'
  aliases?: string[] // every name it has had there
  unit_name?: string | null // its unit as the control system writes it, e.g. 'GPM'
  location?: string | null // the id of its place (Site.locations)
  number?: number | null // which unit of that place: 1 for BAF 1
  parameter?: string | null // the id of what it measures (Site.parameters)
  lab?: boolean // results of lab samples, not a sensor
  hidden?: boolean // left out of the picker of the Plant trends page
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
// newest is the state of the newest reading and until its time (ISO 8601).
export type SeriesStates = { names: string[]; spans: [first: number, last: number, share: number][][]; newest: string; until: string }

// The history of one stream, as the backend summarizes it: the start of each bucket of time that has numbers
// (ISO 8601, in order) and the mean of them; a bucket with no number is left out. states is about its text
// readings, and null for a stream that has none in the stretch of time.
// Asked with { spread: true }, it also has the lowest and the highest reading of each of those buckets and, for a
// stream of lab results, each result (null for a sensor). shared names the analyzer the values are from, for a place
// that shares one with others: from `since` on, only what it read while it was on this place.
export type Series = { point: string; times: string[]; values: number[]; states: SeriesStates | null; lows?: number[]; highs?: number[]; samples?: LabSample[] | null; shared?: { label: string | null; since: string } | null }

// One lab result. below: it is under what the lab can detect, and value is that limit
export type LabSample = { time: string; value: number; below: boolean }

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

// ---------- the Plant trends page ----------

export type SiteLocation = { id: string; label: string }
export type SiteParameter = { id: string; label: string; group: string; detail: boolean } // detail: single valves and pumps
// A ready-made selection: these parameters at these places (none for all), over a stretch of time where it has one
export type SiteView = { label: string; pick: { parameter: string; locations: string[] }[]; from: string | null; to: string | null }
// GET /api/site: what to know about the plant. name is '' without a site profile; the places and the parameters then
// come from the plant model.
export type Site = {
  name: string
  timezone: string | null // the zone to show times in; null for this computer's
  clock: string // what to call that clock
  locations: SiteLocation[] // in the order the water passes them
  parameters: SiteParameter[]
  views: SiteView[]
  opening: { from: string; to: string } | null
  events: boolean // whether the profile has alarm rules or notes
  lab: boolean // whether it has lab results
  overview: boolean // whether it says what belongs on the overview of the plant
  filters: string | null // the name of the page of the filter runs; null without filters in the profile
  configuration: boolean // whether it says which parts can be in use, and what the settings are
}

// POST /api/configuration: how the plant was run between start and end.
// One change, or several that followed each other closely: what each part or setting was before and after ('all 4',
// '1, 3', 'off', '5 GPM'), and the operator notes from around then. time and until are its first and last moment.
export type ConfigurationChange = {
  id: string
  time: string
  until: string
  items: { label: string; kind: 'part' | 'setting'; from: string; to: string; points: string[] }[]
  notes: OperatorNote[]
}
// parts: the rows of each part of the plant with the stretches of time each unit was in use, and the level it ran at
// where it has one; gaps: when nothing was recorded
export type ConfigurationResponse = {
  start: string
  end: string
  parts: { label: string; rows: { label: string; point: string; spans: { start: string; end: string; text: string | null }[] }[] }[]
  gaps: { start: string; end: string }[]
  changes: ConfigurationChange[] // oldest first
}

// POST /api/filters/runs: how each filter did from one backwash to the next.
// One thing measured before and after the filters during a run: [in, out] by the lab and by the sensors, null where
// nothing was measured. grams is how much of it the filter was given in all.
export type FilterWater = { label: string; unit: string | null; lab: [number | null, number | null]; sensor: [number | null, number | null]; grams: number | null }
// One run. hours and volume count only the time with water flowing. flows and valves are the usual flow and valve
// opening (%) at the beginning and at the end of it, and change_percent how much more (below 0: less) flow each percent
// of opening gave at the end. curve has [hours since the backwash, flow, valve opening]. whole says whether a backwash
// began and ended it; also has the other states the filter was in, such as standby, and for how many hours.
export type FilterRun = {
  start: string
  end: string
  hours: number
  volume: number | null
  flow: number
  flows: [number | null, number | null]
  valves: [number | null, number | null]
  change_percent: number | null
  curve: [hour: number, flow: number | null, valve: number | null][]
  water: FilterWater[]
  whole: [boolean, boolean]
  also: { state: string; hours: number }[]
}
// points: the streams of the filter to plot: its state, its flow and, where it has one, its valve
export type FilterUnit = { label: string; points: string[]; runs: FilterRun[] }
export type FilterRunsResponse = {
  flow_unit: string | null
  volume_unit: string | null
  area: number | null // of one filter, in area_unit
  area_unit: string
  clogged_percent: number // a run that lost more permeability than this ended clogged
  units: FilterUnit[]
}

export type Severity = 'alarm' | 'warning' | 'info'
export type OperatorNote = { time: string; text: string }
// One time an alarm rule was on, or nothing was recorded. notes: what operators wrote around it (match: it is about
// this kind of event); related: other events that were on when it started
export type PlantEvent = {
  id: string
  rule: string
  label: string
  severity: Severity
  start: string
  end: string
  detail: string // what the signals read, or the reason given for a shutdown
  why: string // what it means
  related: string[]
  notes: (OperatorNote & { match: boolean })[]
}
// The plant at one moment (POST /api/overview, with { at } or null for the newest reading): each part of it, in the
// order of the site profile, with what it was doing and what it measured. at is the time of the newest reading up to
// the moment asked for, and null when there is none.
// longer says that a state can have begun before since: its beginning was not found. late says that a value had
// stopped arriving, and still that it read exactly the same all day. curve has the means of the day before.
// days_old: how many whole days ago the moment was.
export type OverviewState = { point: string; label: string | null; unit: string | null; state: string | null; since: string | null; longer: boolean }
export type OverviewValue = {
  point: string
  label: string | null
  unit: string | null
  value: number | null
  time: string | null
  late: boolean
  still: boolean
  curve: [time: string, mean: number][]
}
export type OverviewEvent = PlantEvent & { on: boolean }
export type OverviewResponse = { at: string | null; parts: { label: string; states: OverviewState[]; values: OverviewValue[] }[]; events: OverviewEvent[]; days: number; days_old: number }

// POST /api/events answers this for { start, end }
export type EventsResponse = { events: PlantEvent[]; notes: OperatorNote[] }

type Level = number | string | null
// POST /api/events/context for { rule, start, end }: what the signals that matter read around the event
export type ContextSignal = { point: string; label: string; unit: string | null; before: Level; during: Level; after: Level }
export type ContextResponse = { signals: ContextSignal[] }

// One lab result beside the sensor of the same place. held: the sensor read exactly the same all that time, so it
// was not measuring
export type LabVerdict = 'ok' | 'off' | 'held' | 'no reading' | 'below detection'
export type LabCheckRow = {
  location: string
  parameter: string
  lab_point: string
  lab_label: string
  sensor_point: string
  sensor_label: string
  time: string
  lab: number
  below: boolean
  sensor: number | null
  off_percent: number | null // how far the sensor was above the lab, or under it below 0
  verdict: LabVerdict
}
// POST /api/lab/check for { start, end }
export type LabCheckResponse = { tolerance_percent: number; window_minutes: number; rows: LabCheckRow[] }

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
