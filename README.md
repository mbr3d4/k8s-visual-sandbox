# ⚡ K8s Visual Sandbox — Plataforma Visual de Engenharia Kubernetes com GitOps & Agente SRE IA

Plataforma local interativa para **projetar, validar, versionar em GitOps (Gitea + ArgoCD + Kustomize), implantar, interligar múltiplos clusters (`kgateway`), depurar e auditar** arquiteturas Kubernetes reais em clusters **Kind** — unindo **Guardrails Determinísticos (`0` tokens)**, **Agente SRE IA local (`LangChain + Ollama`)** e **Auditoria LLMOps** gravada no cluster.

> 🗺️ **Acompanhe a evolução arquitetural e as próximas ondas:** [`roadmap/ROADMAP.md`](./roadmap/ROADMAP.md)  
> 📖 **Guia ilustrado da v1 (passo a passo com 18 capturas):** [`docs/TUTORIAL.md`](./docs/TUTORIAL.md)  
> 🕰️ **Versão anterior preservada:** branch [`v1-baseline`](../../tree/v1-baseline)

---

## 🔄 Evolução do Projeto: Antes (`v1-baseline`) vs Agora (`v2 — main`)

| Dimensão | Antes (`v1-baseline`) | Agora (`v2 — main`) |
| :--- | :--- | :--- |
| **Estratégia de Deploy** | `kubectl apply` imperativo direto no cluster | **GitOps Nativo por Cluster (`Gitea + ArgoCD + Kustomize`)** ao nascer, com estrutura semântica (`manifests/{platform,networking,observability,messaging,chatops,apps}`), **Pre-Commit Kustomize Gate**, Sync Waves e **Rollback seguro (`git revert`)** via Safety Gate |
| **Rede & Multi-Cluster** | Cluster único local com NodePort | **Kubernetes Gateway API (`kgateway`)** nativo + `HTTPRoute`s automáticas para Gitea/ArgoCD + **Multi-Cluster Flow N×N** (`Backend` cross-cluster, auto-provisionamento `echo-api`, **Anel Multi-Cluster RabbitMQ de 3 clusters** validado E2E) |
| **Motor de IA & Decisão** | Monólito `aiPipeline.js` (`4.597 LOC`) com motor decidindo recomendações antes da IA | **Arquitetura Modular (`server/src/ai/` — 10 módulos + Facade de `50 LOC`)** com **Core Determinístico (Sensores & Guardrails)** alimentando o **Agente IA Decisor** (recomendações + **`recommendedEdges`** automáticas no canvas + fallback seguro offline) |
| **Interação & Diagnóstico** | Apenas Popup de Avaliação + Pipeline Drawer | **Chat Co-Pilot IA embarcado** (hierarquia estrita de intenção), **Inspector 5 abas** (`Propriedades`, `IA`, `YAML` com blast-radius, **`Logs`** e **`Describe`** com análise IA on-demand) |
| **Auditoria & LLMOps** | Logs básicos de deploy em `sandbox-audit` | **Auditoria LLMOps completa** (`invoked`, `responded`, `validJson`, `timedOut`, `fallbackTriggered + motivo`, `origem das sugestões IA vs Determinístico`, metadados **GitOps/Commit SHA**, e visualizador expansível de **Prompt + Stream Bruto `<think>`** do modelo) |
| **Catálogo & UX do Canvas** | Componentes/Stacks hardcoded em `Sidebar.tsx` + layout manual | **Catálogo orientado a dados** (`client/src/catalog/registry.json` + CLI **`scripts/catalog-tool.mjs`**), botão **`Auto-Organizar`** (layout baricêntrico por faixas de stack sem colisões) e **Central de Acessos** com credenciais `admin` + `sandbox` do ArgoCD |
| **Qualidade & Testes** | Sem suíte automatizada | **`16/16` testes automatizados** (`node:test` no backend + `Vitest` no frontend) + **Pre-Delivery Gate** (`tsc --noEmit`, `vite build`, `node --check`) |

---

## ✨ Principais Capacidades Atuais (`v2`)

### 1. Canvas Visual Inteligente + Auto-Organização & Catálogo Extensível
- **Editor ReactFlow** com **`Auto-Conectar`** (incluindo descoberta semântica via `env`/`command`, `Prometheus ➔ RabbitMQ :15692 / ArgoCD / Gitea` e `HTTPRoute ➔ Deployment`) + **`Auto-Organizar`** (faixas por stack com ordenação baricêntrica para minimizar cruzamentos de linhas e enquadramento automático).
- **Catálogo de Stacks 1-Clique (`Stacks`):** Observabilidade Completa, Rocket.Chat + MongoDB (`rs0`), RabbitMQ Mensageria Completa (cards multi-item agrupados), Combo Observabilidade + Rocket.Chat e **GitOps Nativo (`Gitea + ArgoCD`)**.
- **CLI de Catálogo (`scripts/catalog-tool.mjs`):** registre novas categorias, componentes isolados e stacks completas via JSON sem editar código-fonte manualmente.

### 2. GitOps Nativo por Cluster (`Gitea + ArgoCD + Kustomize`)
- Ao criar um cluster Kind (`+ Novo`), o sandbox provisiona automaticamente:
  - **Kubernetes Gateway API + `kgateway`** (`sandbox-gateway`);
  - **Gitea interno leve (SQLite)** com repositório `cluster-manifests` pré-estruturado em pastas semânticas Kustomize (`platform/`, `networking/`, `observability/`, `messaging/`, `chatops/`, `apps/`, `overlays/`);
  - **ArgoCD (`Application/sandbox-root`)** sincronizando via **Kustomize nativo** + `HTTPRoute`s nativas (`gitea-http-route`, `argocd-server-route`) + usuários **`admin`** e **`sandbox`** (`role:admin`) via `scripts/bootstrap-argocd-users.mjs`;
  - **Pre-Commit Kustomize Gate** (`kubectl kustomize` antes do `git push`) + **Safety Rollback Gate** (`git revert <sha>` com confirmação 1-clique por padrão ou toggle `Auto-Rollback`).

### 3. Multi-Cluster Flow (`kgateway` Cross-Cluster L7)
- Descoberta automática de múltiplos clusters Kind em layout circular N×N (`Multi-Cluster`), conexão/desconexão 1-clique via `Backend` (`gateway.kgateway.dev/v1alpha1`) + `HTTPRoute` cross-cluster, teste E2E ao vivo e **Anel Multi-Cluster RabbitMQ (3 clusters)** com `Producer`/`Consumer`.

### 4. Agente SRE IA Local (`LangChain + Ollama`) + Auditoria LLMOps
- **Core Determinístico vs Agente IA Decisor:** o motor coleta fatos objetivos, guardrails rígidos (*Protocol Gate*, *Dependency Guard*, distinção `Server` vs `Worker`) e sinais candidatos; o modelo local (`Ollama`) decide recomendações, pendências e conexões (`recommendedEdges`), com fallback determinístico automático se offline.
- **Pipeline SRE em 6 Jobs SSE (`Plan + Implantar + Testar`):** `cluster-discovery` ➔ `ai-plan` (diff + 7 validações + revisão Ollama) ➔ `apply-manifests` (GitOps Gitea + Kustomize + ArgoCD Sync) ➔ `rollout-check` ➔ `integration-tests` (testes reais HTTP/AMQP/MongoDB/PromQL/kgateway) ➔ `ai-verdict`.
- **Auditoria Completa no Cluster (`namespace: sandbox-audit` + JSON local):** filtros inteligentes (`Todos`, `Full`, `Plan`, `Verify`, `Advise`, `Deploy`), card **GitOps (SHA + ArgoCD)** e painel **Auditoria LLMOps** (invocação, resposta, JSON válido, timeout, motivo de fallback, origem das sugestões e **Prompt + Stream Bruto expansível**).

### 5. Central de Acessos, Inspector 5 Abas, Chat Co-Pilot & Terminal `kubectl`
- **Central de Acessos (`Acessos`):** URLs diretas NodePort (`ONLINE`), senhas reais mascaradas (`👁`) para Grafana, RabbitMQ, Rocket.Chat, Gitea e ArgoCD (`admin` + `sandbox`), webhooks e túneis `kubectl port-forward` em 1 clique.
- **Inspector 5 Abas:** `Propriedades`, `IA`, `YAML` (edição manual com blast-radius), `Logs` e `Describe` (com diagnóstico IA sob demanda).
- **Chat Co-Pilot IA** + **Terminal `kubectl` embarcado** no rodapé.

---

## 📸 Galeria de Capturas

### 🆕 Capturas da v2 (`./imagens/` — 22 Telas HD)

![K8s Visual Sandbox v2 — Visão Geral](./imagens/v2-01.png)

![K8s Visual Sandbox v2 — Fluxo GitOps, IA & Auditoria LLMOps](./imagens/v2-10.png)

<details>
<summary><strong>📷 Ver todas as 22 capturas HD da v2 (GitOps Gitea + ArgoCD + Kustomize, Multi-Cluster, Auto-Organizar, Chat Co-Pilot, Inspector 5 Abas e Auditoria LLMOps)</strong></summary>

| # | Captura | # | Captura |
| :-: | :--- | :-: | :--- |
| **01** | ![v2-01](./imagens/v2-01.png) | **02** | ![v2-02](./imagens/v2-02.png) |
| **03** | ![v2-03](./imagens/v2-03.png) | **04** | ![v2-04](./imagens/v2-04.png) |
| **05** | ![v2-05](./imagens/v2-05.png) | **06** | ![v2-06](./imagens/v2-06.png) |
| **07** | ![v2-07](./imagens/v2-07.png) | **08** | ![v2-08](./imagens/v2-08.png) |
| **09** | ![v2-09](./imagens/v2-09.png) | **10** | ![v2-10](./imagens/v2-10.png) |
| **11** | ![v2-11](./imagens/v2-11.png) | **12** | ![v2-12](./imagens/v2-12.png) |
| **13** | ![v2-13](./imagens/v2-13.png) | **14** | ![v2-14](./imagens/v2-14.png) |
| **15** | ![v2-15](./imagens/v2-15.png) | **16** | ![v2-16](./imagens/v2-16.png) |
| **17** | ![v2-17](./imagens/v2-17.png) | **18** | ![v2-18](./imagens/v2-18.png) |
| **19** | ![v2-19](./imagens/v2-19.png) | **20** | ![v2-20](./imagens/v2-20.png) |
| **21** | ![v2-21](./imagens/v2-21.png) | **22** | ![v2-22](./imagens/v2-22.png) |

</details>

### 🖼️ Tour Base da Plataforma (`./docs/images/`)
- [Arquitetura Multi-Stack no Canvas](./docs/images/12-arquitetura-completa-multi-stack.png)
- [Pipeline SRE IA Concluída & Cards Online](./docs/images/11-pipeline-ia-concluida-acessos-cards.png)
- [Central de Acessos, URLs, Credenciais & Túneis](./docs/images/18-central-acessos-urls-credenciais.png)
- [Auditoria no Cluster (Resumo & Antes vs Depois)](./docs/images/14-auditoria-resumo-decisao-ia.png)
- [Terminal `kubectl` Embarcado](./docs/images/17-terminal-kubectl-embarcado.png)

---

## 🏗️ Arquitetura Modular Atual

```mermaid
flowchart LR
    UI["Frontend React + Vite + ReactFlow\n(localhost:3000)\nautoConnector • autoLayout • compiler • catalog"]
    API["Backend Express ESM\n(localhost:4000)\nclusterService • gitopsService • multiClusterService • auditService"]
    AI["Motor Modular IA (server/src/ai/)\nllmClient • planAnalyzer • advisors • validators\nchatAgent • logAnalyzer • e2eProbes • pipelineRunner"]
    OLLAMA["Ollama Local (LangChain)\n11434"]
    KIND["Clusters Kind Locais\nkgateway • Gitea • ArgoCD (Kustomize)\nmonitoring • messaging • chatops • sandbox-audit"]

    UI <-->|"REST + SSE Streaming"| API
    API <--> AI
    AI <-->|"ChatOllama"| OLLAMA
    API <-->|"kubectl / kind / helm / git"| KIND
```

---

## 🚀 Como Executar Localmente

### Pré-requisitos
- **Docker**, **Kind**, **kubectl**, **Helm**, **Git** e **Node.js 20+**
- **Ollama** rodando localmente (`http://127.0.0.1:11434`) com modelo configurado em `server/.env` (use `server/.env.example` como base)

### Subir a Plataforma
```bash
git clone <url-do-repositorio>
cd k8s-visual-sandbox
cp server/.env.example server/.env
./start.sh
```
- **Interface Web:** `http://localhost:3000`
- **API Backend:** `http://localhost:4000`

### Rodar Testes & Validações (Pre-Delivery Gate)
```bash
npm --prefix server test
cd client && npx tsc --noEmit && npm test && npm run build
node scripts/catalog-tool.mjs validate
```

---

## 🗺️ O Que Vamos Melhorar (Próximas Ondas do Roadmap)

Veja o plano completo em [**`roadmap/ROADMAP.md`**](./roadmap/ROADMAP.md):

| Onda | Prioridade | Próximas Entregas |
| :--- | :---: | :--- |
| **Onda 1 (Restante)** | `P0` | Extrair hooks de `client/src/App.tsx` (`useClusterSync`, `useAiAdvisor`, `useSandboxDeploy`) e concluir quebra das abas restantes do `InspectorModal.tsx`. |
| **Onda 2 — Architecture Context Engine** | `P1` | Inventário inteligente de CRDs/operadores, grafo real de dependências (`Endpoints`/`EndpointSlice` + `envFrom`) e **Cross-System Consistency Engine** (comparando Canvas ↔ Gitea ↔ ArgoCD ↔ Kubernetes API ↔ Auditoria). |
| **Onda 3 — Governança & Execução Controlada** | `P1` | **Tool Registry estruturado** no Chat Co-Pilot substituindo `if/regex` + **Safety Gate** (`Read-only` vs `Write` vs `Destructive` com confirmação na UI). |
| **Onda 4 — Operação Contínua SRE** | `P1/P2` | **Live Auto-Sync** (polling leve 5–10s com toggle ON/OFF), **Preview Diff / Dry-Run (`kubectl diff`)**, **Self-Healing multi-falha** (`CrashLoopBackOff`, `OOMKilled`, `0 Endpoints`) e **Chaos Lab** (injeção controlada de falhas). |
| **Onda 5 — Multi-Cluster Avançado & Inferência LLM** | `P2` | **LLM Inference Optimization Lab** (`E0 Baseline` ➔ `E1 GPU Runtime: FLASH_ATTENTION=1 + KV_CACHE=q8_0 + KEEP_ALIVE=30m + numCtx=4096` + métricas reais `eval_count`/`tok/s` do Ollama), links `nip.io` + header `X-Source-Cluster`, Canary Multi-Cluster, Memória Curta no Chat e RBAC (`kubectl auth can-i`). |

---

## 📄 Licença
MIT — veja [`LICENSE`](./LICENSE).
