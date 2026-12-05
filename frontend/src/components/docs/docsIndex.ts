// What the Documentation tab holds: the tutorial videos, and a link to the wiki for reference.

// One tutorial video. src is either a link to a video on YouTube or Loom, or a video file of the page's own:
// put the file in frontend/public/videos/ (say, getting-around.mp4) and write src as '/videos/getting-around.mp4'.
export type TutorialVideo = { title: string; description?: string; src: string }

// The tutorials, in the order they are shown. Add a video by adding an entry here, for example:
//   { title: 'Getting around the GUI', description: 'The windows and what they do.', src: '/videos/getting-around.mp4' },
export const TUTORIAL_VIDEOS: TutorialVideo[] = [
  {
    title: 'Getting around the GUI',
    description: 'Learn about the GUI windows and menu as well as the function of each window.',
    src: '/videos/getting-around.mp4',
  },
  {
    title: 'Find a stream',
    description: 'Filter and pick streams, or find equipment with the query builder.',
    src: '/videos/find-a-stream.mp4',
  },
  {
    title: 'Pull readings with a query',
    description: 'Add measurements, see the equivalent Python code, and view readings in a Wide or Narrow layout.',
    src: '/videos/pull-readings.mp4',
  },
  {
    title: 'Group and summarize',
    description: 'Choose the Narrow layout, group by stream, and summarize with statistics such as the mean, min, max, etc.',
    src: '/videos/group-and-summarize.mp4',
  },
  {
    title: 'Export your results',
    description: 'Name the file and download the results as CSV, JSON or TXT.',
    src: '/videos/export-results.mp4',
  },
]

// The wiki that holds the reference pages
export const WIKI_URL = 'https://github.com/DataDrivenCPS/acquirium_GUI/wiki'
