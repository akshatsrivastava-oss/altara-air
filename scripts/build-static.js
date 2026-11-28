import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { allowed, root } from "../web-files.js";

const output = join(root, "public");
await mkdir(join(output, "assets"), { recursive: true });
for (const file of new Set(allowed.values())) {
  await copyFile(join(root, file), join(output, file));
}
