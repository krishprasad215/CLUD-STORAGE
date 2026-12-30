import type { AIAnalysisResult, CompressionResult } from "../types/vault";
import { extractAnalysisPayload } from "../utils/compressor";

export async function analyzeFileWithAI(
  compression: CompressionResult
): Promise<AIAnalysisResult> {
  const payload = await extractAnalysisPayload(compression);

  const response = await fetch("/api/analyze", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let errMsg = `AI analysis failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) errMsg = data.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(errMsg);
  }

  return (await response.json()) as AIAnalysisResult;
}
