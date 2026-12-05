import type { TutorialVideo } from './docsIndex'
import { videoSource } from './video'

// One tutorial: its title, what it covers, and the video under them, ready to play
function VideoCard({ video }: { video: TutorialVideo }) {
  const source = videoSource(video.src)
  return (
    <article className="video-card">
      <h4>{video.title}</h4>
      {video.description && <p className="muted">{video.description}</p>}
      {source.kind === 'embed' ? (
        <iframe className="video-frame" src={source.url} title={video.title} allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" />
      ) : (
        <video className="video-frame" src={source.url} title={video.title} controls preload="metadata" />
      )}
    </article>
  )
}

export default VideoCard
