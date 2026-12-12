import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-static";

export async function GET() {
  const script = await readFile(join(process.cwd(), "node_modules/xlsx/dist/xlsx.full.min.js"));
  return new Response(script, {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
}
