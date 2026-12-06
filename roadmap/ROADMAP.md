# 🗺️ K8s Visual Sandbox — Roadmap Unificado 2026/2027

> **Última atualização:** `2026-12-06`  
> **Princípio Orientador:** *Primeiro garantir integridade e confiabilidade. Depois ampliar inteligência e autonomia. Por último, avançar para automação operacional e capacidades preditivas.*  
> **Marco Estratégico Atual:** `K8s Visual Sandbox — Engineering Maturity` *(de plataforma funcional para plataforma confiável de engenharia Kubernetes assistida por IA)*.

---

## 📊 1. Estado Atual — Baseline do Projeto (`2026-12-06`)

### ✅ Capacidades Já Implementadas
| Domínio | Capacidade | Estado |
| :--- | :--- | :---: |
| **Visual** | Canvas ReactFlow drag & drop, auto-conexão e compilação YAML | `[ 🟢 Implementado ]` |
| **Kubernetes** | Sincronização bidirecional com clusters Kind locais | `[ 🟢 Implementado ]` |
| **Deploy** | Pipeline SRE estilo Terraform com 6 etapas SSE | `[ 🟢 Implementado ]` |
| **Observabilidade** | Prometheus, Grafana, Alertmanager e cards multi-grupo de regras | `[ 🟢 Implementado ]` |
| **ChatOps** | Rocket.Chat, MongoDB ReplicaSet `rs0`, detecção de typos e Webhooks | `[ 🟢 Implementado ]` |
| **Gateway** | Gateway API + `kgateway` (instalação 1-clique, probes dinâmicos) | `[ 🟢 Integrado ]` |
| **GitOps Nativo** | 1 **Gitea** + 1 **ArgoCD** por cluster, Sync Waves, commit versionado + Rollback seguro (`git revert` com Safety Gate 1-clique ou Auto-Rollback) | `[ 🟢 Implementado ]` |
| **Multi-Cluster** | `Gateway`, `Backend` (`gateway.kgateway.dev/v1alpha1`) e `HTTPRoute` cross-cluster N×N | `[ 🟢 Validado E2E ]` |
| **Mensageria** | RabbitMQ agrupado + Anel Multi-Cluster (3 clusters) com `Producer`/`Consumer` | `[ 🟢 Validado E2E ]` |
| **IA Co-Pilot** | Chat Co-Pilot embarcado com hierarquia estrita de intenção | `[ 🟢 Implementado ]` |
| **Diagnóstico** | Abas `Logs` e `Describe` por card + análise IA on-demand + blast-radius de YAML manual | `[ 🟢 Implementado ]` |
| **Segurança** | Guardrails determinísticos (Protocol Gate, Dependency Guard, `Server` vs `Worker`) | `[ 🟢 Implementado ]` |
| **Auditoria** | Histórico de execuções em `ConfigMaps` (`sandbox-audit`) e JSON local | `[ 🟢 Implementado ]` |
| **Operação** | Central de Acessos, credenciais mascaradas, túneis `port-forward` e terminal `kubectl` | `[ 🟢 Implementado ]` |

### ⚠️ Débito Arquitetural Identificado (Snapshot `2026-12-05`)
| Arquivo | LOC | Prioridade | Diagnóstico |
| :--- | :---: | :---: | :--- |
| `server/src/aiPipeline.js` | `50` *(era `4.597`)* | `🟢 Resolvido` | Refatorado em Facade fina delegando para `10` módulos coesos em `server/src/ai/` |
| `client/src/App.tsx` | `2.405` | `🟠 Alta` | Próximo alvo: extrair hooks (`useClusterSync`, `useAiAdvisor`, `useSandboxDeploy`) |
| `client/src/components/InspectorModal.tsx` | `1.521` *(era `1.788`)* | `🟡 Em progresso` | Abas `SuggestionsTab`, `LogsTab` e `DescribeTab` extraídas para `client/src/components/inspector/` |
| `server/src/clusterService.js` | `1.149` | `🟡 Média` | Integração `kind`/`kubectl`/`helm`/`kgateway`, coleta de saúde, logs e describe |
| `server/src/index.js` | `514` | `🟡 Média` | Rotas Express HTTP/SSE |

### 🧠 Lições Empíricas Preservadas
1. **Híbrido (Determinístico + LLM) supera LLM puro:** Guardrails determinísticos (*Protocol Gate*, *Smart HTTP Port Resolver*, *Dependency Guard*, *Universal Observability Guard*, distinção `Server` vs `Worker`) são instantâneos e custam `0` tokens; o LLM local (`Ollama`) brilha na síntese diagnóstica e recomendações arquiteturais.
2. **Hierarquia estrita de intenção no Chat Co-Pilot:** Separar *Prioridade 1 (Consulta/Operação real no cluster)* de *Prioridade 2 (Criação no canvas apenas com verbo explícito)* elimina falsos positivos.
3. **Estado real do cluster vence inferências do canvas:** Dados sincronizados (`status.conditions`, `backendPort`, `listeners[0].port`, `readyReplicas`) sempre prevalecem sobre inferências estáticas.
4. **IA on-demand preserva GPU local e tokens:** Análises de `Logs` e `Describe` disparam apenas por clique explícito.
5. **Pre-Delivery Test Gate evita regressões silenciosas:** `vite build` não checa tipos TypeScript estritos — `npx tsc --noEmit` + `npm run build` + `node --check` + testes reais são obrigatórios.

---

## 🌊 2. Roadmap Unificado por Ondas

### Visão Estratégica
| Onda | Foco | Prioridade |
| :--- | :--- | :---: |
| **Onda 0** | Preservação, Zero-Secrets, commit e publicação (`github.com/mbr3d4`) | `✅ Concluída (v2.0.0)` |
| **Onda 1** | Fundação arquitetural (modularização backend/frontend + testes automatizados) | `🟡 Em progresso` |
| **Onda 1.5** | **Trust & Safety Hardening** (rede local, `execFile` sem shell, Safety Gate ChatOps, `AbortSignal` Ollama) | `P0 — Próxima imediata` |
| **Onda 2** | Architecture Context Engine e inteligência contextual baseada no cluster real | `P1 — Próxima evolução` |
| **Onda 3** | Governança, Tool Registry e Safety Gate (`Read-only` / `Write` / `Destructive`) | `P1 — Próxima evolução` |
| **Onda 4** | Experiência operacional contínua (Live Auto-Sync, Diff/Dry-Run, Self-Healing, Chaos Lab) | `P1/P2` |
| **Onda 5** | Multi-Cluster, Memória Curta, LLMOps, Otimização de Tokens Ollama, RBAC/NetPol e Multiagente | `P2 — Evolução` |

---

### 🔒 Onda 0 — Preservação, Publicação e Integridade (`P0 — Imediato`)
**Objetivo:** Proteger todo o trabalho já validado no working tree antes de qualquer nova onda.
- [x] Auditar o working tree completo (arquivos novos, modificados e removidos).
- [x] Executar **Zero-Secrets Gate** com **Hermes** (credenciais, tokens e dados sensíveis em manifestos, scripts e histórico).
- [x] Criar commit semântico da evolução atual (Multi-Cluster, `kgateway`, GitOps Nativo Gitea + ArgoCD + Kustomize + Rollback, Motor Modular `server/src/ai/`, Catalog Tool, Auto-Organizar, Chat Co-Pilot, Logs/Describe IA, Auditoria LLMOps).
- [x] Migrar o remote oficial para `https://github.com/mbr3d4/k8s-visual-sandbox` com SSH Deploy Key exclusiva e preservar `v1-baseline`.
- [x] Registrar baseline de build (`npx tsc --noEmit`, `npm run build`, `node --check`) e suíte de `16/16` testes automatizados.

> **Critério de conclusão:** Código preservado, publicado em `mbr3d4`, sem exposição de segredos e com baseline reproduzível.

---

### 🏗️ Onda 1 — Fundação Arquitetural e Qualidade de Engenharia (`P0 — Imediato`)
**Objetivo:** Desacoplar os monólitos e proteger os invariantes críticos com testes rápidos antes de empilhar novas features.

#### 1.1 Modularização do Motor de IA (`server/src/ai/`)
- [x] Quebrar `server/src/aiPipeline.js` (`4.597` ➔ `50` LOC Facade) preservando contratos existentes e sem dependências circulares:
  - `utils.js` — `sleep`, `normalizeChannelSlug`, `levenshteinDistance`, `stripThinkTags`, `extractJsonBlock`.
  - `llmClient.js` — comunicação com Ollama, timeouts, fallback, métricas de latência e tokens.
  - `planAnalyzer.js` — `analyzePlan`, `buildDeploymentWaves`, `detectTechnicalDebt`.
  - `reconcilers.js` — canais Rocket.Chat, remapeamento de typos e reconciliação de débito técnico.
  - `validators.js` — validação estrutural YAML, Protocol Gate (HTTP vs TCP) e `validateManualYaml` (blast-radius).
  - `advisors.js` — regras determinísticas de topologia, Dependency Guard, Observability Guard e deduplicação.
  - `chatAgent.js` — roteamento de intenções, chat e execução segura de operações no cluster.
  - `logAnalyzer.js` — diagnóstico on-demand de `Logs` e `Describe`.
  - `e2eProbes.js` — verificação pós-deploy (`Gateway`, `HTTPRoute`, `kgw-probe` dinâmico).
  - `pipelineRunner.js` — orquestração SSE (modo direto `kubectl` ou GitOps `Gitea + ArgoCD` + Safety Rollback Gate).

#### 1.2 Separação Clara de Responsabilidades: Core Determinístico vs Agente IA
- [x] **Core Determinístico (Fatos & Restrições):** estado real do cluster, erros objetivos (`severity === 'error'`), dependências obrigatórias, protocolos/portas, políticas e sinais candidatos (`candidateSignals`) encaminhados à IA sem poluir os cards previamente.
- [x] **Agente IA — Ollama (Raciocínio & Recomendações):** recebe `hardFacts` + `candidateSignals` (com ações 1-clique disponíveis) e decide autonomamente quais itens viram `tech-debt`, `integration` ou `recommendation` nos cards, descartando falsos positivos.
- [x] **Fallback Determinístico:** sinais candidatos do motor são promovidos automaticamente apenas quando o Ollama estiver offline ou fora de JSON, mantendo os guardrails rígidos sempre ativos.

#### 1.3 Modularização do Frontend
- [ ] Extrair hooks dedicados de `client/src/App.tsx`: `useClusterSync`, `useAiAdvisor`, `useSandboxDeploy`.
- [ ] Dividir `client/src/components/InspectorModal.tsx` em subcomponentes por aba: `PropertiesTab`, `AiTab`, `YamlTab`, `LogsTab`, `DescribeTab`.

#### 1.4 Testes Automatizados & Pre-Delivery Gate
- [x] Adotar `node:test` no backend (`10/10` testes passando em `server/tests/aiModules.test.js`) e `Vitest` no frontend (`6/6` testes passando em `client/src/engine/__tests__/compilerAndConnector.test.ts`).
- [x] Cobrir invariantes críticos iniciais: Facade `AiPipelineService`, `planAnalyzer` (incluindo paridade `allNamespaces`), `validators`, `gitopsService`, preservação de `backendPort` e `HTTPRoute` cross-cluster no `compiler.ts` e `Prometheus ➔ RabbitMQ :15692` no `autoConnector.ts`.
- [x] Gate obrigatório validado:
  ```bash
  npx tsc --noEmit && npm run build && node --check server/src/index.js && npm test
  ```

> **Critério de conclusão:** Modularização sem regressão funcional e suíte de testes protegendo os invariantes críticos.

---

### 🔐 Onda 1.5 — Trust & Safety Hardening (`P0 — Pós-Auditoria Estática v2.0.0`)
**Objetivo:** Fechar vulnerabilidades reais de exposição de rede, execução via shell, mutações automáticas da IA e inferência órfã no Ollama, sem burocratizar a experiência de lab local.

#### 1.5.1 PR 1 — Hardening de Runtime, Rede & Execução Sem Shell
- [ ] **Rede & Auth Local:** Bind explícito do Express em `127.0.0.1` (configurável via `HOST`), CORS restrito a `http://localhost:3000` / `http://127.0.0.1:3000` e suporte a Local Auth Token via `.env` (`X-Sandbox-Token`).
- [ ] **Zero Shell Interpolation (`execFile`):** Substituir `execAsync` interpolado por `execFile('kubectl', [...args])` em `server/src/clusterService.js` (`scaleDeployment`, `getConfigDetails`, `getServiceDetails`, etc.) e auditar chamadas em `server/src/gitopsService.js`.
- [ ] **Terminal Embutido Seguro (`/api/terminal/exec`):** Remover execução via `/bin/sh`, adotar parser de argumentos com allowlist real de subcomandos `kubectl` e implementar filtro seguro em memória no `stdout` (substituindo `| grep` sem abrir shell injection).
- [ ] **Validação Estrita de Inputs K8s:** Validar `clusterName`, `namespace` e `resourceName` contra regex RFC 1123 (`^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$`) antes de qualquer invocação de CLI.
- [ ] **Fronteira de Confiança & Build Reprodutível:** Documentar explicitamente `/var/run/docker.sock` + `network_mode: host` como Trust Boundary local para Kind e migrar `Dockerfile` para `npm ci`.

#### 1.5.2 PR 2 — Unified AI Safety Gate, Secrets Masking & Abort de Inferência
- [ ] **Safety Gate no ChatOps (`chatAgent.js`):** Ações read-only (`logs`, `get`, `describe`, `events`) continuam diretas; mutações (`rollout restart`, `scale`) passam a retornar `pendingAction` (preview do comando + alvo) exigindo confirmação explícita.
- [ ] **Aprovação 1-Clique no Canvas (`AiChatDrawer.tsx`):** Remover auto-execução imediata de `onExecuteActions(data.actions)` e exibir card de confirmação 1-clique antes de aplicar alterações no canvas ou no cluster.
- [ ] **Cancelamento Real no Ollama (`llmClient.js`):** Propagar `AbortController`/`AbortSignal` real no timeout e no evento `req.on('close')` do SSE, garantindo que a GPU/VRAM seja liberada imediatamente em timeouts ou desconexões (evitando inferência órfã).
- [ ] **Mascaramento de Credenciais na API (`getClusterEndpoints`):** Retornar senhas mascaradas por padrão na listagem de acessos e expor revelação/cópia apenas por ação explícita na Central de Acessos.

> **Critério de conclusão:** Zero execução interpolada via shell nos endpoints de API, backend isolado em loopback, nenhuma mutação de IA sem confirmação 1-clique e timeout abortando inferência real no Ollama.

---

### 🧠 Onda 2 — Architecture Context Engine e Inteligência Contextual (`P1`)
**Objetivo:** Fazer a IA compreender a infraestrutura real (capacidades, dependências e drift) antes de recomendar ou alterar qualquer recurso.

#### 2.1 Inventário Inteligente do Cluster
- [ ] Serviço de descoberta de recursos instalados, CRDs/APIs suportadas, controladores/operadores, `GatewayClass`/`Gateway`/`HTTPRoute`/`Backend`, workloads (`Deployment`/`StatefulSet`/`DaemonSet`), `Services`, `ConfigMaps` e `Secrets` (apenas metadados/referências, **nunca** valores sensíveis).

#### 2.2 Grafo Real de Dependências e Arquitetura
- [ ] Construir grafo estruturado a partir do cluster real (`Workload ➔ Service/Endpoints ➔ Gateway/HTTPRoute/Backend ➔ Remote Cluster`), não presumido pela posição dos cards.
- [ ] Cruzar `selector`, `Endpoints` e `EndpointSlice`; descobrir dependências via `env`, `command`, `args` e `envFrom`; mapear órfãos e referências inválidas.

#### 2.3 Camada de Contexto Arquitetural para a IA
- [ ] Camada independente do `aiPipeline` consumida pelo Chat Co-Pilot e pelos Advisors.
- [ ] Permitir que a IA identifique recursos já existentes antes de propor novos, distinga **fatos observados / inferências / hipóteses** e associe cada recomendação à sua evidência.

#### 2.4 Detecção de Drift, Inconsistências & Cross-System Consistency Engine
- [ ] **Cross-System Consistency Engine (5 Fontes de Verdade):** Motor reutilizável que compara continuamente `Intenção (Canvas/Plan)` ↔ `Fonte Declarativa (Gitea)` ↔ `Reconciliação (ArgoCD)` ↔ `Realidade (Kubernetes API)` ↔ `Evidência (Auditoria)`, detectando divergências e explicando matematicamente suas causas.
- [ ] Detectar `Services` sem `Endpoints` (`addresses.length === 0` ➔ marcar `health: 'error'`), `HTTPRoute`s com `ResolvedRefs=False`, `Gateway`s sem listeners funcionais e divergências entre canvas e cluster.

> **Critério de conclusão:** A IA explica a arquitetura real do cluster e fundamenta recomendações com evidências verificáveis.

---

### 🛡️ Onda 3 — Governança, Segurança e Execução Controlada (`P1`)
**Objetivo:** Garantir autonomia proporcional às permissões concedidas, bloqueando operações perigosas por interpretação equivocada.

#### 3.1 Tool Registry Estruturado
- [ ] Substituir cascatas de `if/regex` por um registry tipado de ferramentas com schema de entrada/saída, permissão declarada, timeout e log estruturado:
  - **Read-only:** `get_pods`, `get_logs`, `describe_resource`, `get_events`, `get_gateways`
  - **Write:** `restart_deploy`, `scale_deploy`, `patch_yaml`
  - **Destructive:** `delete_resource`

#### 3.2 Safety Gate (Human-in-the-Loop)
- [ ] **Read-only:** executa diretamente.
- [ ] **Write:** exibe preview do comando, diff, cluster/namespace alvo e exige confirmação explícita em 1 clique na UI.
- [ ] **Destructive:** confirmação reforçada, validação de escopo e bloqueio contra reutilização de confirmações antigas.

#### 3.3 Auditoria Enriquecida e Rastreável *(calibrada sem over-engineering)*
- [ ] Estender os registros em `sandbox-audit` / JSON local para registrar: origem da operação, intenção original, ferramenta acionada, diff antes/depois, aprovação no Safety Gate e resultado final (com exportação e retenção).

> **Critério de conclusão:** Nenhuma operação `Write` ou `Destructive` executa sem passar pelo Tool Registry + Safety Gate com registro auditável.

---

### ⚡ Onda 4 — Experiência Operacional, Sincronização e Automação SRE (`P1/P2`)
**Objetivo:** Aproximar o sandbox de uma operação SRE contínua em tempo real.

- [ ] **4.1 Live Auto-Sync (`P1`):** Polling leve de 5–10s (com toggle `Auto-Sync ON/OFF` e prevenção de requisições concorrentes) atualizando cards, arestas e alertas visuais de falha sem clique manual em *Sincronizar*.
- [ ] **4.2 Preview de Diff e Dry-Run (`P1`):** Integrar `kubectl diff` / server-side dry-run exibindo estado atual vs proposto e blast-radius antes de deploy ou auto-reparo.
- [ ] **4.3 Diagnóstico & Self-Healing Multi-Falha (`P2`):** Expandir além de `Gateway`/`HTTPRoute` para `CrashLoopBackOff`, `ImagePullBackOff`, `OOMKilled`, `Pending` (CPU/memória/PVC) e `Service` com `0` Endpoints — com diagnóstico determinístico, análise IA opcional, reparo 1-clique (via Safety Gate) e revalidação pós-reparo.
- [ ] **4.4 Modo "⚡ Chaos Lab" (`P2`):** Botão *Simular Falha* nos cards (porta inválida, selector quebrado, scale 0, matar pod) com detecção automática, diagnóstico IA, recuperação e restauração limpa do cenário.

> **Critério de conclusão:** A plataforma detecta, explica e ajuda a remediar falhas reais com rastreabilidade ponta a ponta.

---

### 🌐 Onda 5 — Multi-Cluster Avançado, LLMOps & Experimentos (`P2`)
**Objetivo:** Consolidar o diferencial de **AI Engineering / LLMOps** e capacidades avançadas de plataforma.

#### 5.1 Melhorias no Multi-Cluster Flow
- [ ] **[P1]** Portal `Acessos` com links diretos de `HTTPRoute` (`<app>.<nodeIp>.nip.io:<nodePort>`) + botão copiar `curl -H "Host: ..."`.
- [ ] **[P1]** Injeção automática de header `X-Source-Cluster` (`RequestHeaderModifier`) nas rotas cross-cluster.
- [ ] **[P1]** Badge de conexões multi-cluster carregado no boot (`App.tsx`).
- [ ] **[P1]** Inputs dedicados no `InspectorModal` para `msg-producer` / `msg-consumer` (`Target Host`, `Queue Name`, `Intervalo`).
- [ ] **[P2]** Canary / Traffic Splitting Multi-Cluster (`weight` no `HTTPRoute`).
- [ ] **[P2]** Inspeção de `envFrom` (`ConfigMap`/`Secret`) no `autoConnector.ts` (sem expor valores).
- [ ] **[P2]** Card dedicado `Backend (kgateway)` na aba `Rede`.
- [ ] **[P2]** Telemetria de CPU/RAM por cluster Kind (`docker stats --no-stream`).

#### 5.2 Memória Curta de Conversação (`P1/P2`)
- [ ] Manter os últimos 4–6 turnos resumidos no Chat Co-Pilot para follow-ups naturais (*"mostra o describe desse pod"*, *"reinicia ele"*), bloqueando execução se o referente estiver ambíguo e permitindo limpar sessão.

#### 5.3 Observabilidade do Agente na UI — LLMOps (`P2`)
- [x] Telemetria LLMOps completa na Auditoria (`AuditModal.tsx` + `sandbox-audit` ConfigMap + `summary.txt`): `invoked`, `responded`, `validJson`, `timedOut`, `fallbackTriggered` + motivo, `suggestionOrigin` (`Ollama IA` vs `Determinístico` vs `Guardrails` vs `Conexões IA`) e visualizador expansível de **Prompt + Stream Bruto (`<think>` + JSON)**.
- [ ] Exibir telemetria em tempo real (motor, latência `ms`, `tok/s` e tokens verificados do Ollama) direto nos cards/respostas do chat e do advisor.

#### 5.3.1 Laboratório de Otimização de Inferência & Tokens LLM (`LLM Inference & Token Optimization Lab` — RTX 4070 SUPER 12 GB)
> **Diagnóstico Empírico Medido (`2026-12-06`):** `qwen38-davidau-iq2m` (`26.9B`, `IQ2_M`, `Capabilities: thinking`) rodando em `19% CPU / 81% GPU` com `numCtx=8192`, `10.8 GB / 12 GB` VRAM e sem `OLLAMA_FLASH_ATTENTION` / `OLLAMA_KV_CACHE_TYPE` / `OLLAMA_KEEP_ALIVE` configurados no systemd (`ai-plan`: `169,35s`, `ai-verdict`: `37,80s`).
- [ ] **E0 — Baseline Controlado (`scripts/llm-benchmark.mjs`):** Medir `load_duration`, `prompt_eval_count`, `prompt_eval_duration`, `eval_count` (incluindo `<think>`), `eval_duration` (`tok/s`), VRAM e `% CPU/GPU` em 5 execuções idênticas.
- [ ] **E1 — GPU Runtime (0 perda de qualidade):** Testar `OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0`, `OLLAMA_KEEP_ALIVE=30m` e `OLLAMA_NUM_CTX=4096` para puxar offload de `81% ➔ ~95–100% GPU` (meta experimental: `-30%`+ de latência preservando `100%` dos critérios de qualidade).
- [ ] **E2 — Context & Prompt Cache:** Prefixos estáticos + bloco dinâmico validando reaproveitamento via `prompt_eval_duration` / cache do Ollama; acoplar `eval_count` e `prompt_eval_count` reais da API Ollama em `llmClient.js`.
- [ ] **E3 — Execution Architecture:** Levar streaming de tokens também para `ai-plan` e `ai-verdict` no `pipelineRunner.js` (mantendo `OLLAMA_NUM_PARALLEL=1` na GPU de 12 GB).
- [ ] **E4 — Otimização de Tokens & Context Engineering do Agente (Ollama):**
  - **Compressão Estrutural de Payloads:** Enviar apenas `hardFacts` e diffs compactos (removendo metadados verbosos de K8s, `managedFields` e YAML redundante), definindo orçamento máximo de tokens por etapa (`ai-plan`, `ai-advisor`, `ai-verdict`, `chat`).
  - **Progressive Retrieval no Chat & Advisors:** Injetar resumo enxuto do cluster no primeiro turno e carregar `logs`/`describe` completos apenas sob demanda.
  - **Controle de Reasoning/Thinking Budget:** Desabilitar ou limitar `<think>` em tarefas classificatórias/JSON estruturado simples, reservando raciocínio longo para RCA e revisão arquitetural.
  - **Model Routing (Leve vs Pesado):** Permitir configurar um modelo rápido (ex: `7B/8B`) para triagem/chat ágil e um modelo de raciocínio maior para planos/diagnósticos complexos.

#### 5.4 RBAC & NetworkPolicy Assistidos pelo Cluster (`P2`)
- [ ] Cards visuais para `ServiceAccount`, `Role`/`ClusterRole`, `RoleBinding` e `NetworkPolicy`.
- [ ] Validar permissões efetivas delegando ao **`kubectl auth can-i`** real do cluster (sem reimplementar simulador RBAC em JS) e explicar bloqueios de política com apoio da IA.

#### 5.5 Arquitetura Multiagente — Coordenador & Especialistas no Ollama (`P2 — Benchmark`)
- [ ] Evoluir do agente único para uma arquitetura enxuta de **múltiplos agentes especializados sob demanda** (**1 Coordenador Determinístico/Supervisor ➔ Especialista certo**):
  - **Architect Agent:** topologia visual, acoplamento de stacks, dependências e anti-patterns.
  - **Security & Policy Agent:** RBAC, `NetworkPolicy`, Zero-Secrets e hardening de manifestos.
  - **SRE & Troubleshooting Agent:** correlação de `Logs`, `Describe`, eventos, RCA e planos de self-healing.
  - **GitOps & Release Agent:** auditoria de diffs, Kustomize, sync waves, drift e estratégia de rollback.
- [ ] **Model Routing por Papel:** Associar modelos Ollama distintos conforme a complexidade do especialista (reduzindo tokens e latência sem sacrificar profundidade) e integrar cada agente ao `Tool Registry` (Onda 3) com escopo mínimo de ferramentas.
- [ ] **Gate científico:** Só promover para modo padrão se o benchmark real demonstrar ganho de precisão que justifique o acréscimo de latência/tokens frente ao agente único.

---

## 🕳️ 3. Matéria Escura — Gaps Mapeados

| # | Gap | Risco | Investigação / Ação |
| :-: | :--- | :--- | :--- |
| **1** | **Drift de `Endpoints`** | `Service` aparenta saudável mas retorna `503` sem tráfego | Cruzar `Endpoints`/`EndpointSlice` no `clusterService.js` |
| **2** | **Monólito IA (`4.435` LOC)** | Regressões silenciosas e alto acoplamento | `✅ Resolvido na Onda 1.1` (`server/src/ai/` + `10/10` testes) |
| **3** | **Canvas vs Cluster** | Diagnósticos baseados em inferência obsoleta | Garantir precedência absoluta do cluster real |
| **4** | **Segurança de execução** | Ações indevidas disparadas pelo chat | Tool Registry + Safety Gate (Onda 3) |
| **5** | **Qualidade da auditoria** | Histórico sem intenção/ferramenta/aprovação | Enriquecer payload de auditoria (Onda 3.3) |
| **6** | **Falha parcial multi-cluster** | Difícil isolar origem vs destino | Header `X-Source-Cluster` + probes ponta a ponta |
| **7** | **Dependências indiretas** | Grafo incompleto | Estender descoberta para `envFrom` e volumes |
| **8** | **Contexto da IA** | Recomendações desconectadas do cluster instalado | Architecture Context Engine (Onda 2) |
| **9** | **Observabilidade da IA** | Sem visibilidade de custo/latência real | Instrumentação LLMOps na UI (Onda 5.3) |
| **10** | **Cobertura de testes** | Quebras invisíveis entre refatorações | `node:test` + `Vitest` + Pre-Delivery Gate (Onda 1.4) |
| **11** | **Exposição de rede & Shell Injection** | Bind `0.0.0.0` + `cors()` + `execAsync` interpolado | Bind `127.0.0.1`, CORS restrito, `execFile` sem shell (Onda 1.5) |
| **12** | **Inferência órfã & Budget de tokens** | `Promise.race` não aborta Ollama + payloads verbosos | `AbortSignal` real (Onda 1.5) + Context/Token Optimization `E0–E4` (Onda 5.3.1) |

---

## 🏛️ 4. Invariantes Arquiteturais do Projeto

1. **Cluster é a fonte da verdade:** dados reais do Kubernetes prevalecem sobre inferências estáticas do canvas.
2. **Determinismo antes de inferência:** validações estruturais e restrições rígidas nunca dependem de LLM.
3. **IA não é autoridade de execução:** toda ação de escrita/destruição passa por validação e autorização explícita.
4. **Nenhuma recomendação sem contexto:** considerar capacidades instaladas, dependências e políticas reais do ambiente.
5. **Diagnóstico baseado em evidências:** distinguir sempre fatos observados, inferências e hipóteses.
6. **Inferência sob demanda:** evitar consumo desnecessário de GPU local e tokens.
7. **Operações rastreáveis:** toda alteração registra intenção, diff, aprovação e resultado verificável.
8. **Compatibilidade retroativa:** refatorações não removem funcionalidades existentes sem decisão explícita.
9. **Falha segura:** se o LLM estiver offline, os guardrails determinísticos continuam operando integralmente.
10. **Testabilidade obrigatória:** toda entrega exige verificação real (typecheck, build, testes e evidência E2E).
11. **Execução sem shell e fronteira de rede local:** comandos `kubectl`/`git` devem usar `execFile` com argumentos validados (nunca interpolação shell) e a API local deve escutar em loopback (`127.0.0.1`) por padrão.

---

## 🎯 5. Matriz Consolidada de Prioridades

| Prioridade | Entrega | Onda | Dependência |
| :---: | :--- | :---: | :---: |
| `P0.1` | Zero-Secrets, commit semântico e publicação em `github.com/mbr3d4` | Onda 0 | Nenhuma |
| `P0.2` | Modularização de `aiPipeline.js` + separação Core vs IA | Onda 1 | `P0.1` |
| `P0.3` | Testes automatizados (`node:test` + `Vitest`) e Pre-Delivery Gate | Onda 1 | `P0.2` |
| `P0.4` | Modularização do Frontend (`App.tsx` hooks + `InspectorModal` tabs) | Onda 1 | `P0.3` |
| `P0.5` | **Trust & Safety PR 1:** Bind `127.0.0.1`, CORS restrito, `execFile` sem shell & validação K8s | Onda 1.5 | `P0.3` |
| `P0.6` | **Trust & Safety PR 2:** Safety Gate 1-clique no ChatOps/Canvas, `AbortSignal` Ollama & Secrets Masking | Onda 1.5 | `P0.5` |
| `P1.1` | Live Auto-Sync (polling leve 5–10s com toggle ON/OFF) | Onda 4 | `P0.3` |
| `P1.2` | Tool Registry estruturado + Safety Gate completo (`Read`/`Write`/`Delete`) | Onda 3 | `P0.6` |
| `P1.3` | Architecture Context Engine (Inventário + Grafo Real + Contexto IA) | Onda 2 | `P0.2` |
| `P1.4` | Detecção de `Endpoints` vazios, drift visual & Cross-System Consistency Engine | Onda 2 | `P0.3` |
| `P1.5` | Preview de Diff / Dry-Run (`kubectl diff`) | Onda 4 | `P1.2` |
| `P1.6` | Melhorias P1 do Multi-Cluster (`nip.io`, `X-Source-Cluster`, badge boot, inputs RabbitMQ) | Onda 5 | `P0.3` |
| `P1.7` | **Otimização de Inferência & Tokens Ollama (`E0–E4`)** — GPU offload, compressão de contexto e budget | Onda 5 | `P0.6` |
| `P2.1` | Self-Healing Multi-Falha (`CrashLoop`, `OOMKilled`, `Pending`, `0 Endpoints`) | Onda 4 | `P1.2` + `P1.3` |
| `P2.2` | Modo Chaos Lab (injeção controlada + recuperação) | Onda 4 | `P1.1` + `P2.1` |
| `P2.3` | Observabilidade LLMOps na UI + Memória Curta no Chat | Onda 5 | `P0.2` |
| `P2.4` | RBAC (`kubectl auth can-i`) e `NetworkPolicy` visuais | Onda 5 | `P1.2` |
| `P2.5` | Canary / Traffic Splitting Multi-Cluster + `Backend` card + `docker stats` | Onda 5 | `P0.3` |
| `P2.6` | **Arquitetura Multiagente no Ollama** (`Architect`, `Security`, `SRE`, `GitOps` + Model Routing) | Onda 5 | `P1.2` + `P1.3` + `P1.7` |

---

## 📈 6. Métricas Objetivas de Evolução (Enxutas e Automatizáveis)

| Indicador | Como será medido na prática |
| :--- | :--- |
| **Test & Build Health** | `100%` pass em `npx tsc --noEmit`, `npm run build`, `node:test` e `Vitest` |
| **Token & Latency Efficiency** | Ratio `Determinístico (0 tokens)` vs `Ollama Local` + latência (`ms`) exibidos na UI (LLMOps) |
| **Guardrail Hit Rate** | Violações reais bloqueadas antes do apply (`Protocol Gate`, `Dependency Guard`, `Safety Gate`) |
| **E2E & Repair Success Rate** | Taxa de aprovação dos probes pós-deploy (`kgw-probe`, RabbitMQ, Observabilidade) e pós-reparo |

---

## 📁 7. Governança Enxuta de Documentação

Para evitar *doc sprawl* (arquivos vazios ou desatualizados), a governança fica concentrada em **documentação viva e mínima**:
- [`roadmap/ROADMAP.md`](./ROADMAP.md) — fonte única de verdade (Baseline, Ondas, Invariantes, Matéria Escura, Prioridades e Métricas).
- `roadmap/ARCHITECTURE.md` — criado **após a Onda 1**, documentando a arquitetura modular final (`server/src/ai/` + hooks do frontend).
- **Histórico de execução:** mantido nativamente pelo **Git log semântico** e pelo **Diário Obsidian** (`docs/journal/`), sem duplicação manual.
- **Regra de conclusão:** nenhuma tarefa é marcada como `[x]` apenas por criar código — exige testes passando e evidência verificada.
