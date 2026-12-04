// The pages of the documentation, in three sections. The tutorials are written for this website (their text is in
// content/tutorials/). The other sections list Acquirium's own documentation (the docs/ folder of the Acquirium
// repository) by the titles it has there. Path is where a page lives under docs/ or content/. The sections follow the usual split of
// documentation: learn by doing, understand, and look things up.
export type DocPage = { title: string; path: string }
export type DocSection = { id: string; title: string; description: string; pages: DocPage[] }

export const DOC_SECTIONS: DocSection[] = [
  {
    id: 'tutorials',
    title: 'Tutorials',
    description: 'Learn to use this website, step by step.',
    pages: [
      { title: 'Getting around the GUI', path: 'tutorials/getting-around.md' },
      { title: 'Find a stream and look at its readings', path: 'tutorials/find-a-stream.md' },
      { title: 'Build your first query', path: 'tutorials/first-query.md' },
      { title: 'Look at readings and shape them', path: 'tutorials/look-at-readings.md' },
      { title: 'Export your results', path: 'tutorials/export-results.md' },
    ],
  },
  {
    id: 'explanation',
    title: 'Explanations',
    description: 'Understand how Acquirium works and why.',
    pages: [
      { title: 'The query model', path: 'explanation/query-model.md' },
      { title: 'Text resolution', path: 'explanation/text-resolution.md' },
      { title: 'Units', path: 'explanation/units.md' },
      { title: 'Values', path: 'explanation/values.md' },
      { title: 'The data stream lifecycle', path: 'explanation/stream-lifecycle.md' },
      { title: 'Drivers', path: 'explanation/drivers.md' },
      { title: 'Apps', path: 'explanation/apps.md' },
      { title: 'Graph backend architecture', path: 'explanation/graph-backend.md' },
      { title: 'Materialization internals', path: 'explanation/materialization-internals.md' },
      { title: 'Server internals', path: 'explanation/server-internals.md' },
    ],
  },
  {
    id: 'reference',
    title: 'Reference pages',
    description: 'Look things up: the exact details of the API, drivers, apps and configuration.',
    pages: [
      { title: 'Glossary', path: 'reference/glossary.md' },
      { title: 'Acquirium Client API', path: 'reference/client-api.md' },
      { title: 'HTTP API', path: 'reference/http-api.md' },
      { title: 'Server configuration', path: 'reference/server-config.md' },
      { title: 'Driver reference', path: 'reference/drivers.md' },
      { title: 'App reference', path: 'reference/apps.md' },
    ],
  },
]
