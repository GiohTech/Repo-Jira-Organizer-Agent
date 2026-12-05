import { getConfig } from "./config.js";
import { generateOrganizationPlan, isStoryStandardized } from "./geminiEngine.js";
import { JiraConnector } from "./jiraConnector.js";

/**
 * Monta lista de alertas/pendências para o Product Owner.
 */
function buildAlerts(boardState) {
  const alerts = [];

  if (!boardState.priorityFieldEditable) {
    alerts.push({
      level: "warning",
      title: 'Campo nativo "Prioridade" desabilitado nas telas do projeto',
      detail: `As telas do projeto ${boardState.projectKey} não expõem o campo nativo Priority para edição via API. O agente aplica a priorização via labels (P1-Critica, P2-Alta, P3-Media, backlog-rank-N) e prefixo no título. Para ativar o campo nativo, habilite "Prioridade" em Configurações do projeto → Tipos de item.`,
    });
  }

  if (boardState.connectionMode === "twg-cli") {
    alerts.push({
      level: "info",
      title: "Conexão ativa via Atlassian TWG CLI",
      detail:
        "A ordem priorizada do backlog é aplicada com labels e prefixos [P1..P3 · Rank #N]. Para reordenar também o drag-and-drop (LexoRank) automaticamente, configure JIRA_EMAIL e JIRA_API_TOKEN no arquivo .env.",
    });
  }

  // Verifica Épicos ainda em "A fazer" cujas histórias filhas estão 100% concluídas
  for (const epic of boardState.epics) {
    if (epic.statusCategory === "done") continue;
    const children = boardState.stories.filter((s) => s.parentKey === epic.key);
    if (children.length > 0 && children.every((c) => c.statusCategory === "done")) {
      alerts.push({
        level: "tip",
        title: `Épico ${epic.key} ("${epic.summary}") pode ser concluído`,
        detail: `Todas as ${children.length} histórias vinculadas (${children.map((c) => c.key).join(", ")}) já estão concluídas, mas o Épico ainda está em "${epic.status}".`,
      });
    }
  }

  if (boardState.activeSprint?.goal && /\bteta\b|\begunda\b/i.test(boardState.activeSprint.goal)) {
    alerts.push({
      level: "tip",
      title: `Revisar texto do objetivo da ${boardState.activeSprint.name}`,
      detail: `O objetivo atual contém erro de digitação: "${boardState.activeSprint.goal}".`,
    });
  }

  return alerts;
}

/**
 * Calcula indicadores Antes × Depois.
 */
function computeMetrics(boardState, plan) {
  const totalStories = boardState.stories.length;
  const linkedBefore = boardState.stories.filter((s) => Boolean(s.parentKey)).length;
  const stdBefore = boardState.stories.filter((s) => isStoryStandardized(s.descriptionText)).length;
  const prioBefore = boardState.stories.filter((s) =>
    (s.labels || []).some((l) => /^P[1-3]-/i.test(l))
  ).length;

  const updatedStoryKeys = new Set(plan.storyUpdates.map((u) => u.key));
  const linkedAfter = boardState.stories.filter((s) => {
    if (s.parentKey) return true;
    const upd = plan.storyUpdates.find((u) => u.key === s.key);
    return Boolean(upd?.proposedParentKey);
  }).length;

  const stdAfter = boardState.stories.filter((s) => {
    if (isStoryStandardized(s.descriptionText)) return true;
    return updatedStoryKeys.has(s.key);
  }).length;

  const prioAfter = boardState.stories.filter((s) => {
    const hasNow = (s.labels || []).some((l) => /^P[1-3]-/i.test(l));
    return hasNow || updatedStoryKeys.has(s.key);
  }).length;

  const pct = (n, total) => (total === 0 ? 100 : Math.round((n / total) * 100));

  return {
    epicsBefore: boardState.epics.length,
    epicsAfter: boardState.epics.length + plan.newEpics.length,
    epicsUpdated: plan.epicUpdates.length,
    epicsCreated: plan.newEpics.length,
    totalStories,
    linkedBefore,
    linkedBeforePct: pct(linkedBefore, totalStories),
    linkedAfter,
    linkedAfterPct: pct(linkedAfter, totalStories),
    standardizedBefore: stdBefore,
    standardizedBeforePct: pct(stdBefore, totalStories),
    standardizedAfter: stdAfter,
    standardizedAfterPct: pct(stdAfter, totalStories),
    prioritizedBefore: prioBefore,
    prioritizedAfter: prioAfter,
    storiesToUpdate: plan.storyUpdates.length,
    backlogItemsRanked: plan.backlogRanking.length,
  };
}

/**
 * Gera resumo executivo em Markdown (útil para copiar ou exportar).
 */
function buildMarkdownSummary({ boardState, plan, metrics, alerts, appliedResults, mode }) {
  const lines = [
    `# Retorno Resumo — Jira Organizer Agent (${boardState.projectKey} · Board ${boardState.boardId})`,
    `- **Modo:** ${mode === "apply" ? "APLICADO NO JIRA" : "DRY-RUN (Prévia)"}`,
    `- **Motor:** ${plan.model}`,
    `- **Board:** ${boardState.boardUrl}`,
    "",
    "## 1. Indicadores (Antes × Depois)",
    `- **Épicos:** ${metrics.epicsBefore} → ${metrics.epicsAfter} (${metrics.epicsUpdated} atualizados, ${metrics.epicsCreated} novos)`,
    `- **Histórias vinculadas a Épicos:** ${metrics.linkedBefore}/${metrics.totalStories} (${metrics.linkedBeforePct}%) → ${metrics.linkedAfter}/${metrics.totalStories} (${metrics.linkedAfterPct}%)`,
    `- **Histórias padronizadas (Como, Quero, Para):** ${metrics.standardizedBefore}/${metrics.totalStories} (${metrics.standardizedBeforePct}%) → ${metrics.standardizedAfter}/${metrics.totalStories} (${metrics.standardizedAfterPct}%)`,
    `- **Itens ranqueados no Backlog:** ${metrics.backlogItemsRanked}`,
    "",
    "## 2. Backlog Priorizado",
    ...plan.backlogRanking.map(
      (r) => `${r.position}. **${r.key}** (${r.priorityTier} · Épico ${r.epicKey}) — ${r.summary} — _${r.justification}_`
    ),
    "",
    "## 3. Alertas e Pendências",
    ...(alerts.length
      ? alerts.map((a) => `- **${a.title}:** ${a.detail}`)
      : ["- Nenhum alerta pendente."]),
  ];

  if (appliedResults) {
    lines.push(
      "",
      "## 4. Escritas Aplicadas no Jira",
      `- Épicos criados: ${appliedResults.epicsCreated.length}`,
      `- Épicos atualizados: ${appliedResults.epicsUpdated.length}`,
      `- Histórias atualizadas: ${appliedResults.storiesUpdated.length}`
    );
  }

  return lines.join("\n");
}

/**
 * Aplica um plano previamente gerado diretamente no Jira Cloud.
 */
export async function applyPlanToJira(plan, overrides = {}) {
  const config = getConfig(overrides);
  const jira = new JiraConnector(config);
  const logs = [];
  const log = (step, message) => logs.push({ time: new Date().toISOString(), step, message });

  log("connect", `Conectando em ${config.site} (${jira.mode}) para aplicar alterações...`);
  const boardState = await jira.readBoardState();

  const appliedResults = {
    epicsCreated: [],
    epicsUpdated: [],
    storiesUpdated: [],
    rankApplied: false,
  };

  for (const epic of plan.newEpics || []) {
    log("apply", `Criando novo Épico: "${epic.summary}"...`);
    const created = await jira.createEpic({
      summary: epic.summary,
      descriptionMarkdown: epic.descriptionMarkdown,
      labels: epic.labels || ["epico"],
      priorityFieldEditable: boardState.priorityFieldEditable,
    });
    appliedResults.epicsCreated.push({ ...created, summary: epic.summary });
  }

  for (const epic of plan.epicUpdates || []) {
    log("apply", `Atualizando Épico ${epic.key}...`);
    const updated = await jira.updateWorkitem({
      key: epic.key,
      summary: epic.proposedSummary,
      descriptionMarkdown: epic.proposedDescriptionMarkdown,
      labels: epic.labels,
      priorityFieldEditable: boardState.priorityFieldEditable,
    });
    appliedResults.epicsUpdated.push(updated);
  }

  for (const story of plan.storyUpdates || []) {
    log("apply", `Atualizando História ${story.key} (${(story.changes || []).join(", ") || "normas"})...`);
    const updated = await jira.updateWorkitem({
      key: story.key,
      summary: story.proposedSummary,
      descriptionMarkdown: story.proposedDescriptionMarkdown,
      parentKey: story.proposedParentKey || undefined,
      labels: story.labels,
      priority: story.jiraPriority,
      priorityFieldEditable: boardState.priorityFieldEditable,
    });
    appliedResults.storiesUpdated.push(updated);
  }

  if ((plan.backlogRanking || []).length >= 2 && jira.mode === "rest-api") {
    log("apply", "Aplicando reordenação LexoRank no Backlog via Agile API...");
    const rankRes = await jira.rankBacklog(plan.backlogRanking.map((r) => r.key));
    appliedResults.rankApplied = rankRes.applied;
  }

  log("summary", "Releitura de verificação no Jira concluída com sucesso!");
  const refreshedBoard = await jira.readBoardState();

  return {
    ok: true,
    appliedResults,
    boardState: refreshedBoard,
    logs,
  };
}

/**
 * Executa o fluxo completo do desenho funcional:
 * Gemini Agent —Link→ Jira → Analisa → Ajusta Normas (Dry-Run ou Apply) → Retorno Resumo.
 */
export async function runJiraOrganizerAgent({ mode = "dry-run", ...overrides } = {}) {
  const startedAt = Date.now();
  const config = getConfig(overrides);
  const jira = new JiraConnector(config);
  const logs = [];
  const log = (step, message) => logs.push({ time: new Date().toISOString(), step, message });

  // Etapa 1: Link -> Jira
  log("connect", `Conectando ao Jira em ${config.site} · Projeto ${config.projectKey} · Board ${config.boardId} (via ${jira.mode})...`);
  const boardState = await jira.readBoardState();
  log(
    "analyze",
    `Leitura concluída: ${boardState.epics.length} Épico(s) e ${boardState.stories.length} História(s) encontrados.`
  );

  // Etapa 2: Analisa + Gera Plano (Normas A, B, C)
  log(
    "adjust",
    config.geminiApiKey
      ? `Analisando normas (Épicos, Como/Quero/Para, Priorização) com Gemini (${config.geminiModel})...`
      : "Analisando normas (Épicos, Como/Quero/Para, Priorização) com motor local de regras..."
  );
  const plan = await generateOrganizationPlan(boardState, config);
  const metrics = computeMetrics(boardState, plan);
  const alerts = buildAlerts(boardState);

  log(
    "adjust",
    `Plano gerado: ${plan.newEpics.length} novo(s) Épico(s), ${plan.epicUpdates.length} Épico(s) a atualizar e ${plan.storyUpdates.length} História(s) a ajustar.`
  );

  let appliedResults = null;
  let finalBoardState = boardState;

  if (mode === "apply") {
    const hasChanges =
      plan.newEpics.length > 0 || plan.epicUpdates.length > 0 || plan.storyUpdates.length > 0;
    if (hasChanges) {
      const applyOut = await applyPlanToJira(plan, overrides);
      appliedResults = applyOut.appliedResults;
      finalBoardState = applyOut.boardState;
      logs.push(...applyOut.logs);
    } else {
      log("apply", "O board já está 100% em conformidade com as 3 normas — nenhuma escrita necessária!");
      appliedResults = { epicsCreated: [], epicsUpdated: [], storiesUpdated: [], rankApplied: false };
    }
  } else {
    log("summary", "Modo Dry-Run finalizado: revise o plano abaixo e clique em 'Aplicar no Jira' quando quiser gravar.");
  }

  const markdownSummary = buildMarkdownSummary({
    boardState: finalBoardState,
    plan,
    metrics,
    alerts,
    appliedResults,
    mode,
  });

  return {
    ok: true,
    mode,
    durationMs: Date.now() - startedAt,
    boardState: finalBoardState,
    plan,
    metrics,
    alerts,
    appliedResults,
    markdownSummary,
    logs,
  };
}
