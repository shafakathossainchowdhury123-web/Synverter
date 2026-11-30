import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { translate, TranslationError } from "./index.js";

const HOST = process.env.HOST || "0.0.0.0";
const PORT = Number(process.env.PORT || 4317);
const MAX_BODY = 256 * 1024;

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../"
);

function send(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;

    if (size > MAX_BODY) {
      const error = new Error("Request body exceeds 256 KB.");
      error.status = 413;
      throw error;
    }

    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON request body.");
    error.status = 400;
    throw error;
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/") {
    try {
      const html = await readFile(
        path.join(ROOT, "web", "index.html")
      );

      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store"
      });

      return res.end(html);
    } catch {
      return send(res, 500, { error: "Could not load Synverter website." });
    }
  }

  if (req.method === "GET" && req.url === "/api/health") {
    return send(res, 200, {
      status: "ok",
      name: "Synverter Engine",
      version: "0.1.0"
    });
  }

  if (req.method === "POST" && req.url === "/api/translate") {
    try {
      if (!req.headers["content-type"]?.includes("application/json")) {
        return send(res, 415, {
          error: "Content-Type must be application/json."
        });
      }

      const body = await readBody(req);

      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return send(res, 400, { error: "Expected a JSON object." });
      }

      const result = await translate({
        source: body.source,
        sourceLanguage: body.sourceLanguage || "c",
        targetLanguage: body.targetLanguage,
        backend: body.backend || "direct"
      });

      return send(res, 200, {
        success: true,
        ...result
      });
    } catch (error) {
      const status = error.status || (
        error instanceof TranslationError ? 422 : 500
      );

      return send(res, status, {
        success: false,
        error: error.message,
        details: error instanceof TranslationError
          ? error.details
          : undefined
      });
    }
  }

  return send(res, 404, { error: "Route not found." });
});

server.listen(PORT, HOST, () => {
  console.log(`Synverter running at http://${HOST}:${PORT}`);
});
