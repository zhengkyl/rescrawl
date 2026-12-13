import { execSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type Lib = typeof import("../src/index.ts");
type Fit = ReturnType<Lib["makeFitCurve"]>;

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function git(args: string): string {
  return execSync(`git ${args}`, { cwd: ROOT, encoding: "utf8" }).trim();
}

// a module of the library at a git ref, copied out
// once per commit
// `path`: from rescrawl/src
export async function srcAt(ref: string, path: string) {
  const sha = git(`rev-parse --verify ${JSON.stringify(`${ref}^{commit}`)}`);
  const dir = join(tmpdir(), `rescrawl-${sha}`);
  if (!existsSync(join(dir, "rescrawl/src"))) {
    mkdirSync(dir, { recursive: true });
    execSync(`git archive ${sha} rescrawl/src | tar -x -C ${JSON.stringify(dir)}`, { cwd: ROOT });
  }
  return import(pathToFileURL(join(dir, "rescrawl/src", path)).href);
}

export const srcNow = (path: string) => import(new URL(`../src/${path}`, import.meta.url).href);

export const libAt = (ref: string): Promise<Lib> => srcAt(ref, "index.ts");
export const libNow = (): Promise<Lib> => srcNow("index.ts");

// the fit with default options at a zoom, at refs
// before makeFitCurve too, which took the zoom and
// time with each call
export function fitOf(lib: Lib, zoom: number): Fit {
  if ("makeFitCurve" in lib) return lib.makeFitCurve({ zoom });
  const { fitCurve } = lib as unknown as {
    fitCurve: (
      points: Parameters<Fit>[0],
      options: object,
      prev?: ReturnType<Fit>,
    ) => ReturnType<Fit>;
  };
  return (points, now, prev) => fitCurve(points, { zoom, now }, prev);
}

// whether the working tree's library differs from ref's
export function changedSince(ref: string): boolean {
  const added = git("ls-files --others --exclude-standard -- rescrawl/src");
  return added !== "" || git(`diff ${JSON.stringify(ref)} --stat -- rescrawl/src`) !== "";
}

// --name value pairs and the rest
export function parseArgs(argv: string[]): { flags: Map<string, string>; rest: string[] } {
  const flags = new Map<string, string>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) flags.set(argv[i].slice(2), argv[++i] ?? "");
    else rest.push(argv[i]);
  }
  return { flags, rest };
}
