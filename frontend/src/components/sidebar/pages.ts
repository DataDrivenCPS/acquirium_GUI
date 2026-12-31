// The pages of the app, one tab each in the sidebar
export const VIEWS = [
  { id: 'gui', label: 'Acquirium GUI' },
  { id: 'overview', label: 'Plant overview' },
  { id: 'trends', label: 'Plant trends' },
  { id: 'alarms', label: 'Alarms' },
  { id: 'configuration', label: 'Configuration' },
  { id: 'runs', label: 'Filter runs' },
  { id: 'lab', label: 'Lab check' },
  { id: 'streams', label: 'Streams' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'docs', label: 'Documentation' },
] as const
export type ViewId = (typeof VIEWS)[number]['id']
// Names a plant has for a page, in place of the ones above
export type PageNames = Partial<Record<ViewId, string>>
export const pageName = (view: ViewId, names: PageNames = {}) => names[view] ?? VIEWS.find((tab) => tab.id === view)!.label

// The pages made of the site profile (see trends/PlantPages.tsx)
export const PLANT_VIEWS = ['overview', 'trends', 'alarms', 'configuration', 'runs', 'lab'] as const satisfies readonly ViewId[]
export type PlantView = (typeof PLANT_VIEWS)[number]
