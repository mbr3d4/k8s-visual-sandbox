import { exec } from 'child_process';
import { promisify } from 'util';
import yaml from 'js-yaml';
import { stripThinkTags, extractJsonBlock } from './utils.js';
import { getMultiClusterTopology } from '../multiClusterService.js';

const execAsync = promisify(exec);

export async function chatWithSandbox({ cluster, message = '', nodes = [], edges = [] }) {
  const text = String(message || '').trim();
  const lower = text.toLowerCase();
  const targetCluster = cluster || this.clusterService.activeCluster;
  const context = targetCluster ? `kind-${targetCluster}` : null;
  const actions = [];
  let clientCommand = null;
  const replyParts = [];

  // =========================================================================
  // PRIORITY 0: MULTI-CLUSTER TOPOLOGY & LINKS QUERY
  // =========================================================================
  if (/(multi[- ]?cluster|cross[- ]?cluster|clusters?\s+(conectad|ligad)|quais\s+clusters|entre\s+clusters)/.test(lower)) {
    try {
      const topo = await getMultiClusterTopology(this.clusterService);
      const clLines = topo.clusters.map(
        c =>
          `- **${c.name}** (${c.status}) • IP: \`${c.nodeIp || 'n/a'}\` • Gateway: \`${c.gateway?.endpoint || 'sem gateway'}\` • Rotas locais: ${c.localRoutes.length}`
      );
      const linkLines =
        topo.links.length > 0
          ? topo.links.map(
              l =>
                `- **${l.sourceCluster} ➔ ${l.targetCluster}** | Host: \`${l.hostnames.join(', ') || '*'}\` | Endpoint: \`${l.targetEndpoint || 'n/a'}\` | Saúde: ${l.health === 'ok' ? '🟢 OK' : `🔴 ERRO (${l.healthReason})`}`
            )
          : ['- Nenhuma conexão cross-cluster ativa no momento. Use o botão **Multi-Cluster** no topo para conectar clusters via kgateway!'];

      return {
        reply: `🌐 **Topologia Multi-Cluster (${topo.clusters.length} clusters, ${topo.links.length} link(s)):**\n\n**Clusters:**\n${clLines.join('\n')}\n\n**Conexões Cross-Cluster (kgateway):**\n${linkLines.join('\n')}`,
        actions: [],
        clientCommand: null,
        source: 'cluster-ops',
        executedCommand: 'GET /api/multicluster/topology',
        terminalOutput: JSON.stringify({ clusters: topo.clusters.length, links: topo.links }, null, 2)
      };
    } catch (err) {
      return {
        reply: `❌ Falha ao consultar topologia multi-cluster: ${err.message}`,
        actions: [],
        clientCommand: null,
        source: 'cluster-ops'
      };
    }
  }

  // =========================================================================
  // PRIORITY 1: REAL CLUSTER COMMANDS & QUERIES (logs, get, describe, events, scale, restart)
  // =========================================================================
  const isQueryOrOp =
    /\b(logs?|describe|descrev|status|listar?|mostr|ver|quais|eventos?|events?|escal|scale|reinici|restart|rollout|sa[uú]de|health)\b/.test(lower) &&
    !/\b(instal|crie|criar|adicion|montar|expor|exponha)\b/.test(lower);

  if (isQueryOrOp && context) {
    try {
      // Helper to fuzzy-match a pod or deployment name from user text
      const findMatchingPod = async () => {
        const { stdout } = await execAsync(`kubectl get pods -A --context ${context} -o json`, { maxBuffer: 5 * 1024 * 1024 });
        const pods = JSON.parse(stdout).items || [];
        const stopWords = new Set(['me', 'traga', 'os', 'as', 'do', 'da', 'de', 'no', 'na', 'um', 'uma', 'para', 'por', 'ver', 'mostrar', 'mostre', 'logs', 'log', 'pod', 'pods', 'deployment', 'descreva', 'describe', 'status', 'reinicie', 'restart', 'cluster', 'o', 'a']);
        const tokens = lower
          .replace(/[^a-z0-9à-ÿ-]/g, ' ')
          .split(/\s+/)
          .filter(w => w.length >= 2 && !stopWords.has(w))
          .map(w => (w === 'teste' ? 'test' : w === 'rabbit' ? 'rabbitmq' : w));

        let best = null;
        let bestScore = 0;
        for (const p of pods) {
          const pName = (p.metadata?.name || '').toLowerCase();
          const pNs = (p.metadata?.namespace || '').toLowerCase();
          const combined = `${pNs}/${pName}`;
          let score = 0;
          for (const tk of tokens) {
            if (pName.includes(tk)) score += 3;
            else if (combined.includes(tk)) score += 1;
          }
          if (score > bestScore) {
            bestScore = score;
            best = p;
          }
        }
        return { best, bestScore, totalPods: pods.length };
      };

      // 1A. LOGS of a Pod
      if (/\blogs?\b/.test(lower)) {
        const { best, bestScore } = await findMatchingPod();
        if (!best || bestScore === 0) {
          const { stdout: listOut } = await execAsync(`kubectl get pods -A --context ${context}`);
          return {
            reply: 'Não encontrei um pod correspondente a esse nome no cluster. Aqui estão os pods ativos:',
            executedCommand: `kubectl get pods -A --context ${context}`,
            terminalOutput: listOut.trim(),
            actions: [],
            clientCommand: null,
            source: 'cluster'
          };
        }
        const podName = best.metadata.name;
        const podNs = best.metadata.namespace;
        const cmd = `kubectl logs ${podName} -n ${podNs} --tail=40 --context ${context}`;
        const { stdout: logOut, stderr: logErr } = await execAsync(cmd, { maxBuffer: 5 * 1024 * 1024 });
        const output = (logOut || logErr || '').trim() || '(O pod ainda não produziu linhas de log no stdout/stderr)';
        return {
          reply: `Logs recentes (últimas 40 linhas) do pod \`${podNs}/${podName}\`:`,
          executedCommand: cmd,
          terminalOutput: output.slice(-4000),
          actions: [],
          clientCommand: null,
          source: 'cluster'
        };
      }

      // 1B. DESCRIBE Pod
      if (/\b(describe|descrev)\b/.test(lower)) {
        const { best, bestScore } = await findMatchingPod();
        if (best && bestScore > 0) {
          const podName = best.metadata.name;
          const podNs = best.metadata.namespace;
          const cmd = `kubectl describe pod ${podName} -n ${podNs} --context ${context}`;
          const { stdout } = await execAsync(cmd, { maxBuffer: 5 * 1024 * 1024 });
          const lines = stdout.split('\n');
          const compact = [...lines.slice(0, 22), '...', ...lines.slice(-25)].join('\n');
          return {
            reply: `Resumo de \`describe\` do pod \`${podNs}/${podName}\`:`,
            executedCommand: cmd,
            terminalOutput: compact,
            actions: [],
            clientCommand: null,
            source: 'cluster'
          };
        }
      }

      // 1C. ROLLOUT RESTART
      if (/\b(reinici|restart|rollout)\b/.test(lower)) {
        const { best, bestScore } = await findMatchingPod();
        if (best && bestScore > 0) {
          const podNs = best.metadata.namespace;
          const appLabel = best.metadata.labels?.app || best.metadata.name.replace(/-[a-z0-9]{8,10}-[a-z0-9]{5}$/, '');
          const cmd = `kubectl rollout restart deployment/${appLabel} -n ${podNs} --context ${context}`;
          const { stdout } = await execAsync(cmd);
          return {
            reply: `Rollout restart disparado para \`deployment/${appLabel}\` no namespace \`${podNs}\`!`,
            executedCommand: cmd,
            terminalOutput: stdout.trim(),
            actions: [],
            clientCommand: null,
            source: 'cluster'
          };
        }
      }

      // 1D. SCALE Deployment
      const scaleMatch = lower.match(/(?:escal\w*|scale)\s+.*?\b(\d+)\b/);
      if (scaleMatch) {
        const replicas = Math.min(Math.max(parseInt(scaleMatch[1], 10), 0), 10);
        const { best, bestScore } = await findMatchingPod();
        if (best && bestScore > 0) {
          const podNs = best.metadata.namespace;
          const appLabel = best.metadata.labels?.app || best.metadata.name.replace(/-[a-z0-9]{8,10}-[a-z0-9]{5}$/, '');
          const cmd = `kubectl scale deployment/${appLabel} --replicas=${replicas} -n ${podNs} --context ${context}`;
          const { stdout } = await execAsync(cmd);
          return {
            reply: `Deployment \`${podNs}/${appLabel}\` escalado para **${replicas} réplica(s)**!`,
            executedCommand: cmd,
            terminalOutput: stdout.trim(),
            actions: [],
            clientCommand: null,
            source: 'cluster'
          };
        }
      }

      // 1E. GATEWAYS & HTTPROUTES
      if (/\b(gateways?|kgateway|httproutes?|rotas?)\b/.test(lower)) {
        const cmd = `kubectl get gateways.gateway.networking.k8s.io,httproutes.gateway.networking.k8s.io -A --context ${context}`;
        const { stdout } = await execAsync(cmd);
        return {
          reply: `Status atual de **Gateways e HTTPRoutes (kgateway)** em \`${targetCluster}\`:`,
          executedCommand: cmd,
          terminalOutput: stdout.trim() || 'Nenhum Gateway ou HTTPRoute encontrado.',
          actions: [],
          clientCommand: null,
          source: 'cluster'
        };
      }

      // 1F. EVENTS
      if (/\b(eventos?|events?)\b/.test(lower)) {
        const cmd = `kubectl get events -A --sort-by=.lastTimestamp --context ${context}`;
        const { stdout } = await execAsync(cmd, { maxBuffer: 5 * 1024 * 1024 });
        const tail = stdout.trim().split('\n').slice(-18).join('\n');
        return {
          reply: `Últimos eventos do cluster \`${targetCluster}\`:`,
          executedCommand: cmd,
          terminalOutput: tail,
          actions: [],
          clientCommand: null,
          source: 'cluster'
        };
      }

      // 1G. SERVICES
      if (/\b(services?|svcs?|servi[cç]os?)\b/.test(lower)) {
        const cmd = `kubectl get svc -A --context ${context}`;
        const { stdout } = await execAsync(cmd);
        return {
          reply: `Services ativos no cluster \`${targetCluster}\`:`,
          executedCommand: cmd,
          terminalOutput: stdout.trim(),
          actions: [],
          clientCommand: null,
          source: 'cluster'
        };
      }

      // 1H. PODS / GENERAL STATUS
      if (/\b(pods?|status|sa[uú]de|health|rodando)\b/.test(lower)) {
        const cmd = `kubectl get pods -A --context ${context}`;
        const { stdout } = await execAsync(cmd);
        return {
          reply: `Pods atualmente rodando no cluster \`${targetCluster}\`:`,
          executedCommand: cmd,
          terminalOutput: stdout.trim(),
          actions: [],
          clientCommand: null,
          source: 'cluster'
        };
      }
    } catch (err) {
      return {
        reply: `Falha ao executar consulta no cluster \`${targetCluster}\`: ${err.message}`,
        actions: [],
        clientCommand: null,
        source: 'cluster'
      };
    }
  }

  // =========================================================================
  // PRIORITY 2: CANVAS RESOURCE CREATION (only when explicit creation verb!)
  // =========================================================================
  const hasCreateVerb = /(instal|adicion|crie|criar|cria|subir|coloc|mont|gerar)/.test(lower);
  const gateways = nodes.filter(n => n.data?.type === 'gateway');
  const primaryGw = gateways[0];
  const services = nodes.filter(n => n.data?.type === 'service' || n.data?.type === 'test-pod');

  // 1. Stack installations
  if (hasCreateVerb && /(observabilid|prometheus|grafana|alertmanager)/.test(lower)) {
    actions.push({
      id: `chat-stack-obs-${Date.now()}`,
      label: '⚡ Adicionar Stack Observabilidade',
      type: 'add-stack',
      payload: { stackId: 'observability-full' }
    });
    replyParts.push('Adicionei a **Stack de Observabilidade completa** (`Prometheus`, `Alertmanager`, `Grafana`, regras PromQL e Services) no canvas e conectei automaticamente.');
  }

  if (hasCreateVerb && /(chatops|rocketchat|rocket\.chat)/.test(lower) && !/teste|test/.test(lower)) {
    actions.push({
      id: `chat-stack-rc-${Date.now()}`,
      label: '⚡ Adicionar Stack ChatOps',
      type: 'add-stack',
      payload: { stackId: 'rocketchat-chatops' }
    });
    replyParts.push('Adicionei a **Stack ChatOps** (`Rocket.Chat`, `MongoDB` e `Webhook de Alertas`) no canvas.');
  }

  if (hasCreateVerb && /(rabbitmq|mensageria|fila|broker)/.test(lower) && !/teste|test/.test(lower)) {
    actions.push({
      id: `chat-stack-rmq-${Date.now()}`,
      label: '⚡ Adicionar Stack RabbitMQ',
      type: 'add-stack',
      payload: { stackId: 'rabbitmq-messaging' }
    });
    replyParts.push('Adicionei a **Stack RabbitMQ** (`Broker`, VHost, Exchanges, Filas, Policies e Users) no canvas.');
  }

  // 2. Test Pods (ONLY when explicit create verb is present!)
  if (hasCreateVerb && /(pod.*test|test.*pod|gerar m[eé]trica|suite de teste)/.test(lower)) {
    let testTarget = 'all';
    let podName = 'sandbox-test-suite';
    let podNs = 'testing';
    if (/rabbit/.test(lower)) {
      testTarget = 'rabbitmq';
      podName = 'test-rabbitmq';
      podNs = 'messaging';
    } else if (/alert|rocket/.test(lower)) {
      testTarget = 'alertmanager';
      podName = 'test-alerts';
      podNs = 'monitoring';
    } else if (/m[eé]tric|prom/.test(lower)) {
      testTarget = 'metrics';
      podName = 'test-metrics-gen';
      podNs = 'monitoring';
    }
    const wantsGw = /gateway|kgateway|expor|rota|http/.test(lower);
    actions.push({
      id: `chat-testpod-${podName}-${Date.now()}`,
      label: `⚡ Adicionar Pod de Teste (${podName})`,
      type: 'add-test-pod',
      payload: {
        testTarget,
        name: podName,
        namespace: podNs,
        port: 8080,
        connectGateway: wantsGw
      }
    });
    replyParts.push(
      `Criei o **Pod de Teste \`${podName}\`** (\`ns: ${podNs}\`, porta \`8080\`, alvo \`${testTarget}\`)${wantsGw ? ' já conectado ao `kgateway` via `HTTPRoute`' : ''}.`
    );
  }

  // 3. Expose via kgateway / HTTPRoute
  if (/(expor|exponha|httproute|conectar.*gateway|gateway.*rota)/.test(lower) && !/(pod.*test|test.*pod)/.test(lower)) {
    if (primaryGw) {
      const targets = services.filter(s => {
        const sn = (s.data?.name || '').toLowerCase();
        if (/(mongo|postgres|mysql|redis)/.test(sn)) return false;
        return /tudo|todos/.test(lower) || lower.includes(sn);
      });
      const chosen = targets.length > 0 ? targets : services.filter(s => !/(mongo|postgres|mysql|redis)/.test((s.data?.name || '').toLowerCase())).slice(0, 1);
      chosen.forEach(svc => {
        const svcName = svc.data.name;
        const svcNs = svc.data.namespace || 'default';
        const svcPort =
          svc.data?.type === 'test-pod'
            ? Number(svc.data.port) || 8080
            : Number(svc.data.port) === 5672
            ? 15672
            : Number(svc.data.port) || (svcName.toLowerCase().includes('rocketchat') ? 3000 : 80);
        actions.push({
          id: `chat-route-${svcNs}-${svcName}-${Date.now()}`,
          label: `⚡ Criar HTTPRoute p/ ${svcName}`,
          type: 'create-httproute',
          payload: {
            gatewayId: primaryGw.id,
            gatewayName: primaryGw.data.name || 'sandbox-gateway',
            gatewayNamespace: primaryGw.data.namespace || 'kgateway-system',
            serviceId: svc.id,
            serviceName: svcName,
            servicePort: svcPort,
            namespace: svcNs,
            hostname: `${svcName}.local`,
            path: '/'
          }
        });
      });
      if (chosen.length > 0) {
        replyParts.push(`Criei e conectei \`HTTPRoute\` via **${primaryGw.data.name}** para: ${chosen.map(c => `\`${c.data.name}\``).join(', ')}.`);
      }
    } else {
      replyParts.push('Nenhum card `Gateway (kgateway)` encontrado no canvas — sincronize o cluster ou arraste o card `Gateway (kgateway)`.');
    }
  }

  // 4. Auto-connect / Evaluate / Deploy Pipeline
  if (/(conectar tudo|auto-?conect)/.test(lower)) {
    actions.push({ id: `chat-connect-${Date.now()}`, label: '⚡ Conectar Tudo', type: 'auto-connect-all', payload: {} });
    replyParts.push('Executei a conexão inteligente de todas as integrações detectadas no canvas.');
  }
  if (/(avaliar|revisar|auditar).*(arquitetura|topologia|canvas|cluster)/.test(lower)) {
    clientCommand = 'open-advisor';
    replyParts.push('Abrindo a **Avaliação de Integrações & Arquitetura IA** agora.');
  }
  if (/(aplicar no cluster|fazer deploy|deployar|subir no cluster|rodar pipeline)/.test(lower)) {
    clientCommand = 'open-pipeline';
    replyParts.push('Abrindo o **Plan & Pipeline SRE IA** para validar e aplicar os manifestos no cluster!');
  }

  if (actions.length > 0 || clientCommand) {
    return {
      reply: replyParts.join(' '),
      actions,
      clientCommand,
      source: 'motor'
    };
  }

  // 5. Fallback to Ollama for open architectural / troubleshooting questions
  try {
    const sysPrompt =
      'Você é o assistente SRE Kubernetes embarcado no chat do K8s Visual Sandbox. Responda em português de forma direta, prática e técnica (máx. 5 linhas). O usuário pode consultar logs/pods/rotas/eventos do cluster, escalar/reiniciar deployments ou pedir para instalar stacks (Observabilidade, ChatOps, RabbitMQ) e expor serviços via kgateway.';
    const userPrompt = `Cluster ativo: ${targetCluster || 'nenhum'}\nCards no canvas: ${nodes.map(n => `${n.data?.type}:${n.data?.namespace || 'default'}/${n.data?.name}`).join(', ') || 'nenhum'}\nPergunta do usuário: ${text}`;
    const resp = await this.invokeLangChain(sysPrompt, userPrompt, () => {});
    if (!resp.skipped && resp.raw) {
      return {
        reply: stripThinkTags(resp.raw),
        actions: [],
        clientCommand: null,
        source: 'ollama'
      };
    }
  } catch {}

  return {
    reply:
      'Converse comigo sobre o cluster! Experimente: "me traga os logs do pod teste rabbit", "mostre os pods", "status do kgateway", "escale o rabbitmq para 2 réplicas", "instale a stack de observabilidade" ou "aplique no cluster".',
    actions: [],
    clientCommand: null,
    source: 'motor'
  };
}

// Validates human-edited YAML, checks cross-resource blast radius, and computes safe propagations
