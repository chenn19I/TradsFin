import fs from "node:fs";
import path from "node:path";
import type { DemoSnapshotBundle } from "@/core/types";

let cachedBundle: DemoSnapshotBundle | null = null;

export function loadDemoSnapshotBundle(): DemoSnapshotBundle {
  if (cachedBundle) return cachedBundle;
  const filePath = path.resolve(process.cwd(), "fixtures/demo-snapshots.json");
  const raw = fs.readFileSync(filePath, "utf-8");
  const parsed = JSON.parse(raw) as DemoSnapshotBundle;
  cachedBundle = parsed;
  return parsed;
}
