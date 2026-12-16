import type { ComponentChildren } from "preact";
import { useId } from "preact/hooks";
import { type Brush, screenSize, type TrayTool } from "../brushes";
import { useApp } from "../context";

// room for the nib's keyline, iOS Safari clips overflow
// style.css lifts include it
const HEADROOM = 6;
// the tray shows the top of it
const ART_HEIGHT = 190 + HEADROOM;

// filled in order; the keyline is each part
// again, wider, in the tray's color, so the
// nib stands clear of the ink dot behind it
type Part = { d: string; fill: string };

function Art({
  width,
  parts,
  children,
}: {
  width: number;
  parts: Part[];
  children?: ComponentChildren;
}) {
  return (
    <svg
      class="tool-art"
      viewBox={`0 ${-HEADROOM} ${width} ${ART_HEIGHT}`}
      width={width}
      height={ART_HEIGHT}
      aria-hidden="true"
    >
      <g class="keyline">
        {parts.map((p) => (
          <path key={p.d} d={p.d} />
        ))}
      </g>
      <g class="parts">
        {parts.map((p) => (
          <path key={p.d} d={p.d} fill={p.fill} />
        ))}
      </g>
      {children}
    </svg>
  );
}

const METAL = "#b3b8be";
const GRIP = "#8d939a";
const BAND = "#c9cdd2";
// a flat shadow down the right side
const FACET = "#000";
const FACET_OPACITY = 0.12;

// the art doesn't change with size; the ink dot shows it
function PenArt({ color }: { color: string }) {
  return (
    <Art
      width={40}
      parts={[
        { d: "M18.8 1.2a1.2 1.2 0 0 1 2.4 0V9h-2.4z", fill: color },
        { d: "M18.2 8h3.6l.7 6.5h-5z", fill: METAL },
        { d: "M17.3 14h5.4L28 29H12z", fill: GRIP },
        { d: "M12 29h16v3H12z", fill: BAND },
        { d: "M12 32h16v152q0 6-6 6h-4q-6 0-6-6z", fill: color },
      ]}
    >
      <path d="M21 14h1.7L28 29h-4zM23 32h5v152q0 6-5 6z" fill={FACET} opacity={FACET_OPACITY} />
    </Art>
  );
}

const HAIR =
  "M14 24C13.2 20 12.8 17 13 13.5C13.4 8 18.6 2.5 20 0C21.4 2.5 26.6 8 27 13.5C27.2 17 26.8 20 26 24Z";
// dry hair below the dipped tip
const HAIR_DRY = "#a89f92";

function BristleArt({ color }: { color: string }) {
  const id = useId();
  return (
    <Art
      width={40}
      parts={[
        { d: HAIR, fill: `url(#${id})` },
        { d: "M14 23h12v13.5H14z", fill: METAL },
        {
          d: "M14 36h12c1 8 2 16 2 24 0 44-2 92-4 127a4 4 0 0 1-8 0C14 152 12 104 12 60c0-8 1-16 2-24z",
          fill: color,
        },
      ]}
    >
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0.55" stop-color={color} />
          <stop offset="0.55" stop-color={HAIR_DRY} />
        </linearGradient>
      </defs>
      <path d="M14 27h12M14 32.5h12" stroke="#000" stroke-opacity="0.18" />
      <path
        d="M22.5 36H26c1 8 2 16 2 24 0 44-2 92-4 127a4 4 0 0 1-3 3.5c2-44 3-110 1.5-154.5z"
        fill={FACET}
        opacity={FACET_OPACITY}
      />
    </Art>
  );
}

function EraserArt() {
  return (
    <Art
      width={56}
      parts={[
        { d: "M10 30V8q0-6 6-6h24q6 0 6 6v22z", fill: "#f4f4f2" },
        { d: "M8 28h40v156q0 6-6 6H14q-6 0-6-6z", fill: GRIP },
      ]}
    >
      <path d="M8 33h40" stroke={BAND} stroke-width="1.5" />
      <path
        d="M38 2.3q8 0 8 5.7V30h-8zM40 28h8v156q0 6-6 6h-2z"
        fill={FACET}
        opacity={FACET_OPACITY / 2}
      />
    </Art>
  );
}

// out of 255, over which the name is dark
const PALE = 140;
function isPale(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > PALE;
}

// a tool with its name down the shaft, which the tray
// shows in brush settings
export function ToolArt({ tool }: { tool: TrayTool }) {
  const pale = isPale(tool.id === "eraser" ? GRIP : tool.color);
  let art = <EraserArt />;
  if (tool.id !== "eraser") {
    const Preset = tool.preset === "pen" ? PenArt : BristleArt;
    art = <Preset color={tool.color} />;
  }
  return (
    <>
      {art}
      <span class={`tool-name${pale ? " on-pale" : ""}`}>{tool.name}</span>
    </>
  );
}

// the chip's top sits this far above the tip
// whatever its size, so a bigger one grows down
// behind the tool and the tray
const DOT_RISE = 14;
const CHIP_MIN = 20;
// the chip's rim around a big dot
const CHIP_RIM = 3;

// the size as drawn at this zoom, in the tool's color
// part of the held tool's button, so a press on
// it is a press on the tool
export function InkDot({ brush }: { brush: Brush }) {
  const { view } = useApp();
  const size = screenSize(brush.size, view.zoom.value);
  const chip = Math.max(CHIP_MIN, size + 2 * CHIP_RIM);
  return (
    <span
      class="ink-dot"
      style={{ width: chip, height: chip, top: HEADROOM - DOT_RISE, marginLeft: -chip / 2 }}
    >
      <span style={{ width: size, height: size, background: brush.color }} />
    </span>
  );
}
