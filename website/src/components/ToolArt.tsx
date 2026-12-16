import { type Brush, screenSize, type TrayTool } from "../brushes";
import { useApp } from "../context";
import { TOOL_ARTS } from "../toolArts";

// px over the tip, as iOS Safari clips the shadow of what
// overflows; toolRack.css lifts include it
const HEADROOM = 6;
// the tray shows the top of it
const ART_HEIGHT = 190 + HEADROOM;
const ART_WIDTH = 40;

// out of 255, over which the name is dark
const PALE = 140;
function isPale(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > PALE;
}

function printOn(art: keyof typeof TOOL_ARTS, color: string): string {
  return isPale(TOOL_ARTS[art].body ?? color) ? "#222" : "#fff";
}

// px the light rim on the right is wide
const RIM = 1.2;
const viewBox = (height: number) => `0 ${-HEADROOM} ${ART_WIDTH} ${height}`;

// `height`: cuts it off there
export function Art({
  art,
  color = "",
  height = ART_HEIGHT,
}: {
  art: keyof typeof TOOL_ARTS;
  color?: string;
  height?: number;
}) {
  const { parts, details, thin = 0 } = TOOL_ARTS[art];
  return (
    <svg
      class="tool-art"
      viewBox={viewBox(height)}
      width={ART_WIDTH}
      height={height}
      style={{ color, "--print": printOn(art, color) }}
      aria-hidden="true"
    >
      <g class="parts">
        {/* The rim is what shows of the same shape from
            behind. Not a mask, which Safari keeps at the
            size it first had as the tool grows. */}
        {parts.slice(thin).map(([d, fill]) => (
          <path
            key={`rim ${d}`}
            d={d}
            transform={`translate(${RIM})`}
            style={{ fill: `color-mix(in srgb, ${fill} 25%, #fff)` }}
          />
        ))}
        {parts.map(([d, fill]) => (
          <path key={d} d={d} fill={fill} />
        ))}
      </g>
      <g class="details">
        {details.map((attributes) => (
          <path key={attributes.d} {...attributes} />
        ))}
      </g>
    </svg>
  );
}

// px from the top of the art
const NAME_TOP = 70;

// a tool with its name down the shaft, which the tray
// shows in brush settings
export function ToolArt({ tool }: { tool: TrayTool }) {
  const [art, color] = tool.id === "eraser" ? (["eraser", ""] as const) : [tool.art, tool.color];
  const { nameEnd = 174 } = TOOL_ARTS[art];
  const maxHeight = HEADROOM + nameEnd - NAME_TOP;
  return (
    <span class="tool-body">
      <Art art={art} color={color} />
      <span class="tool-name" style={{ color: printOn(art, color), top: NAME_TOP, maxHeight }}>
        {tool.name}
      </span>
    </span>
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
// in the art's coordinates, so it's centered on the tool,
// whose rim doesn't count
export function InkDot({ brush }: { brush: Brush }) {
  const { view } = useApp();
  const size = screenSize(brush.size, view.zoom.value);
  const radius = Math.max(CHIP_MIN, size + 2 * CHIP_RIM) / 2;
  const center = { cx: ART_WIDTH / 2, cy: radius - DOT_RISE };
  return (
    <svg
      class="ink-dot"
      width={ART_WIDTH}
      height={ART_HEIGHT}
      viewBox={viewBox(ART_HEIGHT)}
      style={{
        marginLeft: -ART_WIDTH / 2,
        clipPath: `circle(${radius}px at 50% ${center.cy + HEADROOM}px)`,
      }}
    >
      <circle class="chip" {...center} r={radius} />
      {/* less half its line */}
      <circle class="ink" {...center} r={Math.max(size - 1, 0.5) / 2} fill={brush.color} />
      {/* the tool in the chip's gray, wider, so that its
          tip stands clear of the same color */}
      {TOOL_ARTS[brush.art].parts.map(([d]) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
