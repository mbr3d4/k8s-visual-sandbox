# ⚡ K8s Visual Sandbox (com Agente SRE IA embarcado)

Plataforma visual interativa para projetar, validar, implantar, testar e auditar arquiteturas **Kubernetes** reais em clusters locais **Kind** — com **Agente SRE IA embarcado (LangChain + Ollama local)**, **Terraform-style Plan**, **Testes E2E automatizados**, **Auditoria gravada no cluster** e **Central de Acessos com credenciais e túneis `localhost`**.

> 📖 **Quer um passo a passo prático e ilustrado de ponta a ponta (com 18 capturas de tela)?** Leia o [**Tutorial Completo (docs/TUTORIAL.md)**](./docs/TUTORIAL.md).

---

## 📸 Tour Visual pela Plataforma

### 1. Arquitetura Completa Multi-Stack no Canvas (Observabilidade + Rocket.Chat/MongoDB + RabbitMQ Agrupado)
Combine stacks inteiras em 1 clique pelo catálogo lateral (**Stacks**): **Rocket.Chat + MongoDB ReplicaSet (`rs0`)** já online (`1/1 Ready`, URL clicável `172.18.0.2:31024` + `🔑 admin`), **Observabilidade** (`cluster-alert-rules` e `cluster-record-rules` multi-grupo, Alertmanager, Prometheus e Grafana) e **RabbitMQ** agrupado (`rabbitmq-vhosts`, `rabbitmq-users` [app/monitoring], `rabbitmq-exchanges`, `rabbitmq-queues` com bindings explícitos e `rabbitmq-policies`).

![Arquitetura Completa Multi-Stack no Canvas](./docs/images/12-arquitetura-completa-multi-stack.png)

### 2. Pipeline SRE IA `CONCLUÍDO (100% TESTES OK)` & Acessos Clicáveis nos Cards
Todos os **6 jobs da pipeline** aprovados (`Inspeção` ➔ `Terraform Plan & IA` ➔ `Deploy em Ondas` ➔ `Rollout` ➔ `Testes E2E` ➔ `Parecer Final IA`). Assim que os testes passam, cada card implantado exibe seu status `1/1 Ready`, o link clicável direto (`↗ 172.18.0.2:31024`) com bolinha verde `ONLINE`, botão `🔑 admin` / `Acesso`, e o contador no botão **`Acessos`** do Header.

![Pipeline SRE IA Concluída com Acessos nos Cards](./docs/images/11-pipeline-ia-concluida-acessos-cards.png)

### 3. Central de Acessos, URLs, Credenciais (com Olhinho `👁`) & Túneis `localhost`
Descubra em tempo real todos os serviços online do cluster (`Alertmanager`, `Grafana`, `Prometheus`, `RabbitMQ Management` com usuários `admin`, `app` e `monitoring`, `Rocket.Chat` + webhooks e `MongoDB`), com botão **`Abrir ↗`**, senhas protegidas por **olhinho (`👁`)**, atalhos rápidos (`/targets`, `/explore`), **`Copiar Resumo`** em Markdown e botão 1-clique **`Túnel localhost:<porta>`**.

![Central de Acessos, URLs e Credenciais](./docs/images/18-central-acessos-urls-credenciais.png)

### 4. Agente Especialista IA em Streaming ao Vivo & Detecção Cross-Stack (Canais Rocket.Chat + Métricas RabbitMQ)
Acompanhe o **stream de tokens em tempo real** do modelo local Ollama (`qwen38-davidau-iq2m`), as 5 etapas da análise, a ordem topológica de instalação e as detecções cross-stack — como a coleta automática de métricas do `rabbitmq-broker` na porta `:15692` pelo Prometheus e a criação automática dos canais `#alertas-criticos` e `#alertas-warning` + Incoming Webhooks no Rocket.Chat.

![Popup Avaliação IA com Stream ao Vivo de Tokens](./docs/images/06-popup-ia-streaming-tokens.png)

![Popup Avaliação IA Cross-Stack - RabbitMQ e Canais Rocket.Chat](./docs/images/13-popup-ia-cross-stack-canais-rabbitmq.png)

### 5. Auditoria Completa Gravada no Cluster (`namespace: sandbox-audit`)
Toda execução é salva automaticamente em `ConfigMaps` no cluster (`sandbox-audit`) + espelho JSON local, com abas **Resumo & Decisão IA** (incluindo comando `kubectl get cm` copiável), **Antes vs Depois** (snapshot `0 ➔ 5 recursos` + saída real do `kubectl apply`), **Validações & Testes (`O quê / Como / Por quê`)**, **Logs & JSON** e exportação `.json` / `.txt`.

![Auditoria no Cluster - Resumo e Decisão IA](./docs/images/14-auditoria-resumo-decisao-ia.png)

![Auditoria no Cluster - Antes vs Depois](./docs/images/15-auditoria-antes-vs-depois.png)

### 6. Terminal `kubectl` Embarcado no Rodapé
Execute comandos `kubectl`, `kind` e `ollama` direto da interface com `Auto --context` travado no cluster ativo e atalhos rápidos (`get pods -A`, `get svc -A`, `get nodes`, `get ns`, `audits`, `events`, `ollama list`).

![Terminal kubectl Embarcado no Rodapé](./docs/images/17-terminal-kubectl-embarcado.png)

---

## ✨ Principais Funcionalidades

### 1. Canvas Visual Drag & Drop + Catálogo de Stacks Prontas
- **Editor visual em ReactFlow** com auto-conexão inteligente, visualização de YAML individual/completo e sincronização bidirecional com o cluster real (`Sincronizar`).
- **Catálogo dedicado de Stacks (`Stacks`)** para subir ou combinar arquiteturas em 1 clique:
  - **Observabilidade Completa**: Prometheus (`:9090`), Alertmanager (`:9093`), Grafana (`:3000`) com datasource provisionado e cards multi-grupo de `PrometheusRule` e `RecordingRule`.
  - **ChatOps (Rocket.Chat + MongoDB)**: Rocket.Chat (`:3000`), MongoDB em modo **ReplicaSet (`rs0`)** com inicialização automática e Webhook de alertas.
  - **RabbitMQ Mensageria Completa**: Broker Management (`:5672` AMQP / `:15672` UI / `:15692` Prometheus) com `definitions.json` compilado automaticamente e hash `SHA-256` nativo para usuários.
  - **Combo Observabilidade + Rocket.Chat**: integração completa de alertas roteados por canal.

### 2. Cards Únicos Multi-Grupo / Multi-Item (sem poluição no canvas)
- **`cluster-alert-rules` (`PrometheusRule`)**: 1 único card com **múltiplos grupos (`+ Novo Grupo`)**, alertas ilimitados (`+ Regra`), busca/filtro e **decisão do canal Rocket.Chat por alerta** (ex.: `#alertas-criticos`, `#alertas-warning`).
- **`cluster-record-rules` (`RecordingRule`)**: 1 único card com múltiplos grupos, `interval` por grupo e regras PromQL ilimitadas.
- **RabbitMQ Agrupado (5 cards únicos)**:
  - **`rabbitmq-vhosts`**: múltiplos Virtual Hosts (`quorum`/`classic`, tracing).
  - **`rabbitmq-users`**: múltiplos usuários (`app`, `monitoring` read-only, `management`, `policymaker`, `administrator`), múltiplos VHosts por usuário e **ícone de olhinho (`👁`) para ocultar/exibir senhas**.
  - **`rabbitmq-exchanges`**: múltiplas Exchanges (`topic`, `direct`, `fanout`, `headers`) com autocomplete de VHosts.
  - **`rabbitmq-queues`**: múltiplas Filas com **vínculos explícitos (`Exchange ➔ Routing Key`)**, DLX e TTL.
  - **`rabbitmq-policies`**: múltiplas Policies por VHost e regex com editor `definition`.

### 3. Agente SRE IA Embarcado (LangChain + Ollama Local)
- **Pipeline estilo Terraform (6 Jobs com streaming SSE em tempo real)**:
  1. `cluster-discovery`: inspeciona o estado real do cluster (`Nodes`, `Deployments`, `Services`, `ConfigMaps`, `Secrets`).
  2. `ai-plan`: gera diff `+ criar` / `~ atualizar` / `! bloqueio`, executa **8 validações auditáveis (`O quê / Como / Por quê / Evidências`)** — sintaxe YAML, duplicidades, namespaces, dependências, volumes/ConfigMaps, rede/Services, **ordem topológica em ondas** e **canais Rocket.Chat** — e solicita revisão arquitetural ao modelo local via LangChain.
  3. `apply-manifests`: aplica os manifestos em **ondas por dependência** (Fundação ➔ Dados/Brokers ➔ Apps/Coletores ➔ Dashboards), aguarda base pronta (`MongoDB rs0 PRIMARY`), provisiona canais/webhooks faltantes e reconcilia **pendências técnicas** em recursos já instalados (incluindo `rollout restart` quando ConfigMaps `subPath` mudam).
  4. `rollout-check`: valida `kubectl rollout status` de cada workload.
  5. `integration-tests`: testes reais dentro do cluster com **retry/backoff progressivo** (MongoDB `rs0`, API Rocket.Chat, Alertmanager + conectividade HTTP ao Rocket.Chat, Prometheus targets/regras/séries `up`, Grafana datasource/proxy PromQL, filas/exchanges/usuários RabbitMQ e canais/webhooks no Rocket.Chat).
  6. `ai-verdict`: parecer final da IA — **a pipeline só conclui como `PASSED` após 100% dos testes passarem**.
- **Detecção Inteligente de Typos & Auto-Criação de Canais Rocket.Chat**:
  - Consulta os canais reais no MongoDB do Rocket.Chat (`rocketchat_room`).
  - Se um alerta apontar para `#alertas-criticos` mas `#alerta-criticos` já existir (distância Levenshtein ≤ 2 / similaridade ≥ 78%), a IA detecta o typo, remapeia os manifestos (`PrometheusRule` + `alertmanager.yml`) e atualiza os cards no canvas com 1 clique.
  - Se o canal for genuinamente novo (ex.: `#alertas-warning`), a IA cria automaticamente o canal + Incoming Webhook no Rocket.Chat e configura a rota no Alertmanager.
- **Avaliação Contínua por Card (`✨ N`) & Popup de Análise IA**: badges visíveis direto em cada card e janela flutuante com logs em tempo real e stream de tokens do Ollama.

### 4. Central de Acessos (`🌐 Acessos`), Auditoria no Cluster & Terminal `kubectl`
- **Central de Acessos, URLs & Credenciais**: descobre automaticamente URLs clicáveis diretas (`http://<kind-node-ip>:<nodePort>`) com status `ONLINE`, usuários/senhas (com olhinho `👁` e cópia em 1 clique), webhooks ativos do Rocket.Chat, atalhos rápidos (`/targets`, `/alerts`, `/explore`), **túneis `kubectl port-forward` gerenciados em 1 clique (`localhost:<porta>`)** e exportação em Markdown. Também aparece **dentro de cada card**, no **Inspector** e ao final da **Pipeline IA**.
- **Auditoria Persistida no Cluster (`Auditoria`)**: cada execução (Plan, Deploy, Verify, Advise) grava o estado **antes/depois**, diff de mudanças, decisões da IA, resultados de testes e logs completos em `ConfigMaps` no namespace dedicado `sandbox-audit` (+ espelho JSON local), consultáveis via modal dedicado.
- **Terminal `kubectl` Embarcado**: barra retrátil no rodapé com contexto travado no cluster ativo (`--context kind-<cluster>`) e atalhos rápidos (`get pods -A`, `get svc -A`, `get nodes`, `events`, `ollama list`).

---

## 🏗️ Arquitetura do Projeto

```mermaid
flowchart LR
    UI["Frontend React + Vite + ReactFlow\n(localhost:3000)"]
    API["Backend Node.js Express ESM\n(localhost:4000)"]
    OLLAMA["Ollama Local (LangChain)\nqwen38-davidau-iq2m (11434)"]
    KIND["Cluster Kind Local\n(monitoring / chatops / messaging / sandbox-audit)"]

    UI <-->|"REST + SSE Streaming"| API
    API <-->|"LangChain ChatOllama"| OLLAMA
    API <-->|"kubectl / kind / port-forward"| KIND
    UI -.->|"URLs diretas NodePort / localhost"| KIND
```

### Estrutura de Pastas

```text
k8s-visual-sandbox/
├── client/                         # Frontend React + TypeScript + Vite + Tailwind + ReactFlow
│   └── src/
│       ├── components/
│       │   ├── AccessPortalModal.tsx      # Central de Acessos, URLs, Credenciais & Port-Forward
│       │   ├── AiAdvisorModal.tsx         # Popup de Avaliação de Arquitetura & Logs IA (SSE)
│       │   ├── AiPipelineDrawer.tsx       # Tela flutuante da Pipeline SRE IA (Plan/Apply/Test)
│       │   ├── AuditModal.tsx             # Histórico de Auditoria gravado no cluster
│       │   ├── Header.tsx                 # Seletor de cluster + Stacks, IA, Acessos, Auditoria
│       │   ├── InspectorModal.tsx         # Editor lateral de propriedades, YAML e alertas multi-grupo
│       │   ├── KubectlTerminal.tsx        # Terminal kubectl embarcado no rodapé
│       │   ├── RabbitMQInspectorEditor.tsx# Editores multi-item RabbitMQ + olhinho de senha
│       │   ├── Sidebar.tsx                # Paleta de componentes + atalhos de Stacks
│       │   └── StacksModal.tsx            # Catálogo visual de Stacks completas
│       ├── engine/
│       │   ├── compiler.ts                # Compilador visual ➔ Manifestos K8s + definitions.json
│       │   ├── autoConnector.ts           # Auto-conexão e sugestões de integração entre cards
│       │   └── stacks.ts                  # Templates das stacks prontas
│       └── nodes/CustomNode.tsx           # Card visual com badges IA e acessos clicáveis
├── server/                         # Backend Node.js ESM + Express + LangChain
│   ├── .env.example                       # Modelo de configuração do Ollama / LangChain
│   └── src/
│       ├── index.js                       # Rotas REST + SSE (/api/clusters, /api/ai/*, /api/audit)
│       ├── clusterService.js              # Kind, kubectl, descoberta de URLs/credenciais e port-forward
│       ├── aiPipeline.js                  # Motor SRE IA, Terraform Plan, Typos, Ondas e Testes E2E
│       └── auditService.js                # Gravação e consulta de auditoria (sandbox-audit + JSON)
├── docs/
│   ├── TUTORIAL.md                        # Guia passo a passo completo (ilustrado com 18 capturas)
│   └── images/                            # Capturas de tela HD da plataforma
├── observability-stack/                   # Manifestos YAML de referência da stack base
├── start.sh                               # Script de inicialização automática (install + dev)
├── Dockerfile & docker-compose.yml        # Suporte opcional para containerização
```

---

## ⚙️ Pré-requisitos

- **Node.js** `v18+` (recomendado `v20+`) e **npm**
- **Docker** rodando localmente
- **Kind** (`kind`) e **kubectl** instalados no `PATH`
- **Ollama** rodando localmente (opcional — caso offline, o motor determinístico continua operando como fallback)

---

## 🚀 Início Rápido

### 1. Clonar o repositório
```bash
git clone git@github.com:mbr3d4-devops/K8S-VISUAL-SANDBOX.git
cd K8S-VISUAL-SANDBOX
```

### 2. Configurar variáveis de ambiente da IA (`server/.env`)
```bash
cp server/.env.example server/.env
```

Conteúdo padrão de `server/.env`:
```env
AI_ENABLED=true
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen38-davidau-iq2m
OLLAMA_TEMPERATURE=0.1
OLLAMA_TIMEOUT_MS=240000
```

> Certifique-se de ter o modelo disponível no Ollama (`ollama list` ou `ollama pull <modelo>`). Você pode trocar `OLLAMA_MODEL` por qualquer modelo local instalado.

### 3. Iniciar Frontend + Backend com 1 comando
```bash
./start.sh
```

O `start.sh` instala dependências ausentes automaticamente e sobe:
- **Frontend (Vite HMR)**: `http://localhost:3000`
- **Backend (Node Watch)**: `http://localhost:4000`

---

## 🔌 Principais Endpoints da API (`server`)

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `GET` | `/api/clusters` | Lista clusters Kind locais e seus nós |
| `POST` | `/api/clusters` | Cria um novo cluster Kind (`name`, `workers`, `configYaml`) |
| `GET` | `/api/clusters/:name/resources` | Sincroniza recursos reais de todos os namespaces de usuário |
| `GET` | `/api/clusters/:name/endpoints` | Descobre URLs clicáveis, status `ONLINE`, credenciais e webhooks |
| `POST` / `DELETE` | `/api/clusters/:name/port-forward` | Inicia ou encerra túneis `kubectl port-forward` para `localhost` |
| `GET` | `/api/ai/status` | Verifica saúde do Ollama e disponibilidade do modelo configurado |
| `POST` | `/api/ai/advise/stream` | Avaliação de integrações/typos/pendências por card via SSE |
| `POST` | `/api/ai/pipeline` | Executa a pipeline SRE IA (`mode`: `plan`, `full` ou `verify`) via SSE |
| `GET` | `/api/audit/:cluster` | Lista e inspeciona registros de auditoria salvos em `sandbox-audit` |
| `POST` | `/api/terminal/exec` | Executa comandos `kubectl` / `kind` / `ollama` no terminal embarcado |

---

## 📚 Documentação Adicional

- [**docs/TUTORIAL.md**](./docs/TUTORIAL.md) — Tutorial passo a passo completo: criando clusters, subindo Observabilidade + Rocket.Chat + RabbitMQ, usando cards multi-grupo, testando detecção de typos de canais pela IA, acessando URLs/credenciais e auditando mudanças.

---

## 📄 Licença

Distribuído sob a licença **MIT**. Consulte o arquivo [LICENSE](./LICENSE) para mais detalhes.
