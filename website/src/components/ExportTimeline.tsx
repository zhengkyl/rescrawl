import { useState } from "preact/hooks";
import type { Timeline } from "../exportPlan";
import type { Playhead } from "../hooks/usePlayhead";
import { clamp } from "../math";
import "./exportTimeline.css";

type Phase = "delay" | "hold" | "reset";
export type PhaseName = Phase | "drawing";

// ms, the longest phase and the step between lengths
const MAX_LENGTH = 10000;
const STEP = 100;
const snap = (ms: number) => clamp(Math.round(ms / STEP) * STEP, 0, MAX_LENGTH);
const seconds = (ms: number) => (ms / 1000).toFixed(1);

// Play, the time and a scrubber with a segment per
// phase, then a button per phase that seeks to its
// start. The button of the phase under the playhead
// is filled.
export function ExportTimeline({
  clock,
  timeline,
  loop,
  onPhase,
}: {
  clock: Playhead;
  timeline: Timeline;
  loop: boolean;
  onPhase: (phase: PhaseName) => void;
}) {
  const elapsed = clock.elapsed.value;
  const duration = clock.duration.value;
  const played = clamp(elapsed, 0, duration);
  const end = seconds(duration);

  const lengths = [
    { name: "delay" as const, label: "Delay", ms: timeline.delay },
    { name: "drawing" as const, label: "Drawing", ms: timeline.drawing },
    ...(loop
      ? [
          { name: "hold" as const, label: "Hold", ms: timeline.hold },
          { name: "reset" as const, label: "Reset", ms: timeline.reset },
        ]
      : []),
  ];
  let start = 0;
  const phases = lengths.map((p) => {
    const phase = { ...p, start };
    start += p.ms;
    return phase;
  });
  // a phase of 0 ms is never under the playhead
  const current = phases.find((p) => played < p.start + p.ms) ?? phases[phases.length - 1];
  const fraction = (ms: number) => (duration > 0 ? ms / duration : 0);

  return (
    <div class="export-timeline">
      <div class="transport">
        <button
          class="play ghost"
          disabled={duration <= 0}
          onClick={clock.isPlaying ? clock.pause : clock.startPlayback}
          title={clock.isPlaying ? "Pause" : "Play"}
          aria-label={clock.isPlaying ? "Pause" : "Play"}
        >
          <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
            {clock.isPlaying ? <path d="M1 0h3v10H1zM6 0h3v10H6z" /> : <path d="M1 0l9 5-9 5z" />}
          </svg>
        </button>
        {/* figure spaces pad it to the total's width */}
        <span class="time" aria-hidden="true">
          {seconds(played).padStart(end.length, " ")}
          <span> / {end} s</span>
        </span>
        <div class="track">
          {phases.map((p) => (
            <span
              key={p.name}
              class="segment"
              style={{ "--from": fraction(p.start), "--length": fraction(p.ms) }}
            >
              <span
                style={{
                  width: `${p.ms > 0 ? 100 * clamp((played - p.start) / p.ms, 0, 1) : 0}%`,
                }}
              />
            </span>
          ))}
          <input
            class="scrub"
            type="range"
            min={0}
            max={duration}
            step="any"
            value={played}
            disabled={duration <= 0}
            onInput={(e) => clock.seek(+e.currentTarget.value)}
            aria-label="Playhead"
            aria-valuetext={`${seconds(played)} of ${end} s`}
          />
        </div>
      </div>
      <div class="chips">
        {phases.map((p) => (
          <button
            key={p.name}
            class={p === current ? "ghost on" : "ghost"}
            aria-label={`Go to ${p.label.toLowerCase()}, ${seconds(p.ms)} s`}
            onClick={() => {
              clock.seek(Math.min(p.start, duration));
              onPhase(p.name);
            }}
          >
            <span class="name">{p.label}</span>
            <span>{seconds(p.ms)} s</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// exact lengths in seconds
// `data-flash` names the phase a field belongs to
export function PhaseFields({
  delay,
  hold,
  reset,
  loop,
  onPhase,
}: {
  delay: number;
  hold: number;
  reset: number;
  loop: boolean;
  onPhase: (phase: Phase, ms: number) => void;
}) {
  const fields = [
    { phase: "delay" as const, label: "Delay", ms: delay },
    ...(loop
      ? [
          { phase: "hold" as const, label: "Hold", ms: hold },
          { phase: "reset" as const, label: "Reset", ms: reset },
        ]
      : []),
  ];
  return (
    <div class="phase-fields">
      <span>{loop ? "Delay, hold, and reset (s)" : "Delay (s)"}</span>
      <div>
        {fields.map((f) => (
          <SecondsField
            key={f.phase}
            phase={f.phase}
            label={f.label}
            ms={f.ms}
            onInput={(ms) => onPhase(f.phase, ms)}
          />
        ))}
      </div>
    </div>
  );
}

// the draft keeps what's typed, as "1." on the way
// to "1.5", until the field loses focus
function SecondsField({
  phase,
  label,
  ms,
  onInput,
}: {
  phase: Phase;
  label: string;
  ms: number;
  onInput: (ms: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label class="field" data-flash={phase}>
      <span aria-hidden="true">{label}</span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={`${label} in seconds`}
        value={draft ?? seconds(ms)}
        onFocus={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => setDraft(null)}
        onInput={(e) => {
          const text = e.currentTarget.value;
          setDraft(text);
          const s = Number.parseFloat(text);
          if (!Number.isNaN(s)) onInput(snap(s * 1000));
        }}
      />
    </label>
  );
}
