# Jira Organizer Agent

Sistema de agente baseado em **Gemini Agent** conectado ao board do Jira do projeto **PDS (Board 2)** para analisar, organizar e padronizar continuamente o backlog.

- **Board alvo:** https://giohtech.atlassian.net/jira/software/projects/PDS/boards/2/backlog
- **Projeto:** `PDS` · **Board ID:** `2`

---

## Normas de Organização

O agente organiza o projeto garantindo 3 pilares fundamentais:

1. **a) Épicos do Projeto Todo:** cria e organiza os Épicos refletindo as funções principais do sistema e vincula todas as histórias aos seus respectivos Épicos.
2. **b) Histórias Padronizadas:** valida e reescreve todas as histórias de desenvolvimento começando com **“Como [persona], Quero [ação], Para [benefício]”**, preservando detalhes técnicos e critérios de aceite.
3. **c) Backlog Priorizado:** classifica e ordena o backlog do `Board 2` por valor de negócio, dependências técnicas e risco.

---

## Validação: Desenho Funcional × Arquitetura Técnica

A arquitetura foi validada diretamente contra o desenho funcional (`docs/desenho-funcional.jpg`):

![Desenho Funcional do Jira Organizer Agent](docs/desenho-funcional.jpg)

| Etapa no Desenho Funcional | Correspondência na Arquitetura | Papel no Sistema |
| --- | --- | --- |
| **Gemini Agent** | Motor LLM (`Jira Organizer Agent`) | Orquestra o fluxo e executa análise semântica, escrita e priorização |
| **Link → Jira** | Conector Jira (`twg` / REST API v3 / Agile API v1) | Autentica e conecta no board `PDS · Board 2` (`/backlog`) |
| **Analisa** | Etapa 1 (`Leitura + Diagnóstico`) | Lê Épicos e Backlog atuais e identifica lacunas nos 3 pilares |
| **Agente ajusta normas** | Etapa 2 (`Normas A, B, C` + `Dry-Run`) | Cria/vincula Épicos, padroniza em *Como/Quero/Para* e ordena o backlog |
| **Retorno Resumo** | Etapa 3 (`Relatório Antes × Depois`) | Entrega resumo executivo com métricas, tabela de alterações e alertas |

---

## Visão Geral da Arquitetura

```mermaid
flowchart LR
    U[Usuário / Gatilho] -->|Prompt| A

    subgraph A[Gemini Agent · Jira Organizer Agent]
        direction TB
        S1[1. Analisa o Board PDS] --> S2A[2a. Ajusta Normas: Épicos]
        S2A --> S2B[2b. Ajusta Normas: Como, Quero, Para]
        S2B --> S2C[2c. Ajusta Normas: Priorização]
        S2C --> DR[Validação: Dry-Run / Aprovação]
        DR --> S3[3. Retorno Resumo]
    end

    A <-->|Link / Leitura e Escrita| C[Conector Jira<br/>REST v3 · Agile v1 · twg]
    C <--> J[(Jira Cloud<br/>giohtech · PDS · Board 2)]
    S3 -->|Relatório Antes/Depois| U
```

> Abra o diagrama interativo completo em [`docs/jira-organizer-agent-architecture.html`](docs/jira-organizer-agent-architecture.html) diretamente no navegador (100% standalone, funciona offline).

---

## Estrutura do Repositório

```text
Repo-Jira-Organizer-Agent/
├── README.md
├── docs/
│   ├── desenho-funcional.jpg
│   └── jira-organizer-agent-architecture.html
└── prompts/
    └── jira-organizer-agent.prompt.md
```

---

## Como Executar

1. Garanta a conexão autenticada com o Jira Cloud (`giohtech.atlassian.net`) via **Atlassian Teamwork Graph CLI (`twg`)**, MCP ou token de API.
2. Abra o prompt pronto em [`prompts/jira-organizer-agent.prompt.md`](prompts/jira-organizer-agent.prompt.md).
3. Execute o prompt no **Gemini Agent**:
   - Na primeira execução, o agente roda em **modo Dry-Run**, realiza a etapa **Analisa** e apresenta o plano de ajustes para aprovação.
   - Após confirmar (`Aprovado`), o agente aplica as normas (**a, b, c**) no board `PDS · Board 2` e devolve o **Retorno Resumo**.
