import "dotenv/config";
import http from "http";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === "production";

const VALID_CATEGORIES = [
  "Notes",
  "Documents",
  "Finance",
  "Identity",
  "Code & Config",
  "Media",
  "Research",
  "Personal",
] as const;

type AnalyzeRequestBody = {
  fileName?: string;
  mimeType?: string;
  textContent?: string;
  base64Data?: string;
};

type AnalyzeResult = {
  category: string;
  summary: string;
  keywords: string[];
};

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in the server environment.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 150 * (i + 1)));
      }
    }
  }
  throw lastError;
}

const app = express();
app.use(express.json({ limit: "12mb" }));

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// High-speed in-memory LRU-style cache for instant analysis repeat lookups
const analysisCache = new Map<string, AnalyzeResult>();

app.post("/api/analyze", async (req: Request, res: Response) => {
  try {
    const body = (req.body || {}) as AnalyzeRequestBody;
    const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
    const mimeType = typeof body.mimeType === "string" ? body.mimeType.trim() : "application/octet-stream";
    const textContent = typeof body.textContent === "string" ? body.textContent.slice(0, 4000) : "";
    const base64Data = typeof body.base64Data === "string" ? body.base64Data : "";

    if (!fileName) {
      res.status(400).json({ error: "fileName is required for AI categorization." });
      return;
    }

    // Fast cache check by file signature
    const cacheKey = `${fileName}:${mimeType}:${textContent.slice(0, 100)}:${base64Data.slice(0, 60)}`;
    const cached = analysisCache.get(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const ai = getGeminiClient();

    const systemInstruction =
      "You are an ultra-fast private cloud vault organizer. Categorize the file into exactly one of: " +
      VALID_CATEGORIES.join(", ") +
      ". Return a crisp 1-sentence summary under 140 characters and 2-3 lowercase keywords. Be concise and factual.";

    const inputBlocks: Array<
      | { type: "text"; text: string }
      | { type: "image"; mime_type: string; data: string }
      | { type: "document"; mime_type: string; data: string }
    > = [];

    if (base64Data && mimeType.startsWith("image/")) {
      inputBlocks.push({
        type: "image",
        mime_type: mimeType,
        data: base64Data,
      });
      inputBlocks.push({
        type: "text",
        text: `Name: "${fileName}". Classify visual subject concisely.`,
      });
    } else if (base64Data && mimeType === "application/pdf") {
      inputBlocks.push({
        type: "document",
        mime_type: "application/pdf",
        data: base64Data,
      });
      inputBlocks.push({
        type: "text",
        text: `Name: "${fileName}". Summarize PDF topic concisely.`,
      });
    } else if (textContent.trim().length > 0) {
      inputBlocks.push({
        type: "text",
        text: `File name: "${fileName}"\nMIME: "${mimeType}"\nContent excerpt:\n${textContent}`,
      });
    } else {
      inputBlocks.push({
        type: "text",
        text: `File name: "${fileName}"\nMIME: "${mimeType}"\nCategorize and summarize by file extension and name.`,
      });
    }

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        system_instruction: systemInstruction,
        input: inputBlocks,
        generation_config: { thinking_level: "minimal" },
        store: false,
        stream: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              category: {
                type: "string",
                enum: [...VALID_CATEGORIES],
                description: "The single best-matching vault category.",
              },
              summary: {
                type: "string",
                description: "A concise 1-2 sentence factual summary under 200 characters.",
              },
              keywords: {
                type: "array",
                items: { type: "string" },
                description: "2 to 4 concise lowercase keywords.",
              },
            },
            required: ["category", "summary", "keywords"],
          },
        },
      })
    );

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: "AI returned an empty analysis response." });
      return;
    }

    const parsed = JSON.parse(rawText) as AnalyzeResult;
    const category = VALID_CATEGORIES.includes(parsed.category as (typeof VALID_CATEGORIES)[number])
      ? parsed.category
      : "Documents";
    const summary = typeof parsed.summary === "string" ? parsed.summary.trim().slice(0, 260) : "";
    const keywords = Array.isArray(parsed.keywords)
      ? parsed.keywords
          .filter((k): k is string => typeof k === "string" && k.trim().length > 0)
          .slice(0, 4)
          .map((k) => k.trim().toLowerCase())
      : [];

    const result: AnalyzeResult = {
      category,
      summary,
      keywords,
    };
    if (analysisCache.size > 200) {
      const firstKey = analysisCache.keys().next().value;
      if (firstKey) analysisCache.delete(firstKey);
    }
    analysisCache.set(cacheKey, result);

    res.json(result);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to analyze file with AI.";
    const status =
      message.includes("GEMINI_API_KEY") ? 500 : message.includes("429") ? 429 : 502;
    console.error("AI analyze error:", err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer } = await import("vite");
    const hmrDisabled = process.env.DISABLE_HMR === "true";
    const vite = await createServer({
      plugins: [
        {
          name: "express-middleware-ws-server",
          config() {
            return {
              server: {
                hmr: hmrDisabled ? false : { server: httpServer },
                ws: { server: httpServer },
              },
            };
          },
        },
      ],
      server: {
        middlewareMode: true,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Aegis Cloud Vault server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
