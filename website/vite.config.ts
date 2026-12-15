import preact from "@preact/preset-vite";
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { readRecordings } from "./src/recording.ts";

// dev server only: the app POSTs selected strokes as
// .rawscrawl, written to rescrawl/test/samples for tests
function saveSamples(): Plugin {
  const dir = fileURLToPath(new URL("../rescrawl/test/samples/", import.meta.url));
  return {
    name: "save-samples",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__samples", (req, res) => {
        // a page on another site can POST here too
        if (req.method !== "POST" || req.headers.origin !== `http://${req.headers.host}`) {
          res.statusCode = 403;
          res.end("POST from the app only");
          return;
        }
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          try {
            const body = Buffer.concat(chunks).toString("utf8");
            if (readRecordings(body).length === 0) throw new Error("no strokes");
            // the name is made here, so the page can't pick a path
            const url = new URL(req.url ?? "", "http://localhost");
            const slug = (url.searchParams.get("label") ?? "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .slice(0, 60)
              .replace(/^-|-$/g, "");
            const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
            const base = slug === "" ? stamp : `${stamp}-${slug}`;
            let name = `${base}.rawscrawl`;
            for (let i = 2; existsSync(dir + name); i++) name = `${base}-${i}.rawscrawl`;
            writeFileSync(dir + name, body);
            res.end(name);
          } catch (e) {
            res.statusCode = 400;
            res.end(String(e));
          }
        });
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [preact(), saveSamples()],
});
