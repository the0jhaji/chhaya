import { access, cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const candidates = [
  path.join(root, "node_modules", "cesium", "Build", "Cesium"),
  path.join(root, "node_modules", "cesium", "Build", "CesiumUnminified"),
];

async function existingSource() {
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  throw new Error("Cesium build assets were not found in node_modules/cesium/Build.");
}

const source = await existingSource();
const target = path.join(root, "public", "cesium");
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });

for (const folder of ["Workers", "Assets", "Widgets", "ThirdParty"]) {
  await cp(path.join(source, folder), path.join(target, folder), { recursive: true });
}

console.log(`Copied Cesium assets to ${target}`);
