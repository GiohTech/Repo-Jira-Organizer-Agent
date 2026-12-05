# Jira Organizer Agent

Aplicação web + agente automatizado baseado em **Gemini Agent** com interface visual e botão **▶ Run Agent** para varrer, diagnosticar e organizar boards do Jira Cloud.

- **Board alvo padrão:** https://giohtech.atlassian.net/jira/software/projects/PDS/boards/2/backlog
- **Projeto:** `PDS` · **Board ID:** `2`

---

## O que o agente faz (3 Normas)

1. **a) Épicos do Projeto Todo:** mapeia as funções principais do sistema, cria/organiza Épicos com escopo claro e vincula histórias órfãs.
2. **b) Histórias Padronizadas (“Como, Quero, Para”):** valida e reescreve histórias de desenvolvimento começando com **“Como [persona], Quero [ação], Para [benefício]”**, preservando requisitos originais e critérios de aceite.
3. **c) Backlog Priorizado:** classifica e ordena o backlog considerando dependências técnicas, valor de negócio e risco, devolvendo um **Retorno Resumo** completo (*Antes × Depois*).

---

## Como Rodar Localmente (Botão "Run")

### Pré-requisitos
- **Node.js 18+** (zero dependências externas — não precisa nem de `npm install`!)
- Acesso ao Jira Cloud via **Atlassian Teamwork Graph CLI (`twg`)** (perfil `giohtech`) **ou** `JIRA_EMAIL` + `JIRA_API_TOKEN` no `.env`.
- *(Opcional)* `GEMINI_API_KEY` no `.env` (ou direto no painel *Configurações avançadas* da interface) para usar o **Gemini (`gemini-2.5-flash`)**. Sem a chave, o agente funciona imediatamente com o motor heurístico local.

### Passo a passo

```bash
git clone https://github.com/GiohTech/Repo-Jira-Organizer-Agent.git
cd Repo-Jira-Organizer-Agent
cp .env.example .env   # opcional: adicione GEMINI_API_KEY ou JIRA_API_TOKEN
npm start
```

Depois abra no navegador:

```text
http://localhost:3456
```

1. Escolha **Dry-Run (Prévia)** (recomendado) ou **Aplicar no Jira**.
2. Clique no botão **▶ Run Agent**.
3. Acompanhe o fluxo em tempo real (`Link → Jira → Analisa → Ajusta Normas → Retorno Resumo`).
4. No modo Dry-Run, revise o *diff* e clique em **✓ Aprovar e Aplicar no Jira** quando quiser gravar no board.

---

## Validação: Desenho Funcional × Arquitetura

![Desenho Funcional do Jira Organizer Agent](docs/desenho-funcional.jpg)

| Etapa no Desenho Funcional | Implementação no Código |
| --- | --- |
| **Gemini Agent** | `src/geminiEngine.js` (Gemini API `gemini-2.5-flash` + fallback heurístico local) |
| **Link → Jira** | `src/jiraConnector.js` (dual-mode: `twg` CLI ou Jira REST API v3 / Agile API v1) |
| **Analisa** | `src/agentOrchestrator.js` (`readBoardState` + diagnóstico das 3 normas) |
| **Agente ajusta normas** | `src/agentOrchestrator.js` (`Dry-Run` interativo + `applyPlanToJira`) |
| **Retorno Resumo** | `src/public/index.html` + `app.js` (KPIs Antes × Depois, tabelas, diffs, alertas e export Markdown) |

> Diagrama interativo standalone: [`docs/jira-organizer-agent-architecture.html`](docs/jira-organizer-agent-architecture.html)

---

## Estrutura do Repositório

```text
Repo-Jira-Organizer-Agent/
├── package.json
├── .env.example
├── .gitignore
├── README.md
├── docs/
│   ├── desenho-funcional.jpg
│   └── jira-organizer-agent-architecture.html
├── prompts/
│   └── jira-organizer-agent.prompt.md
└── src/
    ├── server.js               # Servidor HTTP local + endpoints /api/health, /api/run, /api/apply
    ├── config.js               # Leitura de .env e parser da URL do board Jira
    ├── jiraConnector.js        # Conector Jira Cloud (TWG CLI e REST API v3/Agile v1)
    ├── geminiEngine.js         # Motor Gemini AI + fallback determinístico
    ├── agentOrchestrator.js    # Orquestrador do fluxo completo + métricas e resumo MD
    └── public/
        ├── index.html          # Interface web com botão "▶ Run Agent"
        ├── styles.css          # Tema claro/escuro responsivo
        └── app.js              # Controle do fluxo visual, diffs e aprovação
```
