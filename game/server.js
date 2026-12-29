/**
 * APEX RUSH — LAN host launcher
 *
 * Starts the Next.js app AND the Socket.IO multiplayer server on ONE port,
 * bound to all network interfaces so phones on the same Wi-Fi can join.
 *
 *   npm install
 *   npm run build
 *   node server.js            (production, recommended)
 *   node server.js --dev      (development mode with hot reload)
 *
 * Environment: PORT (default 3000), MAX_PLAYERS (default 8, max 16)
 *
 * Note: `npm run start` (next start) also works — the multiplayer server is
 * attached automatically by src/instrumentation.ts.
 */
const http = require("http");
const os = require("os");
const fs = require("fs");
const path = require("path");
const next = require("next");

const port = parseInt(process.env.PORT || "3000", 10);
const dev = process.argv.includes("--dev");
const app = next({ dev, hostname: "0.0.0.0", port });

let handle = null;
const pending = [];

/* ---------------- fresh-asset plumbing ----------------
 * Browsers (and proxies in front of a preview URL) happily serve a stale copy of an
 * ES-module graph, which looks exactly like "my change did nothing". Two defences:
 *   1. every game asset is served with no-store, and
 *   2. every module URL carries the build stamp, including the relative imports inside
 *      each module, so a new build is a new URL all the way down the graph.
 */
const PUBLIC_DIR = path.join(__dirname, "public");
function buildStamp() {
  let h = "";
  try {
    h = require("child_process").execSync("git rev-parse --short HEAD", { cwd: __dirname }).toString().trim();
  } catch {
    h = "";
  }
  const t = Math.floor(Date.now() / 1000).toString(36);
  return `${h || "local"}-${t}`;
}
const STAMP = (process.env.APEX_BUILD || "").trim() || buildStamp();

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
};

/** Point every relative import at this build, so no layer can serve an old graph. */
function stampImports(src) {
  return src.replace(/(\bfrom\s*|\bimport\s*\()(['"])(\.\/[^'"]+?)\2/g,
    (m, pre, q, spec) => `${pre}${q}${spec}${spec.includes("?") ? "&" : "?"}v=${STAMP}${q}`);
}

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Content-Length": Buffer.byteLength(body), ...NO_STORE });
  res.end(body);
}

/** Download endpoints for the two shippable artifacts. */
function serveDownload(res, file, name, type) {
  if (!fs.existsSync(file)) return false;
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": fs.statSync(file).size,
    "Content-Disposition": `attachment; filename="${name}"`,
    ...NO_STORE,
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

function serveFreshAssets(req, res) {
  const url = (req.url || "/").split("?")[0];
  // shippable downloads
  if (url === "/download/standalone" || url === "/download/apex-rush.html") {
    return serveDownload(res, path.join(__dirname, "..", "apex-rush-standalone.html"), "apex-rush.html", "text/html; charset=UTF-8");
  }
  if (url === "/download/game.zip" || url === "/download/zip") {
    return serveDownload(res, path.join(__dirname, "..", "multiplayer-3d-racing-game.zip"), "apex-rush-game.zip", "application/zip");
  }
  // game modules: served from disk, import-stamped
  const js = /^\/js\/([\w.-]+\.js)$/.exec(url);
  if (js) {
    const file = path.join(PUBLIC_DIR, "js", js[1]);
    if (!file.startsWith(path.join(PUBLIC_DIR, "js")) || !fs.existsSync(file)) return false;
    send(res, 200, "application/javascript; charset=UTF-8", stampImports(fs.readFileSync(file, "utf8")));
    return true;
  }
  // the HTML shell and the offline single-file build: inject the stamp
  const html = url === "/" || url === "/index.html" || url === "/apex-rush-standalone.html";
  if (html) {
    const file = url === "/apex-rush-standalone.html"
      ? path.join(__dirname, "..", "apex-rush-standalone.html")
      : path.join(PUBLIC_DIR, "index.html");
    if (!fs.existsSync(file)) return false;
    const body = fs.readFileSync(file, "utf8")
      .replaceAll("__APEX_BUILD__", STAMP)
      .replace('<meta name="apex-build" content=""', `<meta name="apex-build" content="${STAMP}"`);
    send(res, 200, "text/html; charset=UTF-8", body);
    return true;
  }
  if (url === "/style.css") {
    const file = path.join(PUBLIC_DIR, "style.css");
    if (!fs.existsSync(file)) return false;
    send(res, 200, "text/css; charset=UTF-8", fs.readFileSync(file));
    return true;
  }
  return false;
}

const server = http.createServer((req, res) => {
  if (serveFreshAssets(req, res)) return;
  if (handle) return handle(req, res);
  pending.push([req, res]);
});

// Picked up by src/server/realtime.ts so Socket.IO shares this port
globalThis.__RACE_HTTP_SERVER = server;

server.listen(port, "0.0.0.0", async () => {
  await app.prepare();
  handle = app.getRequestHandler();
  if (dev) {
    const upgrade = app.getUpgradeHandler();
    server.on("upgrade", (req, socket, head) => {
      if (req.url && req.url.startsWith("/socket.io")) return;
      upgrade(req, socket, head);
    });
  }
  for (const [req, res] of pending.splice(0)) handle(req, res);

  const ips = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === "IPv4" && !a.internal) ips.push(`${a.address}  (${name})`);
  }
  console.log("\n==============================================");
  console.log("  APEX RUSH host is running" + (dev ? " [dev]" : ""));
  console.log(`  On this PC:  http://localhost:${port}`);
  for (const ip of ips) console.log(`  On phones:   http://${ip.split(" ")[0]}:${port}   ${ip.split(" ").slice(1).join(" ")}`);
  console.log("  Same Wi-Fi required. Allow Node.js through your firewall.");
  console.log("==============================================\n");
});
