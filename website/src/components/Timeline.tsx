import type { Playhead } from "../hooks/usePlayhead";
import "./timeline.css";

const seconds = (ms: number) => (ms / 1000).toFixed(1);

// play/pause button and a draggable playhead
export function Timeline({ clock }: { clock: Playhead }) {
  const { seek, isPlaying } = clock;

  const elapsed = clock.elapsed.value;
  const duration = clock.duration.value;
  const played = Math.min(elapsed, duration);
  const total = seconds(duration);

  return (
    <div class="timeline">
      <button
        class="play ghost"
        disabled={duration <= 0}
        onClick={isPlaying ? clock.pause : clock.startPlayback}
        title={isPlaying ? "Pause" : "Replay"}
        aria-label={isPlaying ? "Pause" : "Replay"}
      >
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
          {isPlaying ? <path d="M1 0h3v10H1zM6 0h3v10H6z" /> : <path d="M1 0l9 5-9 5z" />}
        </svg>
      </button>
      <input
        class="scrub"
        type="range"
        min={0}
        max={duration}
        step="any"
        value={played}
        disabled={duration <= 0}
        onInput={(e) => seek(+(e.target as HTMLInputElement).value)}
        aria-label="Playhead"
        aria-valuetext={`${seconds(played)} of ${total} s`}
        // how much of the track is played, for timeline.css to fill
        style={{
          "--played": `${duration > 0 ? (100 * played) / duration : 0}%`,
        }}
      />
      {/* figure spaces pad it to the total's width */}
      <span class="time" aria-hidden="true">
        {seconds(played).padStart(total.length, "\u2007")}
        <span> / {total} s</span>
      </span>
    </div>
  );
}
