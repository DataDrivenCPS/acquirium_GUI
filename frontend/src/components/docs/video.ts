// How a tutorial video is shown: in a player another site provides (YouTube, Loom) or as a video file of the page's own
export type VideoSource = { kind: 'embed'; url: string } | { kind: 'file'; url: string }

const YOUTUBE = /^https?:\/\/(?:www\.)?(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/
const LOOM = /^https?:\/\/(?:www\.)?loom\.com\/(?:share|embed)\/([\w-]+)/

export function videoSource(src: string): VideoSource {
  const youtube = YOUTUBE.exec(src)
  if (youtube) return { kind: 'embed', url: `https://www.youtube-nocookie.com/embed/${youtube[1]}` }
  const loom = LOOM.exec(src)
  if (loom) return { kind: 'embed', url: `https://www.loom.com/embed/${loom[1]}` }
  return { kind: 'file', url: src }
}
