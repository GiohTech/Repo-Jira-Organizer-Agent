/**
 * Verifica se uma descrição segue o padrão "Como ..., Quero ..., Para ...".
 */
export function isStoryStandardized(descriptionText = "") {
  const clean = descriptionText.replace(/\*\*/g, "").trim();
  const hasComo = /^como\b/i.test(clean);
  const hasQuero = /\bquero\b/i.test(clean);
  const hasPara = /\bpara\b/i.test(clean);
  return hasComo && hasQuero && hasPara;
}

/**
 * Classificação heurística de prioridade quando o Gemini API Key não está configurado.
 */
function inferPriorityTier(story) {
  const cleanTitle = (story.summary || "")
    .replace(/^\[P\d+\s*·\s*Rank\s*#\d+\]\s*/i, "")
    .trim()
    .toLowerCase();
  const labels = (story.labels || []).map((l) => l.toLowerCase());

  // 1. Pré-requisitos técnicos / conexão / entrega core
  if (/conect|autentic|auth|desenvolv.*agente|codific|login|seguran/.test(cleanTitle)) {
    return { tier: "P1-Critica", jiraPriority: "Highest", score: 100, reason: "Pré-requisito técnico/funcional que desbloqueia as demais entregas." };
  }
  // 2. Estrutura macro (Épicos / Arquitetura / Discovery)
  if (/[eé]pico|arquitet|funcional|discovery/.test(cleanTitle)) {
    return { tier: "P2-Alta", jiraPriority: "High", score: 85, reason: "Valida/estrutura a camada macro do projeto (Norma A / fundação)." };
  }
  // 3. Padronização de histórias (Norma B)
  if (/hist[oó]ria|est[oó]ria|padron|como.*quero.*para/.test(cleanTitle)) {
    return { tier: "P2-Alta", jiraPriority: "High", score: 78, reason: "Valida a padronização central das histórias (Norma B)." };
  }
  // 4. Priorização do backlog (Norma C)
  if (/prioriz|backlog|rank|orden/.test(cleanTitle)) {
    return { tier: "P2-Alta", jiraPriority: "High", score: 72, reason: "Valida a priorização e ordenação de entrega do backlog (Norma C)." };
  }
  // 5. Fechamento / Resumo / Documentação
  if (/resumo|relat[oó]rio|dashboard|feedback|doc/.test(cleanTitle)) {
    return { tier: "P3-Media", jiraPriority: "Medium", score: 60, reason: "Etapa de consolidação e visibilidade após as validações principais." };
  }
  if (labels.some((l) => l.includes("p1") || l.includes("critica"))) {
    return { tier: "P1-Critica", jiraPriority: "Highest", score: 92, reason: "Item classificado como crítico pelo time." };
  }
  if (labels.some((l) => l.includes("p2") || l.includes("alta"))) {
    return { tier: "P2-Alta", jiraPriority: "High", score: 70, reason: "Item classificado como alta prioridade." };
  }
  return { tier: "P3-Media", jiraPriority: "Medium", score: 50, reason: "Item funcional padrão avaliado por valor e dependência." };
}

/**
 * Escolhe o Épico mais aderente para uma história órfã (sem parentKey).
 */
function inferBestEpic(story, epics) {
  if (!epics.length) return null;
  const text = `${story.summary} ${story.descriptionText}`.toLowerCase();

  const rules = [
    { regex: /test|valid|qa|qualidade|homolog/, matchEpic: /test|qa|valid/ },
    { regex: /desenh|arquitet|discovery|prot[oó]tip|fluxo/, matchEpic: /desenh|arquitet|discov/ },
    { regex: /desenvolv|codific|api|backend|frontend|bug|integra|agente/, matchEpic: /desenvolv|engenh|integra/ },
    { regex: /doc|deploy|github|opera|governan|public/, matchEpic: /opera|doc|public|govern/ },
  ];

  for (const rule of rules) {
    if (rule.regex.test(text)) {
      const found = epics.find((e) => rule.matchEpic.test(`${e.summary} ${e.descriptionText}`.toLowerCase()));
      if (found) return found.key;
    }
  }
  return epics[0].key;
}

/**
 * Gera uma reescrita limpa no padrão "Como, Quero, Para" preservando o texto original.
 */
function buildHeuristicStoryMarkdown(story) {
  const rawSummary = story.summary.replace(/^\[P\d+\s*·\s*Rank\s*#\d+\]\s*/i, "").trim();
  const cleanSummary = rawSummary
    .replace(/\bDesenvover\b/g, "Desenvolver")
    .replace(/\boagente\b/gi, "o agente")
    .replace(/\best[oó]rias\b/gi, "histórias");

  const text = cleanSummary.toLowerCase();
  let persona = "membro do time de produto/engenharia";
  let benefit = "entregar valor claro e rastreável no projeto";

  if (/test|valid|qa/.test(text)) {
    persona = "analista de qualidade (QA)";
    benefit = "garantir que o comportamento do sistema atende aos critérios esperados sem regressões";
  } else if (/desenvolv|codific|api|agente|integra|bug/.test(text)) {
    persona = "desenvolvedora";
    benefit = "garantir o funcionamento confiável e automatizado do sistema";
  } else if (/desenh|arquitet|discovery/.test(text)) {
    persona = "arquiteta / designer de produto";
    benefit = "alinhar tecnicamente e funcionalmente a solução antes da implementação";
  }

  const action = cleanSummary.charAt(0).toLowerCase() + cleanSummary.slice(1);
  const existing = (story.descriptionText || "").trim();

  const extraSection = existing
    ? `\n\n## Contexto e Requisitos Originais Preservados\n${existing}`
    : `\n\n## Critérios de Aceite\n1. Implementar e validar: ${cleanSummary}.\n2. Registrar evidência de validação no board do projeto.`;

  return {
    proposedSummary: cleanSummary,
    proposedDescriptionMarkdown: `**Como** ${persona},\n**Quero** ${action},\n**Para** ${benefit}.${extraSection}`,
  };
}

/**
 * Motor heurístico local (usado quando GEMINI_API_KEY não foi configurada).
 */
export function runHeuristicPlan(boardState) {
  const epicUpdates = [];
  const newEpics = [];
  const storyUpdates = [];

  // 1. Avalia Épicos existentes
  for (const epic of boardState.epics) {
    const desc = (epic.descriptionText || "").trim();
    const needsDesc = desc.length < 25;
    if (needsDesc) {
      epicUpdates.push({
        key: epic.key,
        currentSummary: epic.summary,
        proposedSummary: epic.summary,
        proposedDescriptionMarkdown: `## Objetivo do Épico\nAgrupar e estruturar as entregas relacionadas a **${epic.summary}** no projeto \`${boardState.projectKey}\`.\n\n## Função Principal no Sistema\nMacrofunção responsável por organizar todas as histórias vinculadas a ${epic.summary}.${desc ? `\n\n> Contexto original preservado: ${desc}` : ""}`,
        labels: Array.from(new Set([...(epic.labels || []), "epico"])),
        reason: "Épico sem descrição de escopo adequada.",
      });
    }
  }

  // Sugere Épico de Operação/Documentação se o projeto ainda não tiver cobertura de governança
  const hasOpsEpic = boardState.epics.some((e) =>
    /opera|doc|public|govern|deploy/i.test(`${e.summary} ${e.descriptionText}`)
  );
  if (!hasOpsEpic && boardState.epics.length > 0) {
    newEpics.push({
      summary: "Operação, Documentação e Publicação",
      descriptionMarkdown: `## Objetivo do Épico\nConsolidar documentação viva, publicação no repositório e operação contínua do projeto \`${boardState.projectKey}\`.\n\n## Função Principal no Sistema\nGovernança, modo Dry-Run, versionamento e execução recorrente do agente.`,
      labels: ["epico", "fase-operacao", "P3-Media"],
      reason: "Completa o ciclo de vida do sistema considerando o projeto todo.",
    });
  }

  // 2. Avalia Histórias (Norma A parent + Norma B Como/Quero/Para + Norma C Prioridade)
  const openBacklogStories = boardState.stories
    .filter((s) => s.statusCategory !== "done" && s.inBacklog)
    .map((s) => ({ story: s, prio: inferPriorityTier(s) }))
    .sort((a, b) => b.prio.score - a.prio.score);

  const backlogRankMap = new Map();
  openBacklogStories.forEach((entry, idx) => {
    backlogRankMap.set(entry.story.key, {
      rank: idx + 1,
      ...entry.prio,
    });
  });

  for (const story of boardState.stories) {
    const standardized = isStoryStandardized(story.descriptionText);
    const missingParent = !story.parentKey;
    const rankInfo = backlogRankMap.get(story.key);
    const prioInfo = rankInfo || inferPriorityTier(story);

    const hasPrioLabel = (story.labels || []).some((l) => /^P[1-3]-/i.test(l));
    const hasRankLabel = rankInfo
      ? (story.labels || []).includes(`backlog-rank-${rankInfo.rank}`)
      : true;

    const needsChange = !standardized || missingParent || !hasPrioLabel || !hasRankLabel;
    if (!needsChange) continue;

    const heuristicStory = standardized
      ? {
          proposedSummary: story.summary,
          proposedDescriptionMarkdown: story.descriptionText,
        }
      : buildHeuristicStoryMarkdown(story);

    const baseSummary = heuristicStory.proposedSummary.replace(/^\[P\d+\s*·\s*Rank\s*#\d+\]\s*/i, "").trim();
    const finalSummary = rankInfo
      ? `[${rankInfo.tier.split("-")[0]} · Rank #${rankInfo.rank}] ${baseSummary}`
      : baseSummary;

    const proposedParent = story.parentKey || inferBestEpic(story, boardState.epics);

    const filteredLabels = (story.labels || []).filter(
      (l) => !/^P[1-3]-/i.test(l) && !/^backlog-rank-\d+$/i.test(l)
    );
    const finalLabels = Array.from(
      new Set([
        ...filteredLabels,
        "padronizada",
        prioInfo.tier,
        ...(rankInfo ? [`backlog-rank-${rankInfo.rank}`] : []),
      ])
    );

    const changes = [];
    if (missingParent && proposedParent) changes.push(`Vincular ao Épico ${proposedParent}`);
    if (!standardized) changes.push('Padronizar descrição em "Como, Quero, Para"');
    if (!hasPrioLabel || !hasRankLabel) changes.push(`Classificar prioridade (${prioInfo.tier}${rankInfo ? ` · Rank #${rankInfo.rank}` : ""})`);

    storyUpdates.push({
      key: story.key,
      url: story.url,
      status: story.status,
      currentSummary: story.summary,
      proposedSummary: finalSummary,
      currentDescription: story.descriptionText || "(vazia)",
      proposedDescriptionMarkdown: heuristicStory.proposedDescriptionMarkdown,
      currentParentKey: story.parentKey,
      proposedParentKey: proposedParent,
      priorityTier: prioInfo.tier,
      jiraPriority: prioInfo.jiraPriority,
      backlogRank: rankInfo ? rankInfo.rank : null,
      labels: finalLabels,
      changes,
      reason: prioInfo.reason,
    });
  }

  const backlogRanking = openBacklogStories.map((entry, idx) => ({
    position: idx + 1,
    key: entry.story.key,
    url: entry.story.url,
    summary: entry.story.summary.replace(/^\[P\d+\s*·\s*Rank\s*#\d+\]\s*/i, "").trim(),
    epicKey: entry.story.parentKey || inferBestEpic(entry.story, boardState.epics) || "—",
    priorityTier: entry.prio.tier,
    jiraPriority: entry.prio.jiraPriority,
    justification: entry.prio.reason,
  }));

  return {
    engine: "heuristic-local",
    model: "Regras Locais (configure GEMINI_API_KEY para ativar Gemini AI)",
    epicUpdates,
    newEpics,
    storyUpdates,
    backlogRanking,
  };
}

/**
 * Chama a API oficial do Google Gemini (Structured JSON) para analisar e gerar o plano de organização.
 */
export async function generateOrganizationPlan(boardState, config) {
  if (!config.geminiApiKey) {
    return runHeuristicPlan(boardState);
  }

  const systemInstruction = `Você é o Jira Organizer Agent (Gemini Agent), especialista em Gestão Ágil e Engenharia de Software.
Analise o projeto Jira fornecido e retorne EXCLUSIVAMENTE um JSON válido (sem markdown wrapper) propondo ajustes segundo 3 normas:
a) Épicos: garantir Épicos bem definidos para as funções principais do sistema todo e vincular histórias órfãs ao Épico mais adequado.
b) Histórias: todas as histórias fora do padrão devem começar com "**Como** [persona],\\n**Quero** [ação],\\n**Para** [benefício]." preservando 100% dos requisitos técnicos/originais abaixo em "## Critérios de Aceite". Histórias que JÁ seguem o padrão completo e já possuem Épico + prioridade coerente NÃO precisam entrar em storyUpdates.
c) Priorização: ranquear todas as histórias abertas do backlog (inBacklog=true e statusCategory!="done") da maior para a menor prioridade (P1-Critica, P2-Alta, P3-Media) por dependências técnicas, valor de negócio e risco.

Formato EXATO do JSON de saída:
{
  "epicUpdates": [
    { "key": "PDS-4", "proposedSummary": "...", "proposedDescriptionMarkdown": "...", "labels": ["epico"], "reason": "..." }
  ],
  "newEpics": [
    { "summary": "...", "descriptionMarkdown": "...", "labels": ["epico"], "reason": "..." }
  ],
  "storyUpdates": [
    {
      "key": "PDS-8",
      "proposedSummary": "...",
      "proposedDescriptionMarkdown": "**Como** ...,\\n**Quero** ...,\\n**Para** ....\\n\\n## Critérios de Aceite\\n1. ...",
      "proposedParentKey": "PDS-7",
      "priorityTier": "P1-Critica",
      "jiraPriority": "Highest",
      "backlogRank": 1,
      "labels": ["padronizada", "P1-Critica", "backlog-rank-1"],
      "changes": ["Padronizar em Como/Quero/Para"],
      "reason": "..."
    }
  ],
  "backlogRanking": [
    { "position": 1, "key": "PDS-8", "epicKey": "PDS-7", "priorityTier": "P1-Critica", "jiraPriority": "Highest", "justification": "..." }
  ]
}`;

  const payload = {
    projectKey: boardState.projectKey,
    boardId: boardState.boardId,
    epics: boardState.epics.map((e) => ({
      key: e.key,
      summary: e.summary,
      status: e.status,
      labels: e.labels,
      descriptionText: e.descriptionText,
    })),
    stories: boardState.stories.map((s) => ({
      key: s.key,
      summary: s.summary,
      status: s.status,
      statusCategory: s.statusCategory,
      parentKey: s.parentKey,
      inBacklog: s.inBacklog,
      labels: s.labels,
      isStandardized: isStoryStandardized(s.descriptionText),
      descriptionText: s.descriptionText,
    })),
  };

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: "user", parts: [{ text: JSON.stringify(payload, null, 2) }] }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API retornou ${res.status}: ${errText}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error("Gemini API não retornou conteúdo JSON.");
  }

  const parsed = JSON.parse(rawText);
  const byKey = new Map(boardState.allIssues.map((i) => [i.key, i]));

  return {
    engine: "gemini-ai",
    model: config.geminiModel,
    epicUpdates: (parsed.epicUpdates || []).map((u) => ({
      ...u,
      currentSummary: byKey.get(u.key)?.summary || u.key,
    })),
    newEpics: parsed.newEpics || [],
    storyUpdates: (parsed.storyUpdates || []).map((u) => {
      const orig = byKey.get(u.key);
      return {
        ...u,
        url: orig?.url || `https://${boardState.site}/browse/${u.key}`,
        status: orig?.status || "",
        currentSummary: orig?.summary || u.key,
        currentDescription: orig?.descriptionText || "(vazia)",
        currentParentKey: orig?.parentKey || null,
      };
    }),
    backlogRanking: (parsed.backlogRanking || []).map((r) => {
      const orig = byKey.get(r.key);
      return {
        ...r,
        url: orig?.url || `https://${boardState.site}/browse/${r.key}`,
        summary: orig?.summary || r.key,
      };
    }),
  };
}
