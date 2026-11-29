import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
export const root = fileURLToPath(new URL(".", import.meta.url));
export const allowed = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/app.js", "app.js"],
  ["/styles.css", "styles.css"],
  ["/iris-demo.js", "iris-demo.js"],
]);
allowed.set("/story.js", "story.js");
allowed.set("/insight.js", "insight.js");
for (const file of ["browser-rehearsal.js", "turns.js", "routing.js", "flights.js", "rehearsal.js"])
  allowed.set("/" + file, file);
for (const name of readdirSync(join(root, "assets")))
  if (/\.(woff2|jpg|png|svg|pdf|txt)$/.test(name))
    allowed.set("/assets/" + name, "assets/" + name);
export const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
};
