import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load local env files if present (does not overwrite already-set env vars)
const loadEnvIfPresent = (filename: string) => {
  const fullPath = path.join(__dirname, filename);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(fullPath);
    } catch {
      // Ignore unreadable env file
    }
  }
};

loadEnvIfPresent(".env.local");
loadEnvIfPresent(".env");

const MODEL_NAME = "gemini-helium";
const ALLOWED_METHODS = new Set([
  "Sustitución",
  "Igualación",
  "Eliminación",
  "Gráfica",
]);
const MAX_QUERY_LENGTH = 2000;

let cachedApiKey: string | undefined;
let cachedAiClient: GoogleGenAI | null = null;

const getGeminiClient = (): GoogleGenAI => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "PLACEHOLDER_API_KEY") {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Check Settings > Secrets."
    ) as Error & { status?: number };
    err.status = 500;
    throw err;
  }
  if (!cachedAiClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return cachedAiClient;
};

const getErrorStatus = (err: unknown): number => {
  if (err && typeof err === "object") {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && status >= 400 && status <= 599) {
      return status;
    }
  }
  return 502;
};

const isValidInt = (val: unknown, min: number, max: number): val is number =>
  typeof val === "number" &&
  Number.isInteger(val) &&
  Number.isFinite(val) &&
  val !== 0 &&
  val >= min &&
  val <= max;

const isValidCoeffPair = (
  pair: unknown
): pair is { a: number; b: number } => {
  if (!pair || typeof pair !== "object") return false;
  const candidate = pair as Record<string, unknown>;
  return isValidInt(candidate.a, -12, 12) && isValidInt(candidate.b, -12, 12);
};

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === "production";
  const port = Number(process.env.PORT) || 3000;

  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.post("/api/gemini/problem", async (_req, res) => {
    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input:
          "Pick two non-zero integers x and y between -8 and 8, plus two pairs of non-zero integer coefficients (a, b) between -12 and 12 for a middle school 2x2 system of linear equations. Within each equation, a and b should share a common divisor >= 2 (for example 2 and 6, or 4 and -8) so students can practice simplifying. Make sure the two pairs are not proportional.",
        generation_config: { thinking_level: "minimal" },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              x: { type: "integer" },
              y: { type: "integer" },
              eq1: {
                type: "object",
                properties: {
                  a: { type: "integer" },
                  b: { type: "integer" },
                },
                required: ["a", "b"],
              },
              eq2: {
                type: "object",
                properties: {
                  a: { type: "integer" },
                  b: { type: "integer" },
                },
                required: ["a", "b"],
              },
            },
            required: ["x", "y", "eq1", "eq2"],
          },
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res
          .status(502)
          .json({ error: "Empty response from Gemini problem generator." });
      }

      const parsed = JSON.parse(rawText) as {
        x?: unknown;
        y?: unknown;
        eq1?: unknown;
        eq2?: unknown;
      };
      if (
        !isValidInt(parsed.x, -8, 8) ||
        !isValidInt(parsed.y, -8, 8) ||
        !isValidCoeffPair(parsed.eq1) ||
        !isValidCoeffPair(parsed.eq2)
      ) {
        return res
          .status(502)
          .json({ error: "Invalid equation parameters returned by Gemini." });
      }

      const x = parsed.x;
      const y = parsed.y;
      const eq1a = parsed.eq1.a;
      const eq1b = parsed.eq1.b;
      const eq2a = parsed.eq2.a;
      let eq2b = parsed.eq2.b;

      // Guarantee non-parallel lines: flipping eq2b with non-zero coeffs gives det = -2*eq1a*eq2b !== 0
      if (eq1a * eq2b === eq1b * eq2a) {
        eq2b = -eq2b;
      }

      return res.json({
        eq1: {
          a: eq1a,
          b: eq1b,
          c: eq1a * x + eq1b * y,
          id: 1,
        },
        eq2: {
          a: eq2a,
          b: eq2b,
          c: eq2a * x + eq2b * y,
          id: 2,
        },
      });
    } catch (err) {
      const status = getErrorStatus(err);
      const message =
        err instanceof Error ? err.message : "Failed to generate problem.";
      return res.status(status).json({ error: message });
    }
  });

  app.post("/api/gemini/tutor", async (req, res) => {
    const body = req.body as { method?: unknown; query?: unknown } | undefined;
    const rawMethod = typeof body?.method === "string" ? body.method.trim() : "";
    const rawQuery = typeof body?.query === "string" ? body.query.trim() : "";

    if (!ALLOWED_METHODS.has(rawMethod)) {
      return res.status(400).json({ error: "Invalid solving method." });
    }
    if (!rawQuery || rawQuery.length > MAX_QUERY_LENGTH) {
      return res.status(400).json({ error: "Invalid tutor question." });
    }

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: MODEL_NAME,
        input: rawQuery,
        system_instruction: `You are a helpful math tutor for middle school students learning system of equations using the ${rawMethod} method. Keep answers short, encouraging, and focused on the visual aspect of moving tiles. Language: Spanish.`,
        store: false,
      });

      const text =
        interaction.output_text?.trim() ||
        "Intenta mover las fichas para aislar una variable.";
      return res.json({ text });
    } catch (err) {
      const status = getErrorStatus(err);
      const message =
        err instanceof Error ? err.message : "Failed to reach Gemini tutor.";
      return res.status(status).json({ error: message });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
