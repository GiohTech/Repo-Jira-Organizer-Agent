import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, "..");

/**
 * Carrega variáveis de um arquivo .env local sem sobrescrever variáveis já definidas no ambiente.
 */
function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnv(path.join(ROOT_DIR, ".env"));

/**
 * Extrai site, projectKey e boardId a partir de uma URL do Jira Cloud, se fornecida.
 */
export function parseJiraBoardUrl(boardUrl) {
  if (!boardUrl) return {};
  try {
    const url = new URL(boardUrl.trim());
    const site = url.hostname;
    const match = url.pathname.match(/\/projects\/([A-Za-z0-9_-]+)\/boards\/(\d+)/i);
    return {
      site,
      projectKey: match ? match[1].toUpperCase() : undefined,
      boardId: match ? match[2] : undefined,
    };
  } catch {
    return {};
  }
}

export function getConfig(overrides = {}) {
  const boardUrl =
    overrides.boardUrl ||
    process.env.JIRA_BOARD_URL ||
    "https://giohtech.atlassian.net/jira/software/projects/PDS/boards/2/backlog";

  const parsed = parseJiraBoardUrl(boardUrl);

  const site = overrides.site || parsed.site || process.env.JIRA_SITE || "giohtech.atlassian.net";
  const projectKey = (
    overrides.projectKey ||
    parsed.projectKey ||
    process.env.JIRA_PROJECT_KEY ||
    "PDS"
  ).toUpperCase();
  const boardId = String(overrides.boardId || parsed.boardId || process.env.JIRA_BOARD_ID || "2");

  const jiraEmail = overrides.jiraEmail || process.env.JIRA_EMAIL || "";
  const jiraApiToken = overrides.jiraApiToken || process.env.JIRA_API_TOKEN || "";
  const twgProfile = overrides.twgProfile || process.env.TWG_PROFILE || "giohtech";
  const twgBin = process.env.TWG_BIN || "";

  const geminiApiKey = overrides.geminiApiKey || process.env.GEMINI_API_KEY || "";
  const geminiModel = overrides.geminiModel || process.env.GEMINI_MODEL || "gemini-2.5-flash";

  return {
    port: Number(process.env.PORT || 3456),
    boardUrl,
    site,
    projectKey,
    boardId,
    jiraEmail,
    jiraApiToken,
    twgProfile,
    twgBin,
    connectionMode: jiraEmail && jiraApiToken ? "rest-api" : "twg-cli",
    geminiApiKey,
    geminiModel,
  };
}
