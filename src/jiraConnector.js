import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Resolve o executável `twg` (PATH ou diretório padrão de instalação no Windows/Unix).
 */
export function resolveTwgBin(customBin = "") {
  if (customBin && fs.existsSync(customBin)) return customBin;

  const candidates = [];
  if (process.platform === "win32") {
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, "Programs", "twg", "bin", "twg.exe"));
    }
    candidates.push("twg.exe", "twg");
  } else {
    candidates.push(path.join(os.homedir(), ".local", "bin", "twg"), "twg");
  }

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate)) {
      if (fs.existsSync(candidate)) return candidate;
    } else {
      return candidate;
    }
  }
  return process.platform === "win32" ? "twg.exe" : "twg";
}

/**
 * Converte documento ADF (Atlassian Document Format) em texto legível preservando quebras e listas.
 */
export function adfToText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;

  if (node.type === "text") return node.text || "";
  if (node.type === "hardBreak") return "\n";

  if (Array.isArray(node.content)) {
    if (node.type === "orderedList") {
      return (
        node.content
          .map((item, idx) => `${idx + 1}. ${adfToText(item).trim()}`)
          .join("\n") + "\n"
      );
    }
    if (node.type === "bulletList") {
      return (
        node.content
          .map((item) => `- ${adfToText(item).trim()}`)
          .join("\n") + "\n"
      );
    }
    if (node.type === "paragraph" || node.type === "heading") {
      return node.content.map(adfToText).join("") + "\n";
    }
    return node.content.map(adfToText).join("");
  }

  return "";
}

/**
 * Converte texto Markdown simples em ADF para escrita via Jira REST API v3 direta.
 */
function markdownToAdf(md) {
  const lines = String(md || "").split(/\r?\n/);
  const content = [];
  let listItems = [];

  const flushList = () => {
    if (listItems.length > 0) {
      content.push({
        type: "orderedList",
        content: listItems.map((text) => ({
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text }] }],
        })),
      });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      content.push({
        type: "heading",
        attrs: { level: headingMatch[1].length },
        content: [{ type: "text", text: headingMatch[2] }],
      });
      continue;
    }
    const numMatch = line.match(/^\d+\.\s+(.+)$/);
    if (numMatch) {
      listItems.push(numMatch[1]);
      continue;
    }
    const bulletMatch = line.match(/^[-*]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      continue;
    }

    flushList();
    // Suporta **negrito** inline simples
    const parts = [];
    const regex = /\*\*(.+?)\*\*/g;
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(line)) !== null) {
      if (match.index > lastIndex) {
        parts.push({ type: "text", text: line.slice(lastIndex, match.index) });
      }
      parts.push({ type: "text", text: match[1], marks: [{ type: "strong" }] });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < line.length) {
      parts.push({ type: "text", text: line.slice(lastIndex) });
    }
    content.push({ type: "paragraph", content: parts.length ? parts : [{ type: "text", text: line }] });
  }
  flushList();

  return { type: "doc", version: 1, content };
}

/**
 * Conector unificado para Jira Cloud (via TWG CLI ou Jira REST API v3/Agile v1).
 */
export class JiraConnector {
  constructor(config) {
    this.config = config;
    this.twgBin = resolveTwgBin(config.twgBin);
  }

  get mode() {
    return this.config.connectionMode;
  }

  async runTwg(args) {
    const fullArgs = [
      "--mode",
      "user",
      ...args,
      "--profile",
      this.config.twgProfile,
      "--site",
      this.config.site,
      "-o",
      "json",
    ];
    try {
      const { stdout } = await execFileAsync(this.twgBin, fullArgs, {
        maxBuffer: 20 * 1024 * 1024,
        windowsHide: true,
      });
      return JSON.parse(stdout);
    } catch (err) {
      const detail = err.stdout || err.stderr || err.message;
      throw new Error(`Erro no comando twg (${args.slice(0, 3).join(" ")}): ${detail}`);
    }
  }

  async restFetch(apiPath, options = {}) {
    const url = `https://${this.config.site}${apiPath}`;
    const auth = Buffer.from(`${this.config.jiraEmail}:${this.config.jiraApiToken}`).toString("base64");
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Jira REST API ${res.status} em ${apiPath}: ${body}`);
    }
    if (res.status === 204) return { success: true };
    return res.json();
  }

  /**
   * Testa a conexão com o Jira e retorna informações básicas.
   */
  async checkConnection() {
    if (this.mode === "rest-api") {
      const me = await this.restFetch("/rest/api/3/myself");
      return {
        ok: true,
        mode: "rest-api",
        site: this.config.site,
        user: me.displayName || me.emailAddress,
      };
    }

    const res = await this.runTwg(["jira", "space", "issue-types", "--id-or-key", this.config.projectKey]);
    return {
      ok: true,
      mode: "twg-cli",
      site: this.config.site,
      projectName: res?.data?.space?.name || this.config.projectKey,
      profile: this.config.twgProfile,
    };
  }

  /**
   * Lê todas as issues do projeto (Épicos + Histórias + Tasks/Bugs) e identifica quais estão no backlog do board.
   */
  async readBoardState() {
    let issuesRaw = [];
    let backlogKeys = new Set();
    let activeSprint = null;

    if (this.mode === "rest-api") {
      const search = await this.restFetch("/rest/api/3/search/jql", {
        method: "POST",
        body: JSON.stringify({
          jql: `project = ${this.config.projectKey} ORDER BY rank ASC`,
          maxResults: 100,
          fields: ["summary", "issuetype", "status", "priority", "parent", "description", "labels"],
        }),
      });
      issuesRaw = (search.issues || []).map((i) => ({
        key: i.key,
        id: i.id,
        url: `https://${this.config.site}/browse/${i.key}`,
        summary: i.fields?.summary || "",
        issueType: i.fields?.issuetype?.name || "História",
        isEpic: (i.fields?.issuetype?.name || "").toLowerCase() === "epic" || i.fields?.issuetype?.hierarchyLevel === 1,
        status: i.fields?.status?.name || "",
        statusCategory: i.fields?.status?.statusCategory?.key || "",
        priority: i.fields?.priority?.name || "Medium",
        parentKey: i.fields?.parent?.key || null,
        labels: i.fields?.labels || [],
        descriptionText: adfToText(i.fields?.description).trim(),
      }));

      try {
        const backlog = await this.restFetch(
          `/rest/agile/1.0/board/${this.config.boardId}/backlog?maxResults=100`
        );
        for (const item of backlog.issues || []) backlogKeys.add(item.key);
      } catch {
        // Board pode não ter backlog Scrum habilitado
      }
    } else {
      const [queryRes, backlogRes, sprintRes] = await Promise.allSettled([
        this.runTwg([
          "jira",
          "workitem",
          "query",
          "--jql",
          `project = ${this.config.projectKey} ORDER BY rank ASC`,
          "--fields",
          "summary,issuetype,status,priority,parent,description,labels",
          "--limit",
          "100",
        ]),
        this.runTwg(["jira", "board", "backlog", "query", "--board-id", this.config.boardId]),
        this.runTwg(["jira", "sprint", "snapshot", "--board-id", this.config.boardId]),
      ]);

      if (queryRes.status !== "fulfilled") {
        throw queryRes.reason;
      }

      const rawList = queryRes.value?.data?.issues || [];
      issuesRaw = rawList.map((i) => ({
        key: i.key,
        id: i.id,
        url: i.url || `https://${this.config.site}/browse/${i.key}`,
        summary: i.summary || "",
        issueType: i.issuetype?.name || "História",
        isEpic: (i.issuetype?.name || "").toLowerCase() === "epic" || i.issuetype?.hierarchyLevel === 1,
        status: i.status?.name || "",
        statusCategory: i.status?.statusCategory?.key || "",
        priority: i.priority?.name || "Medium",
        parentKey: i.parent?.key || null,
        labels: i.labels || [],
        descriptionText: adfToText(i.description).trim(),
      }));

      if (backlogRes.status === "fulfilled") {
        for (const item of backlogRes.value?.data?.issues || []) {
          backlogKeys.add(item.key);
        }
      }

      if (sprintRes.status === "fulfilled" && sprintRes.value?.data?.sprint) {
        activeSprint = {
          id: sprintRes.value.data.sprint.id,
          name: sprintRes.value.data.sprint.name,
          goal: sprintRes.value.data.sprint.goal || "",
          state: sprintRes.value.data.sprint.state,
        };
      }
    }

    // Verifica se o campo nativo Priority é editável em alguma issue
    let priorityFieldEditable = false;
    const sampleIssue = issuesRaw.find((i) => !i.isEpic) || issuesRaw[0];
    if (sampleIssue) {
      priorityFieldEditable = await this.isPriorityEditable(sampleIssue.key);
    }

    const enriched = issuesRaw.map((issue, idx) => ({
      ...issue,
      inBacklog: backlogKeys.has(issue.key),
      currentOrder: idx + 1,
    }));

    return {
      site: this.config.site,
      projectKey: this.config.projectKey,
      boardId: this.config.boardId,
      boardUrl: this.config.boardUrl,
      connectionMode: this.mode,
      priorityFieldEditable,
      activeSprint,
      epics: enriched.filter((i) => i.isEpic),
      stories: enriched.filter((i) => !i.isEpic),
      allIssues: enriched,
    };
  }

  async isPriorityEditable(issueKey) {
    try {
      if (this.mode === "rest-api") {
        const meta = await this.restFetch(`/rest/api/3/issue/${issueKey}/editmeta`);
        return Boolean(meta?.fields?.priority);
      }
      const meta = await this.runTwg([
        "jira",
        "workitem",
        "field",
        "update-metadata",
        "--id",
        issueKey,
        "--include-system-fields",
      ]);
      const fields = meta?.data?.fields || [];
      return fields.some((f) => f.id === "priority" || f.key === "priority");
    } catch {
      return false;
    }
  }

  /**
   * Cria um novo Épico no projeto.
   */
  async createEpic({ summary, descriptionMarkdown, labels = [], priority, priorityFieldEditable = false }) {
    if (this.mode === "rest-api") {
      const fields = {
        project: { key: this.config.projectKey },
        issuetype: { name: "Epic" },
        summary,
        description: markdownToAdf(descriptionMarkdown),
        labels,
      };
      if (priorityFieldEditable && priority) {
        fields.priority = { name: priority };
      }
      const res = await this.restFetch("/rest/api/3/issue", {
        method: "POST",
        body: JSON.stringify({ fields }),
      });
      return { key: res.key, url: `https://${this.config.site}/browse/${res.key}` };
    }

    const tmpFile = path.join(os.tmpdir(), `jira-org-epic-${Date.now()}-${Math.random().toString(16).slice(2)}.md`);
    fs.writeFileSync(tmpFile, descriptionMarkdown || "", "utf8");
    try {
      const args = [
        "jira",
        "workitem",
        "create",
        "--space",
        this.config.projectKey,
        "--type",
        "Epic",
        "--summary",
        summary,
        "--description-file",
        tmpFile,
        "--description-format",
        "markdown",
      ];
      if (labels.length > 0) {
        args.push("--labels", labels.join(","));
      }
      if (priorityFieldEditable && priority) {
        args.push("--priority", priority);
      }
      const res = await this.runTwg(args);
      const key = res?.data?.issue?.key || res?.data?.key;
      return { key, url: `https://${this.config.site}/browse/${key}` };
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  }

  /**
   * Atualiza título, descrição, labels, épico pai e prioridade (quando editável) de uma issue existente.
   */
  async updateWorkitem({
    key,
    summary,
    descriptionMarkdown,
    parentKey,
    labels,
    priority,
    priorityFieldEditable = false,
  }) {
    if (this.mode === "rest-api") {
      const fields = {};
      if (summary) fields.summary = summary;
      if (descriptionMarkdown !== undefined) fields.description = markdownToAdf(descriptionMarkdown);
      if (parentKey) fields.parent = { key: parentKey };
      if (Array.isArray(labels)) fields.labels = labels;
      if (priorityFieldEditable && priority) fields.priority = { name: priority };

      await this.restFetch(`/rest/api/3/issue/${key}`, {
        method: "PUT",
        body: JSON.stringify({ fields }),
      });
      return { key, url: `https://${this.config.site}/browse/${key}`, success: true };
    }

    const tmpFile = path.join(os.tmpdir(), `jira-org-${key}-${Date.now()}.md`);
    if (descriptionMarkdown !== undefined) {
      fs.writeFileSync(tmpFile, descriptionMarkdown, "utf8");
    }
    try {
      const args = ["jira", "workitem", "update", "--id", key];
      if (summary) args.push("--summary", summary);
      if (descriptionMarkdown !== undefined) {
        args.push("--description-file", tmpFile, "--description-format", "markdown");
      }
      if (parentKey) args.push("--parent", parentKey);
      if (Array.isArray(labels)) args.push("--labels", labels.join(","));
      if (priorityFieldEditable && priority) args.push("--priority", priority);

      await this.runTwg(args);
      return { key, url: `https://${this.config.site}/browse/${key}`, success: true };
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  }

  /**
   * Reordena o backlog via Agile API quando em modo REST API direta.
   */
  async rankBacklog(orderedKeys) {
    if (this.mode !== "rest-api" || orderedKeys.length < 2) {
      return { applied: false, reason: "Reordenação LexoRank direta requer conexão REST API com token." };
    }
    for (let i = 1; i < orderedKeys.length; i++) {
      await this.restFetch("/rest/agile/1.0/issue/rank", {
        method: "PUT",
        body: JSON.stringify({
          issues: [orderedKeys[i]],
          rankAfterIssue: orderedKeys[i - 1],
        }),
      });
    }
    return { applied: true };
  }
}
