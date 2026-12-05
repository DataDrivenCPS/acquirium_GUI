import type { QueryResult } from '../../api/types'

// TODO (settings): let the user turn this on in the UI. Identifiers (URIs) are shown only when it is true.
export const SHOW_IDENTIFIERS = false

// The readable end of an identifier, e.g. 'wbs:co2-addition' -> 'co2-addition'
export function shortName(identifier: string): string {
  return identifier.split(/[#/:]/).pop() || identifier
}

// A column of node identifiers (an alias, like 'm') is told apart from its attribute columns ('m.label') by
// the others: 'm.label' is an attribute because the table has an 'm' column it is named after. An alias the
// user typed can itself contain a dot ('pump.v2'), so a dot alone does not make a column an attribute.
const isAliasColumn = (column: string, columns: string[]) => !columns.some((other) => column.startsWith(`${other}.`))

// Acquirium names an alias left blank after its class, which is an identifier when the class was picked from the closest
// matches ('s223:Pump'). A stream column ('s223:Pump_data__flow') is not one: its two underscores mark the stream's label.
const isIdentifier = (column: string) => /^[A-Za-z][\w+.-]*:\S+$/.test(column) && !column.includes('__')

type Cell = string | null
export type Table = { columns: string[]; rows: Cell[][] }

// The table to show. Unless identifiers are wanted, each alias column and its '<alias>.label' column become
// one column of names (a node with no label shows the readable end of its identifier), at the alias's place.
export function displayTable({ columns, rows }: Pick<QueryResult, 'columns' | 'rows'>, showIdentifiers = SHOW_IDENTIFIERS): Table {
  if (showIdentifiers) return { columns, rows }
  const labelOf = (column: string) => columns.indexOf(`${column}.label`)
  const shown = columns.map((column, index) => ({ column, index })).filter(({ column }) => {
    const isLabelOfAnAlias = column.endsWith('.label') && columns.includes(column.slice(0, -'.label'.length))
    return !isLabelOfAnAlias
  })
  return {
    columns: shown.map(({ column }) => (isIdentifier(column) ? shortName(column) : column)), // Fixes: headers showed 's223:Pump'
    rows: rows.map((row) =>
      shown.map(({ column, index }) => {
        if (!isAliasColumn(column, columns)) return row[index]
        const label = labelOf(column) >= 0 ? row[labelOf(column)] : null
        return label ?? (row[index] === null ? null : shortName(row[index]))
      }),
    ),
  }
}

// Capitalizes the first letter of each word, leaving the other letters alone so acronyms stay ('RO feed' -> 'RO Feed')
const titleCase = (text: string) => text.replace(/(^|[\s(])([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())

// Between the entity and the stream in a wide column name: 'Pump 1 | intake in flow rate'
export const ENTITY_SEPARATOR = ' | '

// A stream's name for display. Acquirium names it '<node>__<label>' ('s223:Pump_data__intake in flow rate'): the
// node part is dropped, and a label that says where and what reads 'Intake In (Flow Rate)'. 'in'/'out' stays, so a
// stream going in and one coming out of the same thing differ. Anything else is only capitalized.
// An entity in front ('Pump 1 | ...') is kept exactly as named, and ' [unit: M3-PER-HR]' becomes ' [M3-PER-HR]'.
export function readableStream(name: string): string {
  const unit = /\s\[unit: ([^\]]+)\]/.exec(name)
  if (unit) return `${readableStream(name.replace(unit[0], ''))} [${unit[1]}]`
  const bar = name.indexOf(ENTITY_SEPARATOR)
  if (bar >= 0) return `${name.slice(0, bar)}${ENTITY_SEPARATOR}${readableStream(name.slice(bar + ENTITY_SEPARATOR.length))}`
  const own = name.includes('__') ? name.slice(name.indexOf('__') + 2) : name
  const match = /^(.+?) (in|out) (.+)$/.exec(own)
  return titleCase(match ? `${match[1]} ${match[2]} (${match[3]})` : own)
}

// The columns of the narrow and grouped readings tables, in plain words
const FIXED_HEADERS: Record<string, string> = {
  time: 'Time (UTC)', // Fixes: readings times are UTC, but read as local beside the Streams window's local times
  data_alias: 'Stream',
  property_id: 'Stream Identifier',
  value_numeric: 'Value',
  value_text: 'Text Value',
  unit: 'Unit',
  count: 'Count',
}

// Readable headers for a readings table: the fixed columns get plain words ('time' -> 'Time (UTC)'), a summary column
// 'mean(value)' becomes 'Mean Value', and each stream column is shortened (see readableStream). If two streams
// still shorten to the same text (the same label under two different nodes), those keep their whole names.
export function readableHeaders(columns: string[]): string[] {
  const summary = (column: string) => /^(\w+)\(value\)$/.exec(column)
  // Fixes: an entity column named after a picked class ('s223:Pump') went through readableStream and read 'S223:Pump'
  const readable = (column: string) => (isIdentifier(column) ? shortName(column) : readableStream(column))
  const short = columns.map((column) => FIXED_HEADERS[column] ?? (summary(column) ? titleCase(`${summary(column)![1]} value`) : readable(column)))
  return columns.map((column, index) => (short.filter((other) => other === short[index]).length > 1 ? column : short[index]))
}

// The narrow layout has a text value column for readings that are not numbers (a status such as "on"). When every
// reading is a number it is empty, so it is left out; it comes back as soon as one reading has text.
export function withoutEmptyTextValues(columns: string[], rows: (string | null)[][]): { columns: string[]; rows: (string | null)[][] } {
  const at = columns.indexOf('value_text')
  if (at < 0 || rows.some((row) => row[at] !== null && row[at] !== '')) return { columns, rows }
  const keep = (_: unknown, index: number) => index !== at
  return { columns: columns.filter(keep), rows: rows.map((row) => row.filter(keep)) }
}
