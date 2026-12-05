import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyPlanToJira, runJiraOrganizerAgent } from "./agentOrchestrator.js";
import { getConfig } from "./config.js";
import { JiraConnector } from "./jiraConnector.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error("Payload muito grande."));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("JSON inválido no corpo da requisição."));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(reqPath, res) {
  const cleanPath = reqPath === "/" ? "/index.html" : reqPath.split("?")[0];
  const fullPath = path.resolve(PUBLIC_DIR, `.${cleanPath}`);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }
  const ext = path.extname(fullPath);
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(fullPath).pipe(res);
}

const config = getConfig();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (req.method === "GET" && url.pathname === "/api/config") {
      const cfg = getConfig();
      return sendJson(res, 200, {
        boardUrl: cfg.boardUrl,
        site: cfg.site,
        projectKey: cfg.projectKey,
        boardId: cfg.boardId,
        twgProfile: cfg.twgProfile,
        connectionMode: cfg.connectionMode,
        geminiEnabled: Boolean(cfg.geminiApiKey),
        geminiModel: cfg.geminiModel,
      });
    }

    if (req.method === "GET" && url.pathname === "/api/health") {
      const cfg = getConfig();
      const jira = new JiraConnector(cfg);
      const status = await jira.checkConnection();
      return sendJson(res, 200, status);
    }

    if (req.method === "POST" && url.pathname === "/api/run") {
      const body = await readBody(req);
      const result = await runJiraOrganizerAgent({
        mode: body.mode === "apply" ? "apply" : "dry-run",
        boardUrl: body.boardUrl,
        twgProfile: body.twgProfile,
        geminiApiKey: body.geminiApiKey,
      });
      return sendJson(res, 200, result);
    }

    if (req.method === "POST" && url.pathname === "/api/apply") {
      const body = await readBody(req);
      if (!body.plan) {
        return sendJson(res, 400, { ok: false, error: "Campo 'plan' é obrigatório." });
      }
      const result = await applyPlanToJira(body.plan, {
        boardUrl: body.boardUrl,
        twgProfile: body.twgProfile,
      });
      return sendJson(res, 200, result);
    }

    if (req.method === "GET") {
      return serveStatic(url.pathname, res);
    }

    sendJson(res, 405, { ok: false, error: "Method Not Allowed" });
  } catch (err) {
    console.error("[Jira Organizer Agent Error]", err);
    sendJson(res, 500, { ok: false, error: err.message || "Erro interno no agente." });
  }
});

server.listen(config.port, "127.0.0.1", () => {
  console.log(`\n🚀 Jira Organizer Agent rodando em: http://localhost:${config.port}`);
  console.log(`   Board alvo: ${config.boardUrl}`);
  console.log(`   Conexão Jira: ${config.connectionMode} (${config.connectionMode === "twg-cli" ? `profile=${config.twgProfile}` : config.site})`);
  console.log(`   Motor IA: ${config.geminiApiKey ? `Gemini (${config.geminiModel})` : "Fallback Heurístico Local (adicione GEMINI_API_KEY no .env para Gemini AI)"}\n`);
});
