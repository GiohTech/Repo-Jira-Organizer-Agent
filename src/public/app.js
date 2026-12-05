const state = {
  mode: "dry-run",
  running: false,
  lastResult: null,
};

const els = {
  boardUrl: document.getElementById("board-url"),
  twgProfile: document.getElementById("twg-profile"),
  geminiKey: document.getElementById("gemini-key"),
  runBtn: document.getElementById("run-btn"),
  runBtnLabel: document.getElementById("run-btn-label"),
  applyBtn: document.getElementById("apply-btn"),
  copyMdBtn: document.getElementById("copy-md-btn"),
  connBadge: document.getElementById("conn-badge"),
  connText: document.getElementById("conn-text"),
  errorBanner: document.getElementById("error-banner"),
  emptyState: document.getElementById("empty-state"),
  resultsSection: document.getElementById("results-section"),
  actionBanner: document.getElementById("action-banner"),
  actionBannerText: document.getElementById("action-banner-text"),
  kpiEpics: document.getElementById("kpi-epics"),
  kpiEpicsSub: document.getElementById("kpi-epics-sub"),
  kpiLinked: document.getElementById("kpi-linked"),
  kpiLinkedSub: document.getElementById("kpi-linked-sub"),
  kpiStd: document.getElementById("kpi-std"),
  kpiStdSub: document.getElementById("kpi-std-sub"),
  kpiPrio: document.getElementById("kpi-prio"),
  kpiPrioSub: document.getElementById("kpi-prio-sub"),
  backlogTbody: document.getElementById("backlog-tbody"),
  epicsTbody: document.getElementById("epics-tbody"),
  storiesList: document.getElementById("stories-list"),
  alertsList: document.getElementById("alerts-list"),
  logsList: document.getElementById("logs-list"),
  engineChip: document.getElementById("engine-chip"),
  tabStoriesCount: document.getElementById("tab-stories-count"),
  tabAlertsCount: document.getElementById("tab-alerts-count"),
  themeToggle: document.getElementById("theme-toggle"),
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setStepper(activeStep, completed = []) {
  document.querySelectorAll(".step").forEach((el) => {
    const id = el.dataset.step;
    el.classList.remove("running", "done");
    if (completed.includes(id)) el.classList.add("done");
    else if (id === activeStep) el.classList.add("running");
  });
}

function showError(msg) {
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove("hidden");
}

function clearError() {
  els.errorBanner.classList.add("hidden");
  els.errorBanner.textContent = "";
}

function priorityTag(tier = "") {
  if (tier.startsWith("P1")) return `<span class="tag tag-p1">${esc(tier)}</span>`;
  if (tier.startsWith("P2")) return `<span class="tag tag-p2">${esc(tier)}</span>`;
  return `<span class="tag tag-p3">${esc(tier || "P3-Media")}</span>`;
}

async function init() {
  // Carrega configuração inicial
  try {
    const cfg = await fetch("/api/config").then((r) => r.json());
    els.boardUrl.value = cfg.boardUrl || "";
    els.twgProfile.value = cfg.twgProfile || "giohtech";
  } catch (err) {
    showError("Não foi possível carregar /api/config: " + err.message);
  }

  // Checa saúde da conexão com o Jira
  try {
    const health = await fetch("/api/health").then((r) => r.json());
    if (health.ok) {
      els.connBadge.className = "pill pill-ok";
      els.connText.textContent = `Conectado · ${health.site} (${health.mode})`;
    } else {
      throw new Error(health.error || "Desconectado");
    }
  } catch (err) {
    els.connBadge.className = "pill pill-err";
    els.connText.textContent = "Jira desconectado";
  }
}

function renderResult(res) {
  state.lastResult = res;
  els.emptyState.classList.add("hidden");
  els.resultsSection.classList.remove("hidden");

  const { metrics, plan, boardState, alerts, logs, appliedResults, mode, durationMs } = res;
  const totalChanges =
    (plan.newEpics?.length || 0) +
    (plan.epicUpdates?.length || 0) +
    (plan.storyUpdates?.length || 0);

  // Action Banner
  if (mode === "apply") {
    els.actionBanner.className = "banner banner-success";
    els.actionBannerText.innerHTML = `<strong>Alterações aplicadas no Jira (${(durationMs / 1000).toFixed(1)}s)!</strong> ${
      appliedResults?.epicsCreated?.length || 0
    } Épico(s) criado(s), ${appliedResults?.epicsUpdated?.length || 0} Épico(s) atualizado(s) e ${
      appliedResults?.storiesUpdated?.length || 0
    } História(s) atualizada(s).`;
    els.applyBtn.classList.add("hidden");
  } else if (totalChanges === 0) {
    els.actionBanner.className = "banner banner-success";
    els.actionBannerText.innerHTML = `<strong>Board 100% em conformidade (${(durationMs / 1000).toFixed(
      1
    )}s)!</strong> Todos os Épicos, histórias (“Como, Quero, Para”) e prioridades do projeto <strong>${esc(
      boardState.projectKey
    )}</strong> já estão organizados.`;
    els.applyBtn.classList.add("hidden");
  } else {
    els.actionBanner.className = "banner banner-info";
    els.actionBannerText.innerHTML = `<strong>Dry-Run concluído em ${(durationMs / 1000).toFixed(
      1
    )}s:</strong> encontrados <strong>${totalChanges} ajuste(s)</strong> recomendados. Revise abaixo e clique em <em>Aprovar e Aplicar no Jira</em>.`;
    els.applyBtn.classList.remove("hidden");
  }

  // KPIs
  els.kpiEpics.textContent = `${metrics.epicsBefore} → ${metrics.epicsAfter}`;
  els.kpiEpicsSub.textContent = `${metrics.epicsCreated} novo(s) · ${metrics.epicsUpdated} atualizado(s)`;

  els.kpiLinked.textContent = `${metrics.linkedBeforePct}% → ${metrics.linkedAfterPct}%`;
  els.kpiLinkedSub.textContent = `${metrics.linkedAfter} de ${metrics.totalStories} histórias com Épico`;

  els.kpiStd.textContent = `${metrics.standardizedBeforePct}% → ${metrics.standardizedAfterPct}%`;
  els.kpiStdSub.textContent = `${metrics.standardizedAfter} de ${metrics.totalStories} em Como/Quero/Para`;

  els.kpiPrio.textContent = `${metrics.backlogItemsRanked} itens`;
  els.kpiPrioSub.textContent = `Board ${boardState.boardId} (${boardState.projectKey})`;

  els.engineChip.textContent = `Motor: ${plan.model}`;
  els.tabStoriesCount.textContent = String(plan.storyUpdates.length);
  els.tabAlertsCount.textContent = String(alerts.length);

  // Backlog Ranking Table
  if (plan.backlogRanking.length === 0) {
    els.backlogTbody.innerHTML = `<tr><td colspan="6">Nenhum item aberto encontrado no backlog do Board ${esc(
      boardState.boardId
    )}.</td></tr>`;
  } else {
    els.backlogTbody.innerHTML = plan.backlogRanking
      .map(
        (r) => `
      <tr>
        <td class="nowrap"><strong>#${r.position}</strong></td>
        <td class="nowrap"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.key)}</a></td>
        <td>${esc(r.summary)}</td>
        <td class="nowrap"><code>${esc(r.epicKey)}</code></td>
        <td class="nowrap">${priorityTag(r.priorityTier)}</td>
        <td>${esc(r.justification)}</td>
      </tr>`
      )
      .join("");
  }

  // Epics Table
  const epicUpdateMap = new Map((plan.epicUpdates || []).map((u) => [u.key, u]));
  const epicRows = boardState.epics.map((e) => {
    const childCount = boardState.stories.filter((s) => s.parentKey === e.key).length;
    const hasUpdate = epicUpdateMap.has(e.key);
    const badge = hasUpdate
      ? `<span class="tag tag-p2">Atualizar escopo</span>`
      : `<span class="tag tag-ok">OK</span>`;
    return `
      <tr>
        <td class="nowrap"><a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.key)}</a></td>
        <td><strong>${esc(e.summary)}</strong></td>
        <td class="nowrap">${esc(e.status)}</td>
        <td class="nowrap">${childCount}</td>
        <td class="nowrap">${badge}</td>
      </tr>`;
  });

  for (const ne of plan.newEpics || []) {
    epicRows.push(`
      <tr>
        <td><span class="tag tag-p3">NOVO</span></td>
        <td><strong>${esc(ne.summary)}</strong></td>
        <td>A criar</td>
        <td>0</td>
        <td>${esc(ne.reason || "Novo Épico recomendado")}</td>
      </tr>`);
  }
  els.epicsTbody.innerHTML = epicRows.join("") || `<tr><td colspan="5">Nenhum Épico encontrado.</td></tr>`;

  // Stories & Diffs
  if (plan.storyUpdates.length === 0) {
    els.storiesList.innerHTML = `
      <div class="alert-card tip">
        <strong>Todas as ${boardState.stories.length} histórias já estão padronizadas!</strong>
        Nenhuma reescrita pendente — todas começam com “Como, Quero, Para”, possuem Épico pai vinculado e classificação de prioridade.
      </div>`;
  } else {
    els.storiesList.innerHTML = plan.storyUpdates
      .map(
        (u) => `
      <article class="story-item">
        <div class="story-head">
          <div>
            <a href="${esc(u.url)}" target="_blank" rel="noopener noreferrer">${esc(u.key)}</a>
            <span> · ${esc(u.proposedSummary)}</span>
          </div>
          <div>${priorityTag(u.priorityTier)}</div>
        </div>
        <div class="story-changes">
          ${(u.changes || []).map((c) => `<span class="tag tag-p3">${esc(c)}</span>`).join("")}
        </div>
        <div class="diff-grid">
          <div class="diff-box">
            <h4>Antes (${esc(u.currentParentKey || "Sem Épico")})</h4>
            <pre>${esc(u.currentDescription)}</pre>
          </div>
          <div class="diff-box">
            <h4>Depois (${esc(u.proposedParentKey || "Sem Épico")})</h4>
            <pre>${esc(u.proposedDescriptionMarkdown)}</pre>
          </div>
        </div>
      </article>`
      )
      .join("");
  }

  // Alerts
  els.alertsList.innerHTML =
    alerts.length === 0
      ? `<div class="alert-card tip"><strong>Nenhum alerta pendente.</strong></div>`
      : alerts
          .map(
            (a) => `
          <div class="alert-card ${esc(a.level || "info")}">
            <strong>${esc(a.title)}</strong>
            <span>${esc(a.detail)}</span>
          </div>`
          )
          .join("");

  // Logs
  els.logsList.innerHTML = (logs || [])
    .map((l) => {
      const hhmmss = new Date(l.time).toLocaleTimeString("pt-BR");
      return `<li>[${esc(hhmmss)}] <strong>[${esc(l.step.toUpperCase())}]</strong> ${esc(l.message)}</li>`;
    })
    .join("");
}

async function runAgent() {
  if (state.running) return;
  state.running = true;
  clearError();
  els.runBtn.disabled = true;
  els.runBtnLabel.textContent = "Executando...";

  setStepper("connect", []);
  const timer1 = setTimeout(() => setStepper("analyze", ["connect"]), 700);
  const timer2 = setTimeout(() => setStepper("adjust", ["connect", "analyze"]), 1800);

  try {
    const res = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: state.mode,
        boardUrl: els.boardUrl.value.trim(),
        twgProfile: els.twgProfile.value.trim(),
        geminiApiKey: els.geminiKey.value.trim() || undefined,
      }),
    });
    const data = await res.json();
    clearTimeout(timer1);
    clearTimeout(timer2);

    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Falha ao executar o agente.");
    }

    setStepper(null, ["connect", "analyze", "adjust", "summary"]);
    renderResult(data);
  } catch (err) {
    clearTimeout(timer1);
    clearTimeout(timer2);
    setStepper(null, []);
    showError("Erro ao executar o Jira Organizer Agent: " + err.message);
  } finally {
    state.running = false;
    els.runBtn.disabled = false;
    els.runBtnLabel.textContent = "Run Agent";
  }
}

async function applyReviewedPlan() {
  if (!state.lastResult?.plan || state.running) return;
  state.running = true;
  clearError();
  els.applyBtn.disabled = true;
  els.applyBtn.textContent = "Aplicando no Jira...";
  setStepper("adjust", ["connect", "analyze"]);

  try {
    const res = await fetch("/api/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        plan: state.lastResult.plan,
        boardUrl: els.boardUrl.value.trim(),
        twgProfile: els.twgProfile.value.trim(),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Falha ao aplicar alterações no Jira.");
    }

    setStepper(null, ["connect", "analyze", "adjust", "summary"]);
    const merged = {
      ...state.lastResult,
      mode: "apply",
      boardState: data.boardState,
      appliedResults: data.appliedResults,
      logs: [...(state.lastResult.logs || []), ...(data.logs || [])],
    };
    renderResult(merged);
  } catch (err) {
    showError("Erro ao aplicar no Jira: " + err.message);
  } finally {
    state.running = false;
    els.applyBtn.disabled = false;
    els.applyBtn.textContent = "✓ Aprovar e Aplicar no Jira";
  }
}

// Event Listeners
document.querySelectorAll(".seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
  });
});

document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

els.runBtn.addEventListener("click", runAgent);
els.applyBtn.addEventListener("click", applyReviewedPlan);

els.copyMdBtn.addEventListener("click", async () => {
  if (!state.lastResult?.markdownSummary) return;
  await navigator.clipboard.writeText(state.lastResult.markdownSummary);
  const original = els.copyMdBtn.textContent;
  els.copyMdBtn.textContent = "Copiado!";
  setTimeout(() => (els.copyMdBtn.textContent = original), 1600);
});

els.themeToggle.addEventListener("click", () => {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  document.documentElement.setAttribute("data-theme", isDark ? "light" : "dark");
});

init();
