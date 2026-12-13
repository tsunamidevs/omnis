import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Serves the committed recorded demo bundle to the dashboard.
 *
 * The bundle lives in the repository's `fixtures/recorded/` directory so the
 * frontend works on its own, without the FastAPI backend or any credentials.
 */
export async function GET() {
  const candidates = [
    process.env.OMNIS_RECORDED_BUNDLE,
    path.join(process.cwd(), "..", "fixtures", "recorded", "bundle.json"),
    path.join(process.cwd(), "fixtures", "recorded", "bundle.json"),
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const candidate of candidates) {
    try {
      const text = await readFile(candidate, "utf8");
      return new NextResponse(text, {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
        },
      });
    } catch {
      // Try the next location.
    }
  }
  return NextResponse.json({ error: "Recorded bundle was not found" }, { status: 404 });
}
