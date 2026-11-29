# 📖 Tutorial Completo — K8s Visual Sandbox

Este guia prático mostra passo a passo como **preparar o ambiente**, **criar clusters Kind**, **montar e personalizar stacks (Observabilidade, Rocket.Chat + MongoDB e RabbitMQ multi-item)**, **usar o Agente SRE IA (LangChain + Ollama)** com Terraform-style Plan, **validar canais com detecção de typos**, **abrir URLs/credenciais** e **auditar tudo o que foi feito no cluster**.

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

> **Dica:** Se o Ollama não estiver rodando, a aplicação continua funcionando normalmente em modo `Fallback Motor` (todas as validações determinísticas, ondas de deploy, detecção de typos e testes E2E seguem ativos).

### 1.3 Subir a plataforma
```bash
./start.sh
```
Acesse **`http://localhost:3000`** no navegador.

---

## 2. Criando e Selecionando um Cluster Kind

1. No canto superior direito, clique em **`+ Novo`** ao lado do seletor **Cluster Ativo**.
2. Informe o nome do cluster (ex.: `lab-sre`), a quantidade de nós workers desejada e clique em **Criar Cluster**.
3. Assim que o cluster ficar `Running`, o canvas sincroniza automaticamente e mostra o nó base (`lab-sre-control-plane`).
   - Diferente de sandboxes engessados, o cluster começa **limpo**, refletindo apenas os workloads realmente existentes no cluster.

---

## 3. Adicionando Stacks Prontas (Observabilidade, ChatOps e RabbitMQ)

Clique no botão **`Stacks`** no topo ou na aba **`Stacks`** da barra lateral esquerda para abrir o catálogo:

| Stack | O que provisiona | Namespace padrão |
| :--- | :--- | :--- |
| **Observabilidade Completa** | Prometheus, Alertmanager, Grafana (datasource automático), card multi-grupo de Alertas e card multi-grupo de Recording Rules | `monitoring` |
| **Rocket.Chat + MongoDB** | MongoDB em ReplicaSet (`rs0`), Rocket.Chat (`admin`/`admin123`) e Webhook de alertas | `chatops` |
| **RabbitMQ Mensageria Completa** | Broker Management (`5672`/`15672`/`15692`) + 5 cards agrupados (VHosts, Usuários App/Monitor, Exchanges, Filas+Bindings, Policies) | `messaging` |
| **Observabilidade + Rocket.Chat** | Combo completo já integrado para roteamento de alertas por canal | `monitoring` + `chatops` |

- **`+ Adicionar`**: soma a stack ao canvas atual (permite combinar várias stacks no mesmo cluster!).
- **`Carregar`**: substitui os workloads atuais do canvas pela stack escolhida.

---

## 4. Usando os Cards Únicos Multi-Grupo (Alertas & Recording Rules)

Em vez de criar 50 ou 100 cards separados para alertas, você gerencia tudo dentro de **um único card**:

1. Clique no card **`cluster-alert-rules`** (`PrometheusRule`) ou **`cluster-record-rules`** (`RecordingRule`) no canvas.
2. O Inspector expande automaticamente com:
   - **Busca rápida** por nome de alerta, métrica PromQL, grupo ou canal.
   - Botão **`+ Novo Grupo`** para organizar regras por domínio (ex.: `infra-alerts`, `app-alerts`, `database-alerts`).
   - Botão **`+ Regra`** dentro de cada grupo para adicionar quantos alertas ou records quiser.
3. **Decisão do canal Rocket.Chat por alerta**:
   - Em cada alerta dentro de `cluster-alert-rules`, preencha o campo **`Canal Rocket.Chat`** (ex.: `#alertas-criticos` para alertas `critical` e `#alertas-warning` para alertas `warning`).
   - O compilador gera automaticamente `labels.channel` no Prometheus e cria rotas dedicadas (`matchers: ['channel="#..."']`) + receivers no `alertmanager.yml`.
4. Clicando em **`Ver YAML`** no topo, você confere em tempo real todos os manifestos compilados (incluindo o roteamento por canal no `alertmanager-config`), podendo copiar ou baixar o `.yaml`.

---

## 5. Usando os Cards Agrupados do RabbitMQ (com Olhinho nas Senhas)

A stack do RabbitMQ usa **5 cards agrupados** conectados ao `rabbitmq-broker`:

1. **`rabbitmq-vhosts`**: clique para adicionar quantos Virtual Hosts quiser (`+ Novo VHost`), escolhendo `quorum` ou `classic` (ex.: `/orders` e `/payments`).
2. **`rabbitmq-users`**:
   - Use **`+ App`** (usuário AMQP para microsserviços) ou **`+ Monitor`** (usuário read-only com tag `monitoring` e permissões `c:^$ w:^$ r:.*`).
   - Clique no **olhinho (`👁`)** para revelar/ocultar senhas e no ícone de cópia para copiar em 1 clique.
   - Adicione **vários VHosts** para o mesmo usuário com `+ VHost`.
   - O `rabbitmq-broker` também possui **olhinho (`👁`)** para **Senha Admin** e **Erlang Cookie**.
3. **`rabbitmq-exchanges`**: adicione quantas Exchanges (`topic`, `direct`, `fanout`, `headers`) precisar, com autocomplete dos VHosts do canvas.
4. **`rabbitmq-queues`**:
   - Adicione quantas Filas precisar e configure **aonde cada fila está linkada** no bloco **`Linkada em Exchanges (Bindings)`** (`+ Binding`, escolhendo Exchange + Routing Key com autocomplete).
   - Opcionalmente informe **Dead Letter Exchange**, **DLX Routing Key** e **TTL (ms)**.
5. **`rabbitmq-policies`**: adicione múltiplas Policies por VHost e regex com atalhos `+TTL`, `+MaxLen` e `+DLX`.

> **Tudo é compilado nativamente em `definitions.json`** com hashes `SHA-256` reais (`rabbit_password_hashing_sha256`), sem hooks frágeis de inicialização.

---

## 6. Avaliando Integrações e Executando a Pipeline SRE IA

### 6.1 Badges por Card (`✨ N`), Aba `IA` no Inspector e Popup de Análise IA
- Sempre que você adiciona novos recursos ou stacks, cada card exibe um badge **`✨ N`** com a contagem de sugestões de conexão, integrações possíveis ou pendências técnicas.
- Clicando no badge do card (ou selecionando o card e abrindo a aba **`IA`** no Inspector lateral), você vê exatamente o que a IA detectou naquele recurso — como os canais `#alertas-criticos` e `#alertas-warning` marcados como **PENDÊNCIA** para auto-criação no Rocket.Chat junto das recomendações do Ollama.
- Clicando em **`Ver Análise IA`** na barra superior do canvas, o popup **Avaliação de Integrações & Arquitetura IA** exibe as **5 etapas do processamento**, o **parecer técnico do arquiteto IA** (*O quê a IA avaliou & Por quê*), a **ordem recomendada de instalação**, as **pendências agrupadas por card** e os **logs completos em tempo real** (com gravação automática na auditoria do cluster).

### 6.2 Terraform-Style Plan (`Gerar Plan (IA)`)
Clique em **`IA Pipeline`** no topo (ou **`Plan IA`** no canvas / **`Abrir Plan & Pipeline IA`** no popup) para abrir a tela flutuante **Agente SRE IA • Pipeline** conectada ao **Ollama Online (`qwen38-davidau-iq2m`)**.

Escolha **`Gerar Plan (IA)`** para executar as **8 validações auditáveis (`O quê / Como / Por quê / Evidências`)**:
  1. **Sintaxe YAML** dos manifestos compilados.
  2. **Duplicidades** (recursos K8s, regras PromQL e entidades RabbitMQ).
  3. **Namespaces** (criação automática antes dos workloads).
  4. **Dependências** (MongoDB `--replSet rs0`, `MONGO_URL` no Rocket.Chat, Broker RabbitMQ, bindings de filas).
  5. **Configs & Volumes** (garantia de referências no mesmo namespace).
  6. **Rede & Serviços** (pareamento Deployment ↔ Service, seletores e portas).
  7. **Ordem de Instalação por Ondas** (Onda 1 Fundação ➔ Onda 2 Dados/Brokers ➔ Onda 3 Apps/Coletores ➔ Onda 4 Dashboards).
  8. **Canais Rocket.Chat & Detecção de Typos**:
     - Se você digitou `#alertas-criticos` mas já existe `#alerta-criticos` no Rocket.Chat, o Plan exibe **`⚠ AUTO-REMAP (94% similar)`** e oferece o botão **`Corrigir typos nos cards`**.
     - Se o canal não existir (ex.: `#alertas-warning`), o Plan agenda **`+ AUTO-CRIAR (novo canal + webhook)`**.

### 6.3 Implantação Completa com Validação E2E (`Plan + Implantar + Testar`)
Clique em **`Plan + Implantar + Testar`** (ou **`Aprovar Plan`**):
1. Aplica os manifestos em **ondas ordenadas**, aguardando MongoDB/RabbitMQ ficarem prontos antes de subir dependentes.
2. Remapeia typos de canais automaticamente e cria no MongoDB do Rocket.Chat os novos canais e Incoming Webhooks correspondentes.
3. Reconcilia **pendências técnicas** em recursos que já estavam no cluster (ex.: se o Rocket.Chat foi instalado antes e o Alertmanager depois, ajusta configs e aplica `rollout restart` onde necessário).
4. Executa a **bateria de testes E2E reais** com retry/backoff progressivo (MongoDB `rs0`, Rocket.Chat HTTP, Alertmanager ➔ Rocket.Chat, Prometheus targets/regras/séries `up`, Grafana proxy PromQL, RabbitMQ Management/filas/usuários e canais/webhooks no Rocket.Chat).
5. Só conclui como **`CONCLUÍDO (100% TESTES OK)`** se **todos** os testes passarem.

---

## 7. Acessando URLs, Usuários, Senhas e Túneis `localhost`

Após o deploy, existem **4 formas** de abrir seus serviços e copiar credenciais:

1. **Central de Acessos (`🌐 Acessos`) no Header**:
   - Mostra todos os serviços do cluster com status **`ONLINE`** ao vivo, botão **`Abrir ↗`**, **olhinho (`👁`)** para senhas, cópia rápida de usuário/senha/DNS/webhooks, atalhos (`/targets`, `/alerts`, `/explore`) e botão **`Copiar Resumo`** (Markdown).
   - Para serviços internos (`ClusterIP`, como MongoDB) ou se preferir acessar por `localhost`, clique em **`Túnel localhost:<porta>`** para iniciar/parar um `kubectl port-forward` gerenciado direto da interface.
2. **Direto no Card do Canvas**: cada card implantado exibe o link clicável `↗ 172.18.x.x:<porta>` e o botão `🔑 Acesso`.
3. **No Inspector lateral**: ao clicar em qualquer card implantado, o bloco **Acesso & Credenciais Ativas** aparece no topo das propriedades.
4. **No resultado da Pipeline IA**: ao concluir com `PASSED`, a lista de URLs e logins aparece logo abaixo do parecer final.

---

## 8. Auditoria Persistida no Cluster (`sandbox-audit`)

Toda execução de **Plan**, **Deploy**, **Full Pipeline**, **Verify** ou **Análise IA** é registrada automaticamente:
- **Dentro do cluster**: `ConfigMaps` no namespace dedicado `sandbox-audit` (oculto do canvas visual para não poluir a arquitetura).
- **Espelho local**: arquivos JSON em `server/data/audit/<cluster>/`.

Clique em **`Auditoria`** no Header para inspecionar:
- Estado **Antes** vs **Depois** do cluster;
- Mudanças aplicadas, ondas, pendências técnicas e correções de canal;
- Decisões e pareceres do modelo IA (com duração, operação e modelo utilizado);
- Comando `kubectl get cm ... -n sandbox-audit` pronto para copiar;
- Resultado detalhado das validações, testes E2E e logs completos, com opção de **Baixar JSON** ou **Baixar Relatório `.txt`**.

---

## 9. Terminal `kubectl` Embarcado

Na barra inferior da tela, clique em **`>_ Terminal kubectl`** para expandir o console:
- Comandos rodam automaticamente no contexto do cluster ativo (`Auto --context` ➔ `--context kind-<cluster>`).
- Use os atalhos prontos (`get pods -A`, `get svc -A`, `get nodes`, `get ns`, `audits`, `events`, `ollama list`) ou digite qualquer comando `kubectl`, `kind` ou `ollama`, acompanhando o status e tempo de execução (`OK • 52ms`).

---

## 🛠️ Solução de Problemas Rápida

- **Ollama demorando ou offline**: verifique `ollama list` no terminal embarcado e ajuste `OLLAMA_TIMEOUT_MS` em `server/.env`. O motor determinístico assume automaticamente em caso de indisponibilidade.
- **Alterou ConfigMap de Prometheus/Alertmanager/Grafana/RabbitMQ manualmente**: use a Pipeline IA — ela detecta `subPath` ConfigMaps desatualizados como pendência técnica e executa `kubectl rollout restart` automaticamente.
- **Quer recomeçar do zero em um cluster limpo**: crie um novo cluster clicando em **`+ Novo`** no seletor do Header.
