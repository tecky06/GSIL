import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { config } from "./src/config.js";
import { handleApi, httpError, sendError } from "./src/routes/api.js";

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(res, url);
    }
  } catch (error) {
    sendError(res, error);
  }
}).listen(config.port, config.host, () => {
  console.log(`GSIL Production MVP running at http://${config.host}:${config.port}`);
});

async function serveStatic(res, url) {
  const requestPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = normalize(join(config.publicDir, requestPath));
  if (!filePath.startsWith(config.publicDir)) throw httpError(403, "Forbidden");
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw httpError(404, "Not found");
    res.writeHead(200, {
      "Content-Type": contentType(extname(filePath)),
      "Cache-Control": "no-store"
    });
    createReadStream(filePath).pipe(res);
  } catch (error) {
    if (error.statusCode) throw error;
    throw httpError(404, "Not found");
  }
}

function contentType(extension) {
  return {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml"
  }[extension] || "application/octet-stream";
}
