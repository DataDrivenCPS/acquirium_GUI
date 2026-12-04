// What the Documentation tab holds: the tutorial videos, and a link to the wiki for reference.

// One tutorial video. src is either a link to a video on YouTube or Loom, or a video file of the page's own:
// put the file in frontend/public/videos/ (say, getting-around.mp4) and write src as '/videos/getting-around.mp4'.
export type TutorialVideo = { title: string; description?: string; src: string }

// The tutorials, in the order they are shown. Add a video by adding an entry here, for example:
//   { title: 'Getting around the GUI', description: 'The windows and what they do.', src: '/videos/getting-around.mp4' },
export const TUTORIAL_VIDEOS: TutorialVideo[] = []

// The wiki that holds the reference pages
export const WIKI_URL = 'https://github.com/DataDrivenCPS/acquirium_GUI/wiki'
