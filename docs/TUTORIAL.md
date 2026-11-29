# 📖 Tutorial Completo — K8s Visual Sandbox

Este guia prático e ilustrado mostra passo a passo como **preparar o ambiente**, **criar clusters Kind**, **montar e personalizar stacks (ChatOps Rocket.Chat + MongoDB, Observabilidade multi-grupo e RabbitMQ agrupado)**, **executar o Agente SRE IA (LangChain + Ollama)** com **Terraform-style Plan**, **implantar em ondas com testes E2E reais**, **abrir URLs/credenciais** e **auditar tudo o que foi feito no cluster**.

---

## 1. Preparação do Ambiente

### 1.1 Ferramentas necessárias
Verifique se as ferramentas base estão instaladas na sua máquina:
```bash
node -v
docker info --format '{{.ServerVersion}}'
kind version
kubectl version --client=true
ollama list
```

### 1.2 Configurar o modelo local do Ollama (`server/.env`)
Copie o arquivo de exemplo e ajuste o modelo desejado:
```bash
cp server/.env.example server/.env
```

Exemplo de `server/.env`:
```env
AI_ENABLED=true
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen38-davidau-iq2m
OLLAMA_TEMPERATURE=0.1
OLLAMA_TIMEOUT_MS=240000
```

> **Dica:** Se o Ollama não estiver rodando, a plataforma continua operando normalmente em modo `Fallback Motor` (todas as validações determinísticas, ondas de deploy, detecção de typos e testes E2E permanecem ativos).

### 1.3 Subir a plataforma
```bash
./start.sh
```
Acesse **`http://localhost:3000`** no navegador.

---

## 2. Criando e Selecionando um Cluster Kind

1. No topo da tela, clique em **`+ Novo`** ao lado do seletor **Cluster Ativo** para abrir o **Gerenciador de Clusters Kubernetes**.
2. Informe o nome do cluster (ex.: `teste6`), defina a quantidade de `Worker Nodes` e clique em **`+ Criar Cluster`**. Você também pode alternar entre múltiplos clusters locais ou remover clusters antigos no mesmo modal.

![Gerenciador de Clusters Kubernetes](./images/01-gerenciador-clusters-kind.png)

3. Assim que o cluster fica `Running`, o canvas sincroniza automaticamente mostrando apenas o nó real do cluster (`teste6-control-plane Ready`) — um ambiente limpo pronto para receber suas stacks pela barra lateral **Stacks** ou arrastando componentes individuais na aba **Componentes**.

![Canvas Limpo Sincronizado com Catálogo de Stacks](./images/02-canvas-cluster-limpo-stacks.png)

---

## 3. Adicionando Stacks, Inspecionando Cards e Conferindo YAML

Clique em **`+ Adicionar`** na stack desejada no catálogo lateral (**Stacks**):

| Stack | O que provisiona | Namespace padrão |
| :--- | :--- | :--- |
| **Observabilidade Completa** | Prometheus, Alertmanager, Grafana (datasource automático), card multi-grupo de Alertas e card multi-grupo de Recording Rules | `monitoring` |
| **Rocket.Chat + MongoDB** | MongoDB em ReplicaSet (`rs0`), Rocket.Chat (`admin`/`admin123`) e Webhook de alertas | `chatops` |
| **RabbitMQ Mensageria Completa** | Broker Management (`5672`/`15672`/`15692`) + 5 cards agrupados (VHosts, Usuários App/Monitor, Exchanges, Filas+Bindings, Policies) | `messaging` |
| **Observabilidade + Rocket.Chat** | Combo completo já integrado para roteamento de alertas por canal | `monitoring` + `chatops` |

### 3.1 Adicionando a Stack ChatOps (Rocket.Chat + MongoDB `rs0` + Webhook)
Ao clicar em **`+ Adicionar`** em **Rocket.Chat + MongoDB**, os 5 recursos entram no canvas já auto-conectados (`rocketchat` ➔ `mongodb` via `MONGO`, `rocketchat-alerts-webhook` ➔ `rocketchat` via `#alerts`) e o agente IA inicia a análise de arquitetura automaticamente:

![Stack Rocket.Chat + MongoDB no Canvas](./images/03-stack-chatops-rocketchat-mongodb.png)

### 3.2 Editando Propriedades e Inspecionando Recomendações IA por Card
- Clique em qualquer card para abrir o **Inspector lateral**.
- Na aba **`Propriedades`**, você ajusta nome, namespace, imagem Docker, réplicas, portas ou configurações específicas (como `ROOT_URL` do Rocket.Chat):

![Inspector Lateral - Propriedades do Rocket.Chat](./images/05-inspector-propriedades-rocketchat.png)

- Quando um card exibe o badge **`✨ N`**, clique nele (ou na aba **`IA`** do Inspector) para visualizar as sugestões e pendências detectadas especificamente para aquele recurso:

![Inspector Lateral - Aba IA no Webhook do Rocket.Chat](./images/04-inspector-aba-ia-webhook.png)

### 3.3 Visualizando e Exportando Manifestos YAML em Tempo Real
Clique em **`Ver YAML`** na barra superior para inspecionar todos os manifestos Kubernetes compilados em tempo real (além da aba **Configuração Kind**), podendo **Copiar** ou **Baixar `.yaml`**:

![Manifestos Kubernetes Gerados em Tempo Real](./images/08-manifestos-yaml-compilados.png)

---

## 4. Avaliação de Arquitetura & Streaming ao Vivo da IA

Clicando em **`Ver Análise IA`** (ou quando novas stacks são adicionadas), o popup **Avaliação de Integrações & Arquitetura IA** exibe:
1. As **5 etapas do processamento IA** (Inspeção do Cluster Real ➔ Mapeamento da Topologia ➔ Auditoria de Integrações & Pendências ➔ Raciocínio do Agente IA ➔ Conclusões & Atualização dos Cards).
2. O **stream ao vivo de tokens** gerados pelo modelo local Ollama (`qwen38-davidau-iq2m`) junto dos logs detalhados (*O quê / Como / Para quê*):

![Popup Avaliação IA com Stream ao Vivo de Tokens](./images/06-popup-ia-streaming-tokens.png)

3. Ao concluir, o popup apresenta o **Parecer do Arquiteto IA** (*O quê a IA avaliou & Por quê*), a **Ordem Recomendada de Instalação** e as sugestões distribuídas por card — gravando automaticamente a auditoria no cluster:

![Popup Avaliação IA - Parecer e Ordem de Instalação](./images/07-popup-ia-parecer-ordem-instalacao.png)

---

## 5. Pipeline SRE IA: Terraform-Style Plan, Ondas de Deploy & Testes E2E

Clique em **`IA Pipeline`** no Header (ou **`Plan IA`** no canvas / **`Abrir Plan & Pipeline IA`** no popup) para abrir a tela flutuante **Agente SRE IA • Pipeline**.

### 5.1 Gerar Plan (`Gerar Plan (IA)`)
O Plan executa até **8 validações determinísticas detalhadas (`O quê / Como / Por quê / Evidências`)** + revisão arquitetural pelo LangChain/Ollama:
- Mostra **Riscos Identificados**, **Recomendações**, **Ordem de Instalação por Dependência (em Ondas)** e o **Diff estilo Terraform** (`+ criar`, `~ atualizar`, `! bloqueio`):

![Pipeline SRE IA - Terraform-Style Plan, Ondas e Diff](./images/09-pipeline-ia-plan-ondas-diff.png)

### 5.2 Implantação Ordenada em Ondas (`Plan + Implantar + Testar`)
Ao executar a pipeline completa, os manifestos são aplicados em ondas respeitando dependências:
- **Onda 1**: Fundação (`Namespaces`, `Secrets`, `ConfigMaps`).
- **Onda 2**: Dados & Mensageria (`MongoDB`, `RabbitMQ`) — a pipeline aguarda automaticamente o `MongoDB` inicializar e eleger `ReplicaSet rs0 PRIMARY` antes de liberar a próxima onda:

![Pipeline SRE IA - Execução Ordenada em Ondas](./images/10-pipeline-ia-deploy-em-ondas.png)

- **Onda 3 e 4**: Aplicações dependentes (`Rocket.Chat`, `Alertmanager`, `Prometheus`, `Grafana`), reconciliação de pendências técnicas e provisionamento automático de canais/webhooks no Rocket.Chat.

### 5.3 Aprovação Condicionada a 100% dos Testes + Acessos Diretos nos Cards
A IA só marca a pipeline como **`CONCLUÍDO (100% TESTES OK)`** após todos os rollouts e testes E2E reais dentro do cluster passarem (ex.: `MongoDB ReplicaSet rs0 PRIMARY` + API `Rocket.Chat v6.13`).

Assim que a pipeline conclui verde:
- O canvas sincroniza automaticamente e os cards mostram **`1/1 Ready`**;
- Cada card exposto exibe o **link clicável direto** (ex.: **`↗ 172.18.0.2:31024`** com bolinha verde `ONLINE`) e o botão **`🔑 admin`** / **`🔑 Acesso`**;
- O botão **`🌐 Acessos 2`** no topo centraliza todas as URLs, usuários, senhas (com olhinho `👁`), webhooks e túneis `kubectl port-forward` em `localhost`:

![Pipeline IA Concluída com 100% Testes OK e Acessos nos Cards](./images/11-pipeline-ia-concluida-acessos-cards.png)

---

## 6. Combinando Múltiplas Stacks (Observabilidade + ChatOps + RabbitMQ Agrupado)

Com o Rocket.Chat + MongoDB já rodando no cluster, você pode clicar em **`+ Adicionar`** nas stacks **Observabilidade Completa** e **RabbitMQ Mensageria Completa** para montar uma arquitetura completa no mesmo cluster:

![Arquitetura Completa Multi-Stack no Canvas](./images/12-arquitetura-completa-multi-stack.png)

### 6.1 Cards Únicos Multi-Grupo (Alertas & Recording Rules)
- **`cluster-alert-rules`** (`PrometheusRule`): 1 único card com busca, **`+ Novo Grupo`** e **`+ Regra`** ilimitadas. Cada alerta define seu próprio **`Canal Rocket.Chat`** (ex.: `#alertas-criticos` e `#alertas-warning`), que o compilador transforma em rotas por canal no `alertmanager.yml`.
- **`cluster-record-rules`** (`RecordingRule`): 1 único card com múltiplos grupos, `interval` por grupo e regras PromQL ilimitadas.

### 6.2 Cards Agrupados do RabbitMQ (com Olhinho nas Senhas)
A stack RabbitMQ utiliza **5 cards agrupados** conectados ao `rabbitmq-broker` (compilados nativamente em `definitions.json` com hash `SHA-256` por usuário):
- **`rabbitmq-vhosts`**: múltiplos Virtual Hosts (`/orders`, `/payments`, etc.) com tipo padrão `quorum`/`classic`.
- **`rabbitmq-users`**: usuários **`+ App`** e **`+ Monitor`** (read-only `c:^$ w:^$ r:.*`), múltiplos VHosts por usuário e **olhinho (`👁`) para ocultar/exibir senhas** (também disponível na Senha Admin e Erlang Cookie do `rabbitmq-broker`).
- **`rabbitmq-exchanges`**: múltiplas Exchanges (`topic`, `direct`, `fanout`, `headers`) com autocomplete de VHosts.
- **`rabbitmq-queues`**: múltiplas Filas com **vínculos explícitos (`Exchange ➔ Routing Key`)**, DLX e TTL.
- **`rabbitmq-policies`**: múltiplas Policies por VHost/regex com editor `definition` e atalhos (`+TTL`, `+MaxLen`, `+DLX`).

### 6.3 Inteligência Cross-Stack: Métricas RabbitMQ, Detecção de Typos & Auto-Criação de Canais
Assim que Observabilidade e RabbitMQ entram no canvas com o Rocket.Chat ativo, a IA avalia todas as integrações cruzadas automaticamente:
- Detecta que o **`rabbitmq-broker`** expõe métricas Prometheus em `:15692` (`rabbitmq_prometheus`) para scraping automático pelo Prometheus;
- Verifica os canais configurados nos alertas (`#alertas-criticos`, `#alertas-warning`) contra as salas reais do Rocket.Chat no MongoDB:
  - **Typo detectado** (ex.: digitou `#alertas-criticos` quando `#alerta-criticos` já existe, distância Levenshtein ≤ 2): remapeia automaticamente e oferece correção nos cards em 1 clique;
  - **Canal novo**: marca como **`PENDÊNCIA TÉCNICA`** e cria o canal + Incoming Webhook automaticamente durante o deploy!

![Popup Avaliação IA Cross-Stack - RabbitMQ e Canais Rocket.Chat](./images/13-popup-ia-cross-stack-canais-rabbitmq.png)

---

## 7. Central de Acessos (`🌐 Acessos`), Credenciais & Túneis `localhost`

Você pode acessar seus serviços e credenciais de **4 formas**:
1. **Botão `🌐 Acessos` no Header**: lista todos os serviços ativos com status `ONLINE`, botão `Abrir ↗`, **olhinho (`👁`)** nas senhas, cópia em 1 clique, webhooks ativos do Rocket.Chat, atalhos (`/targets`, `/alerts`, `/explore`), botão **`Túnel localhost:<porta>`** (inicia/para `kubectl port-forward` gerenciado) e **`Copiar Resumo`** em Markdown.
2. **Base de cada Card no Canvas**: link clicável direto + botão `🔑 admin` / `🔑 Acesso`.
3. **Inspector lateral**: bloco **Acesso & Credenciais Ativas** no topo das propriedades do card selecionado.
4. **Final da Pipeline IA**: lista rápida exibida automaticamente após aprovação (`PASSED`).

![Central de Acessos, URLs e Credenciais no Cluster](./images/18-central-acessos-urls-credenciais.png)

---

## 8. Auditoria Persistida no Cluster (`namespace: sandbox-audit`)

Toda execução de **Plan**, **Deploy**, **Full Pipeline**, **Verify** ou **Advise** é gravada automaticamente em `ConfigMaps` no namespace `sandbox-audit` (oculto do canvas visual) + espelho JSON em `server/data/audit/<cluster>/`.

Clique em **`Auditoria`** no Header para navegar pelas abas:

### 8.1 Resumo & Decisão IA
Exibe status (`PASSED`, `PLAN_READY`, `COMPLETED`, `FAILED`), operação, modelo IA, duração, comando `kubectl get cm ... -n sandbox-audit` copiável, **Decisão da IA no Plan (`APPROVE`)**, **Parecer Final da IA** e botões **Baixar JSON** / **Baixar Relatório `.txt`**:

![Auditoria no Cluster - Resumo e Decisão IA](./images/14-auditoria-resumo-decisao-ia.png)

### 8.2 Antes vs Depois
Compara o snapshot exato de **Como Estava Antes** (ex.: `0 recursos`) vs **Como Ficou Depois** (`5 recursos`, com status `1/1 Ready` / `Active`), o diff planejado e a saída literal do `kubectl apply`:

![Auditoria no Cluster - Antes vs Depois](./images/15-auditoria-antes-vs-depois.png)

### 8.3 Validações & Testes (`O quê / Como / Por quê`)
Preserva permanentemente cada item validado no Plan (Sintaxe YAML, Duplicidades, Namespaces, Dependências, Configs & Volumes, Rede & Serviços, Ordem em Ondas, Canais Rocket.Chat) e os resultados dos testes E2E:

![Auditoria no Cluster - Validações e Testes](./images/16-auditoria-validacoes-detalhadas.png)

---

## 9. Terminal `kubectl` Embarcado

Na barra inferior da interface, clique em **`>_ Terminal kubectl`** para abrir o console integrado:
- Mantém **`Auto --context`** habilitado automaticamente para o cluster ativo (`--context kind-<cluster>`).
- Inclui atalhos prontos (`get pods -A`, `get svc -A`, `get nodes`, `get ns`, `audits`, `events`, `ollama list`) e exibe status e tempo de execução (`OK • 35ms`).

![Terminal kubectl Embarcado no Rodapé](./images/17-terminal-kubectl-embarcado.png)

---

## 🛠️ Dicas e Solução de Problemas

- **Ollama lento ou offline**: confira os modelos disponíveis usando o atalho `ollama list` no terminal embarcado e ajuste `OLLAMA_TIMEOUT_MS` em `server/.env`. Se estiver offline, o motor determinístico assume automaticamente.
- **Alterou ConfigMaps de Prometheus, Alertmanager, Grafana ou RabbitMQ**: execute pela **IA Pipeline** — ela detecta ConfigMaps montados com `subPath` como pendência técnica e aplica `kubectl rollout restart` automaticamente.
- **Cluster limpo para novos testes**: clique em **`+ Novo`** no seletor de clusters no Header para criar um cluster Kind isolado em segundos.
