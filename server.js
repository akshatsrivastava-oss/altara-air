import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join, extname } from "node:path";
import { createApi } from "./chat-api.js";
import { localStore } from "./local-store.js";
import { allowed, types, root } from "./web-files.js";

const keyFile = join(root, "..", ".altara-private", "openai.key");
const key =
  process.env.OPENAI_API_KEY ||
  (existsSync(keyFile) ? readFileSync(keyFile, "utf8").trim() : "");
const handleApi = createApi({
  store: localStore(process.env.ALTARA_DATA_DIR || join(root, ".local")),
  key,
  token: process.env.DUFFEL_ACCESS_TOKEN,
});
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (req.method === "GET" && allowed.has(path)) {
      const file = allowed.get(path);
      const contents = readFileSync(join(root, file));
      res.writeHead(200, {
        "Content-Type": types[extname(file)],
        "Cache-Control": "no-cache",
      });
      res.end(contents);
      return;
    }
  } catch {
    res.writeHead(500);
    res.end("Could not serve this page.");
    return;
  }
  await handleApi(req, res);
});
const host = process.env.HOST || "127.0.0.1",
  port = Number(process.env.PORT || 3417);
server.listen(port, host, () =>
  console.log(
    "Altara Air listening at http://" + host + ":" + server.address().port,
  ),
);
