// The drawings of the tools in the tray: 40 wide, the tip
// up at 0 and the middle at 20, at most 190 long.

// the brush's color, and what reads on it
const INK = "currentColor";
const PRINT = "var(--print)";

const METAL = "#b9bec4";
const STEEL = "#8f959c";
const PALE = "#d9dcdf";
const DARK = "#3c4046";
const WOOD = "#e6c698";
const HAIR = "#b79b78";
const PLASTIC = "#f3f3f0";
const GOLD = "#d8b45a";
const RUBBER = "#e39a92";
const LIGHT = "#fff";

type Attributes = Record<string, string | number>;
// flat, darker down the right and lighter on the left
const shade = (d: string, opacity: number): Attributes => ({
  d,
  fill: "#000",
  "fill-opacity": opacity,
});
const light = (d: string, opacity: number): Attributes => ({
  d,
  fill: LIGHT,
  "fill-opacity": opacity,
});
const line = (d: string, opacity: number, width = 0.8, color = "#000"): Attributes => ({
  d,
  fill: "none",
  stroke: color,
  "stroke-opacity": opacity,
  "stroke-width": width,
});

// `parts`: path and fill, each over the one before
// `details`: over them all
// `thin`: how many parts from the tip are too thin for the
// rim
// `body`: under the name, if it isn't the ink
// `nameEnd`: how far down the name may go
export type Drawing = {
  label: string;
  parts: [d: string, fill: string][];
  details: Attributes[];
  thin?: number;
  body?: string;
  nameEnd?: number;
};

export type BrushArt =
  | "pen"
  | "ballpoint"
  | "fountain"
  | "pencil"
  | "crayon"
  | "marker"
  | "highlighter"
  | "brush"
  | "flat";

export const TOOL_ARTS: Record<BrushArt | "eraser", Drawing> = {
  pen: {
    label: "Pen",
    thin: 1,
    parts: [
      ["M19 1.1a1 1 0 0 1 2 0V8h-2z", INK],
      ["M18.1 7.5h3.8l.8 7.5h-5.4z", METAL],
      ["M17.2 14.5h5.6L28 30H12z", STEEL],
      ["M12 30h16v3.5H12z", PALE],
      ["M12 33.5h16V174H12z", INK],
      ["M12 174h16v8q0 6-6 6h-4q-6 0-6-6z", INK],
    ],
    details: [
      shade("M21 14.5h1.8L28 30h-4.2zM23.5 33.5H28V182q0 6-5 6z", 0.14),
      light("M14 35h2v137h-2z", 0.2),
      line("M12 174h16", 0.4),
      line("M12 175h16", 0.35, 0.8, LIGHT),
    ],
  },
  ballpoint: {
    label: "Ballpoint",
    thin: 1,
    parts: [
      ["M19.1 1a.9.9 0 0 1 1.8 0l.8 4.5h-3.4z", STEEL],
      ["M18.2 5h3.6L25.5 24h-11z", METAL],
      ["M14.3 24h11.4l1.3 4v29H13V28z", INK],
      ["M13 57h14v107H13z", INK],
      ["M17 167h6v16q0 3-3 3t-3-3z", METAL],
      ["M12.6 163.5h14.8v4H12.6z", PALE],
      ["M25.2 122a2.2 2.2 0 0 1 4.4 0v43h-4.4z", METAL],
    ],
    details: [
      shade("M20.8 5h1L25.5 24h-2.7z", 0.14),
      shade("M14.3 24h11.4l1.3 4v29H13V28z", 0.22),
      line("M13.5 31h13M13.5 35.5h13M13.5 40h13M13.5 44.5h13M13.5 49h13M13.5 53.5h13", 0.3, 1.1),
      line(
        "M13.5 32h13M13.5 36.5h13M13.5 41h13M13.5 45.5h13M13.5 50h13M13.5 54.5h13",
        0.22,
        0.8,
        LIGHT,
      ),
      line("M13 57h14", 0.35),
      shade("M23 57h4v62h-4z", 0.14),
      light("M14.8 59h1.8v103h-1.8z", 0.22),
      light("M18 168h1.3v16H18z", 0.5),
    ],
  },
  fountain: {
    label: "Fountain pen",
    parts: [
      [
        "M20 0C21 6.5 25.8 13 25.6 22q-.2 6-1.8 10.5h-7.6q-1.6-4.5-1.8-10.5C14.2 13 19 6.5 20 0z",
        GOLD,
      ],
      ["M20 0c.5 3.2 1.8 5.8 3.1 8.4q-3.1 1.8-6.2 0C18.2 5.8 19.5 3.2 20 0z", INK],
      ["M15.6 32h8.8l1.8 21H13.8z", DARK],
      ["M13.4 53h13.2v3.5H13.4z", GOLD],
      [
        "M14 56.5h12q1.8 0 1.9 3 1 60-1.7 112-.5 14.5-6.2 14.5t-6.2-14.5q-2.7-52-1.7-112 .1-3 1.9-3z",
        INK,
      ],
    ],
    details: [
      shade("M20 0C21 6.5 25.8 13 25.6 22q-.2 6-1.8 10.5H21.5C23.5 22 22.5 9 20 0z", 0.13),
      line("M20 5v13.5", 0.55, 0.9),
      shade("M18.5 19.8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0z", 0.55),
      light("M16.9 34h1.5l-.6 17.5h-1.9z", 0.22),
      shade("M24 56.5h2q1.8 0 1.9 3 1 60-1.7 112-.4 11.5-4.2 14 2.8-60 2-129z", 0.16),
      light("M14.7 59h1.8q-.6 56 .5 108h-.9Q14 112 14.7 59z", 0.22),
    ],
  },
  pencil: {
    label: "Pencil",
    parts: [
      ["M18.9 1.2q1.1-1.8 2.2 0L23.1 9h-6.2z", INK],
      ["M17 8.5q3 1.4 6 0L28 33v4H12v-4z", WOOD],
      ["M12 33Q14.4 30 16 35Q20 27 24 35Q25.6 30 28 33V166H12z", INK],
      ["M12.5 177h15v6.5q0 4.5-4.5 4.5h-6q-4.5 0-4.5-4.5z", RUBBER],
      ["M11.8 165.5h16.4V178H11.8z", METAL],
    ],
    details: [
      shade("M21.4 9.2q.8-.2 1.6-.6L28 33q-2.4-3-4 2z", 0.12),
      line("M18.6 13l-1.5 11M21 14l.6 9", 0.12, 0.7),
      light("M12 33Q14.4 30 16 35V166h-4z", 0.2),
      shade("M24 35Q25.6 30 28 33V166h-4z", 0.2),
      line("M11.8 169h16.4M11.8 171.5h16.4M11.8 174h16.4", 0.25),
      light("M14 166h2.2v12H14z", 0.45),
      shade("M24 166h4.2v12H27.5v5.5q0 4.5-4.5 4.5z", 0.12),
    ],
  },
  crayon: {
    label: "Crayon",
    nameEnd: 126,
    parts: [
      ["M16.6 3q.6-2.5 3.4-2.5T23.4 3L26.4 21H13.6z", INK],
      ["M12 20.5h16v8H12z", INK],
      ["M12 138h16v7q0 3-3 3H15q-3 0-3-3z", INK],
      ["M11 28h18v111H11z", INK],
    ],
    details: [
      light("M11 28h18v111H11z", 0.26),
      shade(
        "M21.7 1Q23 1.5 23.4 3L26.4 21h-3zM24 20.5h4V28h-4zM24 28h5v111h-5zM24 139h4v6q0 3-3 3h-1z",
        0.14,
      ),
      line("M12 32.5h16M12 46.5h16M12 130h16M12 134h16", 0.6, 1.3, PRINT),
      line("M12 40.5q2-3.6 4 0t4 0 4 0 4 0", 0.6, 1.3, PRINT),
      light("M17.6 4h1.7l-1.5 15.5H16z", 0.3),
    ],
  },
  marker: {
    label: "Marker",
    body: PLASTIC,
    parts: [
      ["M17.2 3.8Q17.8.5 20 .5t2.8 3.3L23.5 11h-7z", INK],
      ["M15.6 10.5h8.8l1.2 7.5H14.4z", PALE],
      ["M14 17.5h12L29.5 31h-19z", PLASTIC],
      ["M10.5 31h19v119h-19z", PLASTIC],
      ["M10.5 34.5h19V41h-19z", INK],
      ["M10.5 150h19v29q0 7-7 7h-5q-7 0-7-7z", INK],
    ],
    details: [
      shade(
        "M21.5.9q1 .6 1.3 2.9L23.5 11h-1.8zM22.4 10.5h2l1.2 7.5h-2.4zM23 17.5h3L29.5 31h-4.7zM24.8 31h4.7v148q0 7-5.5 7z",
        0.12,
      ),
      line("M10.5 31h19", 0.2),
      line("M10.5 150h19", 0.35),
      light("M12.5 152h2v28h-2z", 0.25),
    ],
  },
  highlighter: {
    label: "Highlighter",
    nameEnd: 138,
    parts: [
      ["M13.5 8.5Q13.5 7 15 6.2L24.8.8Q26.5 0 26.5 2v12h-13z", INK],
      ["M12.5 13.5h15V22h-15z", DARK],
      ["M12 21.5h16L32 32H8z", DARK],
      ["M8 32h24v108H8z", INK],
      ["M8 140h24v6q0 4-4 4H12q-4 0-4-4z", DARK],
    ],
    details: [
      light("M13.5 8.5Q13.5 7 15 6.2L24.8.8q.7-.3 1.1-.1L13.5 8.7z", 0.35),
      shade("M22.5 2v12h4V2q0-2-1.7-1.2zM23.5 13.5h4V22H28l4 10v114q0 4-4 4h-1.5V32z", 0.14),
      light("M10.5 34h2.4v104h-2.4z", 0.25),
      line("M14.5 22l-2.5 9", 0.25, 1.2, LIGHT),
    ],
  },
  brush: {
    label: "Brush",
    parts: [
      [
        "M14 31.5C12 26.5 11 22 11.4 17.8C12.1 10.3 18.6 6 21.3 0C21.7 5.8 28 10.2 28.6 17.8C29 22 28 26.5 26 31.5z",
        HAIR,
      ],
      [
        "M21.3 0C21.7 5.8 28 10.2 28.6 17.8C28.8 20.2 28.6 22.4 28 24.8Q27.5 22.6 26.7 21.6Q26.4 25.4 25.3 27.6Q24.6 24.2 23.6 22.4Q23 25 22.3 26.4Q21.6 23.6 20.9 22.6Q20.2 27.6 19 29.6Q18.2 25.6 17.5 23Q16.8 25.4 16 26.6Q15.3 23.4 14.6 21.8Q14 24.6 13 26Q12 23.6 11.6 22Q11.3 19.8 11.4 17.8C12.1 10.3 18.6 6 21.3 0z",
        INK,
      ],
      ["M13.2 30.5h13.6l-.6 14.5H13.8z", METAL],
      [
        "M14 45h12c1.2 8 2.2 15 2.2 24 0 42-2.4 95-4.4 109a3.8 3.8 0 0 1-7.6 0C14.2 164 11.8 111 11.8 69c0-9 1-16 2.2-24z",
        INK,
      ],
    ],
    details: [
      line(
        "M13.7 30.2q-.6-2-.9-3.7M15.3 30.3q-.2-1.5-.2-3M17.2 30.3q0-2.5-.2-4.5M20.6 30.3q.3-2.5.4-5M22.7 30.3l.3-3.4M24.6 30.3q.3-1 .5-2M26.2 30.2q.8-2 1.2-4",
        0.32,
        0.7,
      ),
      line("M14.3 18.4c.2-4.2 2.9-6.8 5-9.8", 0.55, 1.5, LIGHT),
      line("M14.5 21.2v-.3", 0.55, 1.5, LIGHT),
      line(
        "M25.6 19.5c-.2-3-1.4-5.3-2.9-7.5M22.6 20c0-2.5-.5-4.5-1.2-6.3M18.5 20.5c-.1-2 .2-3.6.7-5",
        0.2,
        0.8,
        LIGHT,
      ),
      shade(
        "M21.3 0C21.7 5.8 28 10.2 28.6 17.8C29 22 28 26.5 26 31.5H24C26.5 22 27 11 21.3 0z",
        0.13,
      ),
      shade("M23.5 30.5h3.3l-.6 14.5h-3z", 0.14),
      light("M15.6 30.5h2.2v14.5h-2z", 0.5),
      line("M13.4 33.8h13.2M13.5 36h13M13.7 42.2h12.6", 0.3),
      shade(
        "M22.8 45H26c1.2 8 2.2 15 2.2 24 0 42-2.4 95-4.4 109a3.8 3.8 0 0 1-2.4 3.4C23 150 24.6 95 22.8 45z",
        0.15,
      ),
      light(
        "M15.6 48h1.7c-1 8-1.5 14-1.5 22q0 40 1.4 76h-.8Q13.8 110 13.8 70c0-8 .7-14 1.8-22z",
        0.2,
      ),
      line("M15.4 164.5q4.6 1.2 9.2 0", 0.4, 0.8, LIGHT),
    ],
  },
  flat: {
    label: "Flat brush",
    parts: [
      [
        "M9.3 30C8.5 21 8.3 11.5 8.7 4q1.3-1.7 2.8-1.4 1.3-1.3 3-.5 1.6-1.2 3.2-.2 1.7-1.1 3.3 0 1.6-1 3.2.1 1.6-.9 3 .3 1.5-.4 2.5.4 1 .4 1.6 1.3C31.7 11.5 31.5 21 30.7 30z",
        HAIR,
      ],
      [
        "M8.7 4q1.3-1.7 2.8-1.4 1.3-1.3 3-.5 1.6-1.2 3.2-.2 1.7-1.1 3.3 0 1.6-1 3.2.1 1.6-.9 3 .3 1.5-.4 2.5.4 1 .4 1.6 1.3C31.5 9 31.5 15 31.2 21Q30.6 18.6 29.8 17.6Q29.4 22.4 28.5 24.4Q27.7 20 26.8 18.4Q26.3 21 25.5 22.2Q24.8 19.6 24 18.6Q23.5 24.8 22.3 27Q21.4 22.4 20.5 19.6Q19.9 22 19.1 23.2Q18.3 20 17.4 18.4Q16.9 23.6 15.8 25.6Q14.9 21.4 14.1 19.2Q13.5 21.6 12.7 22.8Q11.9 19.6 11 17.8Q10.5 21.4 9.6 23Q8.9 20.6 8.8 19C8.5 14 8.5 9 8.7 4z",
        INK,
      ],
      ["M8.5 29.5h23v6c0 5-5 6.5-5.4 12.5H13.9C13.5 42 8.5 40.5 8.5 35.5z", METAL],
      [
        "M14 48h12c1.2 8 2.2 15 2.2 24 0 42-2.4 92-4.4 106a3.8 3.8 0 0 1-7.6 0C14.2 164 11.8 114 11.8 72c0-9 1-16 2.2-24z",
        INK,
      ],
    ],
    details: [
      line(
        "M10.4 29.3v-5M12.7 29.3v-4.6M14.6 29.3v-5M18 29.3v-5.5M20 29.3v-4.5M24.2 29.3v-5.5M26.3 29.3v-6M29.5 29.3v-5.5",
        0.32,
        0.7,
      ),
      line("M11.6 13V6.5M11.6 16.2v-.2", 0.55, 1.5, LIGHT),
      line("M15.2 15V6M19.3 16V5.5M23.2 15V6M27.4 14.5V6.5", 0.2, 0.9, LIGHT),
      shade("M28 2.6q2.7.2 3.3 1.4C31.7 11.5 31.5 21 30.7 30H28.2z", 0.13),
      shade("M27 29.5h4.5v6c0 5-5 6.5-5.4 12.5h-3C23.5 42 27 40 27 35.5z", 0.14),
      light("M11.5 29.5h2.8v6c0 4 2 6 2.4 12.5h-1.5C14.8 42 11.5 41 11.5 35.5z", 0.5),
      line("M8.7 32.5h22.6M13.8 45.5h12.4", 0.3),
      shade(
        "M22.8 48H26c1.2 8 2.2 15 2.2 24 0 42-2.4 92-4.4 106a3.8 3.8 0 0 1-2.4 3.4C23 150 24.6 98 22.8 48z",
        0.15,
      ),
      light(
        "M15.6 51h1.7c-1 8-1.5 14-1.5 22q0 38 1.4 73h-.8Q13.8 111 13.8 73c0-8 .7-14 1.8-22z",
        0.2,
      ),
      line("M15.4 164.5q4.6 1.2 9.2 0", 0.4, 0.8, LIGHT),
    ],
  },
  // not for a brush
  eraser: {
    label: "Eraser",
    nameEnd: 110,
    body: STEEL,
    parts: [
      ["M2.5 34V10.5Q2.5 3.5 9 3L28 1.2q9.5-.8 9.5 8V34z", PLASTIC],
      ["M2.5 109h35v2q0 6-6 6h-23q-6 0-6-6z", PLASTIC],
      ["M1.5 32h37v79h-37z", STEEL],
    ],
    details: [
      shade("M14 2.6L28 1.2q9.5-.8 9.5 8v4Q30 5.5 14 2.6z", 0.07),
      shade("M31 1.2q6.5.8 6.5 8V32h1v79h-1q0 6-6 6z", 0.08),
      light("M1.5 36h37v4h-37z", 0.75),
      shade("M1.5 40h37v3h-37z", 0.35),
      line("M1.5 32h37", 0.25),
    ],
  },
};

export const BRUSH_ARTS = Object.keys(TOOL_ARTS).filter((art) => art !== "eraser") as BrushArt[];
