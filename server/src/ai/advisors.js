import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import { normalizeChannelSlug, stripThinkTags, extractJsonBlock } from './utils.js';
import { summarizeLlmTelemetry } from './llmClient.js';
import { getMultiClusterTopology } from '../multiClusterService.js';
import { AuditService } from '../auditService.js';

const execAsync = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BUILTIN_STACKS_META = [
  { id: 'observability-full', name: 'Observabilidade Completa', summary: 'Prometheus + Alertmanager + Grafana + Alert/Record Rules' },
  { id: 'rocketchat-chatops', name: 'Rocket.Chat + MongoDB', summary: 'ChatOps + Incoming Webhooks para alertas e notificações de deploy' },
  { id: 'rabbitmq-messaging', name: 'RabbitMQ Mensageria Completa', summary: 'Broker AMQP + Management + Prometheus :15692 + VHosts/Exchanges/Queues' },
  { id: 'observability-rocketchat', name: 'Observabilidade + Rocket.Chat', summary: 'Combo completo de monitoramento + alertas no Rocket.Chat' }
];

function loadAvailableStacksCatalog() {
  const registryPath = path.resolve(__dirname, '../../../client/src/catalog/registry.json');
  const dynamicStacks = [];
  try {
    if (fs.existsSync(registryPath)) {
      const parsed = JSON.parse(fs.readFileSync(registryPath, 'utf-8'));
      for (const s of parsed.stacks || []) {
        if (s.template?.id) {
          dynamicStacks.push({
            id: s.template.id,
            name: s.template.name,
            summary: s.template.subtitle || s.template.description || ''
          });
        }
      }
    }
  } catch {}
  return [...BUILTIN_STACKS_META, ...dynamicStacks];
}

export async function adviseTopology({ cluster, nodes = [], edges = [], triggerNodeId = null, useLlm = false }) {
  const targetCluster = cluster || this.clusterService.activeCluster;
  const existingResources = targetCluster
    ? await this.clusterService.getClusterResources(targetCluster, 'all')
    : { items: [], namespaces: [] };

  const advisoriesByNode = {};
  const addAdvice = (nodeId, advice) => {
    if (!advisoriesByNode[nodeId]) advisoriesByNode[nodeId] = [];
    if (!advisoriesByNode[nodeId].some(a => a.title === advice.title)) {
      advisoriesByNode[nodeId].push(advice);
    }
  };

  const isConnected = (idA, idB) =>
    edges.some(e => (e.source === idA && e.target === idB) || (e.source === idB && e.target === idA));

  const existingItems = existingResources.items || [];
  const byType = t => nodes.filter(n => n.data?.type === t);
  const deployments = byType('deployment');
  const services = [...byType('service'), ...byType('headless-service')];
  const rcWebhooks = byType('rocketchat-webhook');
  const rabbitBrokers = byType('rabbitmq-broker');

  const promNode = deployments.find(n => (n.data?.name || '').toLowerCase().includes('prometheus'));
  const amNode = deployments.find(n => (n.data?.name || '').toLowerCase().includes('alertmanager'));
  const grafNode = deployments.find(n => (n.data?.name || '').toLowerCase().includes('grafana'));
  const rcNode = deployments.find(
    n => n.data?.appKind === 'rocketchat' || (n.data?.name || '').toLowerCase().includes('rocketchat')
  );
  const mongoNode = deployments.find(
    n => n.data?.appKind === 'mongodb' || (n.data?.name || '').toLowerCase().includes('mongo')
  );

  // 1. Check cross-stack integrations & missing links per card
  if (amNode && rcWebhooks.length > 0) {
    rcWebhooks.forEach(wh => {
      if (!isConnected(amNode.id, wh.id)) {
        addAdvice(amNode.id, {
          kind: 'integration',
          severity: 'info',
          title: `Integrar com ${wh.data.name}`,
          detail: `Conecte o Alertmanager ao webhook '${wh.data.name}' (${wh.data.channel || '#alerts'}) para disparar alertas direto no Rocket.Chat.`,
          source: 'motor'
        });
      }
    });
  } else if (amNode && rcNode && !isConnected(amNode.id, rcNode.id)) {
    addAdvice(amNode.id, {
      kind: 'integration',
      severity: 'info',
      title: `Enviar alertas para ${rcNode.data.name}`,
      detail: `Alertmanager pode enviar notificações para o Rocket.Chat. Adicione um card 'Rocket.Chat Webhook' ou conecte diretamente.`,
      source: 'motor'
    });
  }

  // Technical debt: Rocket.Chat added when Alertmanager already exists in cluster without rocketchat receiver
  const existingAm = existingItems.find(i => i.kind === 'Deployment' && i.name.toLowerCase().includes('alertmanager'));
  const existingAmCm = existingItems.find(i => i.kind === 'ConfigMap' && i.name.toLowerCase().includes('alertmanager'));
  if (rcNode && existingAm && !String(existingAmCm?.data?.['alertmanager.yml'] || '').includes('rocketchat')) {
    addAdvice(rcNode.id, {
      kind: 'tech-debt',
      severity: 'warn',
      title: 'Pendência Técnica: Atualizar Alertmanager existente',
      detail: `O Alertmanager (${existingAm.namespace}/${existingAm.name}) já está no cluster sem o webhook do Rocket.Chat. A Pipeline IA reconciliará o alertmanager.yml e reiniciará o pod automaticamente.`,
      source: 'motor'
    });
    if (amNode) {
      addAdvice(amNode.id, {
        kind: 'tech-debt',
        severity: 'warn',
        title: 'Reconciliação necessária (Webhook Rocket.Chat)',
        detail: `Alertmanager precisa recarregar alertmanager.yml com a rota para o Rocket.Chat (será ajustado automaticamente no Apply da Pipeline IA).`,
        source: 'motor'
      });
    }
  }

  // Technical debt: RabbitMQ added when Prometheus already exists without rabbitmq scrape job
  const existingProm = existingItems.find(i => i.kind === 'Deployment' && i.name.toLowerCase().includes('prometheus'));
  const existingPromCm = existingItems.find(i => i.kind === 'ConfigMap' && i.name.toLowerCase().includes('prometheus'));
  rabbitBrokers.forEach(broker => {
    if (promNode) {
      addAdvice(broker.id, {
        kind: 'integration',
        severity: 'info',
        title: 'Coleta de métricas no Prometheus (:15692)',
        detail: `Plugin rabbitmq_prometheus ativo na porta 15692. O Prometheus (${promNode.data.name}) coletará métricas de filas e mensagens automaticamente.`,
        source: 'motor'
      });
    }
    if (existingProm && existingPromCm && !String(existingPromCm.data?.['prometheus.yml'] || '').includes(broker.data.name)) {
      addAdvice(broker.id, {
        kind: 'tech-debt',
        severity: 'warn',
        title: 'Pendência Técnica: Reconciliar Prometheus existente',
        detail: `O Prometheus (${existingProm.namespace}/${existingProm.name}) já está no cluster sem o scrape do RabbitMQ. A Pipeline IA adicionará o job :15692 e reiniciará o Prometheus.`,
        source: 'motor'
      });
      if (promNode) {
        addAdvice(promNode.id, {
          kind: 'tech-debt',
          severity: 'warn',
          title: 'Novo target RabbitMQ (:15692) pendente',
          detail: `Atualize/reconcilie o prometheus-config para iniciar o scraping do broker '${broker.data.name}'.`,
          source: 'motor'
        });
      }
    }
  });

  // Rocket.Chat without MongoDB
  if (rcNode && !mongoNode && !existingItems.some(i => i.kind === 'Deployment' && i.name.toLowerCase().includes('mongo'))) {
    addAdvice(rcNode.id, {
      kind: 'tech-debt',
      severity: 'error',
      title: 'Dependência obrigatória: MongoDB ReplicaSet (rs0)',
      detail: 'Rocket.Chat não inicia sem MongoDB configurado com ReplicaSet rs0. Arraste o card "MongoDB (ReplicaSet)" ou adicione a stack Rocket.Chat.',
      source: 'motor'
    });
  }

  // (Deployments without Service are handled in section 1.5 with worker-awareness and 1-click create-service action)

  // Grafana without Prometheus
  if (grafNode && !promNode && !existingProm) {
    addAdvice(grafNode.id, {
      kind: 'integration',
      severity: 'warn',
      title: 'Datasource Prometheus ausente',
      detail: 'Adicione um servidor Prometheus para que o Grafana tenha métricas reais para consultar.',
      source: 'motor'
    });
  }

  // RabbitMQ Queue without DLX / Policy
  const policies = byType('rabbitmq-policy');
  byType('rabbitmq-queue').forEach(q => {
    const qName = (q.data?.queueName || q.data?.name || '').toLowerCase();
    if (!qName.includes('dlq') && !q.data?.deadLetterExchange && policies.length === 0) {
      addAdvice(q.id, {
        kind: 'recommendation',
        severity: 'info',
        title: 'Configurar Dead Letter Exchange (DLX)',
        detail: `Considere vincular uma DLX ou uma RabbitMQ Policy à fila '${q.data.queueName || q.data.name}' para não perder mensagens com falha.`,
        source: 'motor'
      });
    }
  });

  // Rocket.Chat Channel & Typo Check for PrometheusRule alerts
  const promRuleNodes = byType('prometheusrule');
  if (promRuleNodes.length > 0) {
    const rcChannelsInfo = await this.getRocketChatChannels(targetCluster, existingResources);
    const chPlan = this.analyzeRocketChatChannels(nodes, [], rcChannelsInfo.channels);
    chPlan.findings.forEach(f => {
      const targets = f.nodeIds.length > 0 ? f.nodeIds : [promRuleNodes[0].id];
      if (f.status === 'typo') {
        targets.forEach(nid => {
          addAdvice(nid, {
            kind: 'tech-debt',
            severity: 'warn',
            title: `Typo de canal: ${f.requested} ➔ ${f.suggestedExisting}`,
            detail: `${f.message} Alertas afetados: ${f.alerts.join(', ')}.`,
            source: 'motor'
          });
        });
      } else if (f.status === 'missing') {
        targets.forEach(nid => {
          addAdvice(nid, {
            kind: 'tech-debt',
            severity: 'info',
            title: `Canal novo no Rocket.Chat: ${f.requested}`,
            detail: `${f.message} Alertas: ${f.alerts.join(', ')}.`,
            source: 'motor'
          });
        });
      }
    });
  }

  // 1.35 LIVE CLUSTER FAULT DETECTION & 1-CLICK SELF-HEALING REPAIR
  nodes.forEach(n => {
    const liveItem = existingItems.find(
      i =>
        (i.name || '').toLowerCase() === (n.data?.name || '').toLowerCase() &&
        (i.namespace || 'default') === (n.data?.namespace || 'default') &&
        i.health === 'error'
    );
    const isBroken = n.data?.clusterHealth === 'error' || Boolean(liveItem);
    if (!isBroken) return;

    const reason = liveItem?.healthReason || n.data?.clusterHealthReason || 'Recurso degradado/quebrado no cluster.';
    if (n.data?.type === 'httproute') {
      const targetSvcName = n.data?.backendService || liveItem?.spec?.rules?.[0]?.backendRefs?.[0]?.name || '';
      const rtNs = n.data?.namespace || 'default';
      const liveSvc = existingItems.find(i => i.kind === 'Service' && i.name === targetSvcName && i.namespace === rtNs);
      const svcPorts = liveSvc?.spec?.ports || [];
      const httpPortObj =
        svcPorts.find(p => /^(http|web|management|ui)$/i.test(p.name || '') || [80, 8080, 3000, 15672, 9090, 9093].includes(Number(p.port))) ||
        svcPorts[0];
      const correctPort = httpPortObj ? Number(httpPortObj.port) : 80;

      addAdvice(n.id, {
        kind: 'tech-debt',
        severity: 'error',
        title: `🔴 Quebrado no Cluster: ${n.data.name}`,
        detail: `${reason} — O Service '${rtNs}/${targetSvcName}' escuta na porta ${correctPort}. Clique abaixo para consertar o HTTPRoute e aplicar o reparo direto no cluster!`,
        source: 'motor',
        action: {
          id: `repair-httproute-${rtNs}-${n.data.name}`,
          label: `🔧 Consertar & Aplicar Reparo no Cluster (porta :${correctPort})`,
          type: 'repair-cluster-resource',
          payload: {
            kind: 'HTTPRoute',
            nodeId: n.id,
            name: n.data.name,
            namespace: rtNs,
            parentGateway: n.data?.parentGateway || 'sandbox-gateway',
            parentNamespace: n.data?.parentNamespace || 'kgateway-system',
            hostname: n.data?.hostname || `${targetSvcName}.local`,
            path: n.data?.path || '/',
            backendService: targetSvcName,
            backendPort: correctPort
          }
        }
      });
    } else {
      addAdvice(n.id, {
        kind: 'tech-debt',
        severity: 'error',
        title: `🔴 Quebrado no Cluster: ${n.data?.name}`,
        detail: `${reason} — Inspecione as abas Logs e Describe para diagnosticar ou re-aplique o recurso.`,
        source: 'motor'
      });
    }
  });

  // 1.4 UNIVERSAL PREREQUISITE-FIRST DEPENDENCY GUARD (runs BEFORE Gateway/exposure suggestions)
  const hasNodeOrCluster = (nodePred, clusterPred) =>
    nodes.some(nodePred) || existingItems.some(clusterPred);

  const hasRabbitBroker = hasNodeOrCluster(
    n => n.data?.type === 'rabbitmq-broker',
    i => i.kind === 'Deployment' && (i.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker' || (i.name || '').toLowerCase().includes('rabbit'))
  );
  const hasPrometheus = hasNodeOrCluster(
    n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('prometheus'),
    i => i.kind === 'Deployment' && (i.name || '').toLowerCase().includes('prometheus')
  );
  const hasAlertmanager = hasNodeOrCluster(
    n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('alertmanager'),
    i => i.kind === 'Deployment' && (i.name || '').toLowerCase().includes('alertmanager')
  );
  const hasMongo = hasNodeOrCluster(
    n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('mongo'),
    i => i.kind === 'Deployment' && (i.name || '').toLowerCase().includes('mongo')
  );
  const hasRocketChat = hasNodeOrCluster(
    n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('rocketchat'),
    i => i.kind === 'Deployment' && (i.name || '').toLowerCase().includes('rocketchat')
  );

  const nodesMissingPrereq = new Set();

  // Check every node's mandatory prerequisites before suggesting secondary integrations (like Gateway/HTTPRoute)
  nodes.forEach(n => {
    const t = n.data?.type || '';
    const nm = (n.data?.name || '').toLowerCase();

    // Test Pods prerequisites
    if (t === 'test-pod') {
      const target = (n.data?.testTarget || 'all').toLowerCase();
      if ((target === 'rabbitmq' || target === 'all') && !hasRabbitBroker && target === 'rabbitmq') {
        nodesMissingPrereq.add(n.id);
        addAdvice(n.id, {
          kind: 'tech-debt',
          severity: 'error',
          title: 'Dependência ausente: RabbitMQ Broker',
          detail: `O pod de teste '${n.data.name}' precisa do RabbitMQ Broker no plano ou no cluster antes de ser testado ou exposto. Instale a Stack RabbitMQ primeiro.`,
          source: 'motor',
          action: {
            id: `prereq-rmq-${n.id}`,
            label: '⚡ Adicionar Stack RabbitMQ & Conectar',
            type: 'add-stack',
            payload: { stackId: 'rabbitmq-messaging' }
          }
        });
      }
      if (target === 'alertmanager' && !hasAlertmanager) {
        nodesMissingPrereq.add(n.id);
        addAdvice(n.id, {
          kind: 'tech-debt',
          severity: 'error',
          title: 'Dependência ausente: Alertmanager',
          detail: `O pod de teste '${n.data.name}' precisa do Alertmanager (Stack Observabilidade) para disparar alertas sintéticos.`,
          source: 'motor',
          action: {
            id: `prereq-am-${n.id}`,
            label: '⚡ Adicionar Stack Observabilidade & Conectar',
            type: 'add-stack',
            payload: { stackId: 'observability-full' }
          }
        });
      }
      if (target === 'metrics' && !hasPrometheus) {
        nodesMissingPrereq.add(n.id);
        addAdvice(n.id, {
          kind: 'tech-debt',
          severity: 'error',
          title: 'Dependência ausente: Prometheus',
          detail: `O gerador de métricas '${n.data.name}' precisa do Prometheus no plano ou no cluster para coletar /metrics.`,
          source: 'motor',
          action: {
            id: `prereq-prom-${n.id}`,
            label: '⚡ Adicionar Stack Observabilidade & Conectar',
            type: 'add-stack',
            payload: { stackId: 'observability-full' }
          }
        });
      }
      if (target === 'all' && !hasRabbitBroker && !hasPrometheus && !hasRocketChat) {
        nodesMissingPrereq.add(n.id);
        addAdvice(n.id, {
          kind: 'tech-debt',
          severity: 'warn',
          title: 'Nenhuma stack alvo no plano para testar',
          detail: `A Suite de Testes '${n.data.name}' ainda não tem nenhum serviço alvo (Observabilidade, ChatOps ou RabbitMQ) no plano ou no cluster.`,
          source: 'motor',
          action: {
            id: `prereq-all-${n.id}`,
            label: '⚡ Adicionar Stack Observabilidade & Conectar',
            type: 'add-stack',
            payload: { stackId: 'observability-full' }
          }
        });
      }
    }

    // RabbitMQ entities without Broker
    if (['rabbitmq-vhost', 'rabbitmq-exchange', 'rabbitmq-queue', 'rabbitmq-policy', 'rabbitmq-user'].includes(t) && !hasRabbitBroker) {
      nodesMissingPrereq.add(n.id);
      addAdvice(n.id, {
        kind: 'tech-debt',
        severity: 'error',
        title: 'Dependência ausente: RabbitMQ Broker',
        detail: `O recurso '${n.data.name}' (${t}) exige um RabbitMQ Broker ativo no plano ou no cluster.`,
        source: 'motor',
        action: {
          id: `prereq-rmq-entity-${n.id}`,
          label: '⚡ Adicionar Stack RabbitMQ & Conectar',
          type: 'add-stack',
          payload: { stackId: 'rabbitmq-messaging' }
        }
      });
    }

    // PrometheusRule / RecordingRule without Prometheus
    if ((t === 'prometheusrule' || t === 'recordingrule') && !hasPrometheus) {
      nodesMissingPrereq.add(n.id);
      addAdvice(n.id, {
        kind: 'tech-debt',
        severity: 'error',
        title: 'Dependência ausente: Prometheus',
        detail: `A regra '${n.data.name}' não terá efeito sem o Prometheus no plano ou no cluster.`,
        source: 'motor',
        action: {
          id: `prereq-rule-prom-${n.id}`,
          label: '⚡ Adicionar Stack Observabilidade & Conectar',
          type: 'add-stack',
          payload: { stackId: 'observability-full' }
        }
      });
    }

    // Rocket.Chat Deployment without MongoDB
    if (t === 'deployment' && nm.includes('rocketchat') && !hasMongo) {
      nodesMissingPrereq.add(n.id);
      addAdvice(n.id, {
        kind: 'tech-debt',
        severity: 'error',
        title: 'Dependência ausente: MongoDB (rs0)',
        detail: `O Rocket.Chat exige MongoDB com ReplicaSet rs0 no mesmo namespace para iniciar sem CrashLoopBackOff.`,
        source: 'motor',
        action: {
          id: `prereq-mongo-${n.id}`,
          label: '⚡ Adicionar Stack ChatOps (MongoDB)',
          type: 'add-stack',
          payload: { stackId: 'rocketchat-chatops' }
        }
      });
    }
  });

  // 1.5 Gateway API (kgateway) Connection & Exposure Intelligence + Actionable 1-Click Auto-Fix
  const gatewayNodes = nodes.filter(n => n.data?.type === 'gateway');
  const httpRouteNodes = nodes.filter(n => n.data?.type === 'httproute');
  const serviceNodes = nodes.filter(n => n.data?.type === 'service' || n.data?.type === 'headless-service');
  const deploymentNodes = nodes.filter(n => n.data?.type === 'deployment');

  const isWorkerWithoutPort = n => {
    const d = n?.data || {};
    const nm = String(d.name || '').toLowerCase();
    if (d.hasExposedPort === false || d.workloadRole === 'worker') return true;
    if (d.testTarget === 'rmq-producer' || d.testTarget === 'rmq-consumer') return true;
    if ((d.port === null || d.port === undefined || Number(d.port) <= 0) && /(producer|consumer|worker|cron|job|poller|subscriber)/.test(nm)) {
      return true;
    }
    return false;
  };

  const isNativePlatformAddon = n => {
    const d = n?.data || {};
    const ns = String(d.namespace || 'default').toLowerCase();
    const nm = String(d.name || '').toLowerCase();
    return (
      (ns === 'gitops-system' && nm === 'gitea') ||
      (ns === 'argocd' && nm === 'argocd-server') ||
      (ns === 'kgateway-system' && nm === 'sandbox-gateway')
    );
  };

  // Deployment without Service -> offer 1-click Service creation (ONLY for user server workloads that expose a port!)
  deploymentNodes.forEach(dep => {
    if (isWorkerWithoutPort(dep) || isNativePlatformAddon(dep)) return;
    const depName = (dep.data?.name || '').toLowerCase();
    const depNs = dep.data?.namespace || 'default';
    const hasSvc = serviceNodes.some(
      s => (s.data?.namespace || 'default') === depNs && (
        isConnected(dep.id, s.id) ||
        (s.data?.name || '').toLowerCase() === depName ||
        (s.data?.name || '').toLowerCase().includes(depName)
      )
    );
    if (!hasSvc && depName) {
      addAdvice(dep.id, {
        kind: 'tech-debt',
        severity: 'warn',
        title: `Service ausente para '${dep.data.name}'`,
        detail: `O Deployment '${depNs}/${dep.data.name}' ainda não possui um Service no canvas para exposição interna ou roteamento via HTTPRoute.`,
        source: 'motor',
        action: {
          id: `create-svc-${depNs}-${depName}`,
          label: `⚡ Criar Service para ${dep.data.name}`,
          type: 'create-service',
          payload: {
            deploymentId: dep.id,
            deploymentName: dep.data.name,
            namespace: depNs,
            port: Number(dep.data?.port) || (depName.includes('rocketchat') ? 3000 : depName.includes('mongo') ? 27017 : 80)
          }
        }
      });
    }
  });

  httpRouteNodes.forEach(rt => {
    const rtName = rt.data?.name || 'httproute';
    const rtNs = rt.data?.namespace || 'default';
    const hasGwEdge = gatewayNodes.some(g => isConnected(g.id, rt.id));
    const hasSvcEdge = serviceNodes.some(s => isConnected(rt.id, s.id));
    const defaultGw = gatewayNodes[0];

    if (!hasGwEdge) {
      addAdvice(rt.id, {
        kind: 'integration',
        severity: 'warn',
        title: 'Conecte ao Gateway (kgateway)',
        detail: `Ligue '${rtName}' ao card Gateway (ex.: sandbox-gateway em kgateway-system) para preencher spec.parentRefs e ativar o roteamento Envoy.`,
        source: 'motor',
        ...(defaultGw
          ? {
              action: {
                id: `connect-gw-${rt.id}`,
                label: `⚡ Conectar ao ${defaultGw.data.name}`,
                type: 'connect-gateway',
                payload: {
                  routeId: rt.id,
                  gatewayId: defaultGw.id,
                  gatewayName: defaultGw.data.name,
                  gatewayNamespace: defaultGw.data.namespace || 'kgateway-system'
                }
              }
            }
          : {})
      });
    }
    if (
      !rt.data?.isCrossCluster &&
      rt.data?.backendKind !== 'Backend' &&
      !hasSvcEdge &&
      (!rt.data?.backendService || rt.data?.backendService === 'my-service')
    ) {
      const candidateSvc = serviceNodes.find(
        s =>
          (s.data?.namespace || 'default') === rtNs &&
          !/(mongo|postgres|mysql|redis)/.test((s.data?.name || '').toLowerCase()) &&
          s.data?.type !== 'headless-service'
      );
      addAdvice(rt.id, {
        kind: 'integration',
        severity: 'error',
        title: 'Service backend ausente na rota',
        detail: `Conecte '${rtName}' a um Service HTTP no mesmo namespace (${rtNs}) para definir spec.rules[].backendRefs.`,
        source: 'motor',
        ...(candidateSvc
          ? {
              action: {
                id: `connect-svc-${rt.id}`,
                label: `⚡ Conectar ao Service ${candidateSvc.data.name}`,
                type: 'connect-service',
                payload: {
                  routeId: rt.id,
                  serviceId: candidateSvc.id,
                  serviceName: candidateSvc.data.name,
                  servicePort: Number(candidateSvc.data?.port) || 80
                }
              }
            }
          : {})
      });
    }
    if (hasGwEdge && (hasSvcEdge || rt.data?.backendService)) {
      const host = rt.data?.hostname || '*';
      const path = rt.data?.path || '/';
      addAdvice(rt.id, {
        kind: 'integration',
        severity: 'info',
        title: `Rota Gateway API ativa (${path})`,
        detail: `Fluxo validado: kgateway (${rt.data?.parentGateway || 'sandbox-gateway'}) ➔ HTTPRoute (${host}${path}) ➔ Service '${rt.data?.backendService || 'conectado'}'.`,
        source: 'motor'
      });
    }
  });

  if (gatewayNodes.length > 0) {
    const primaryGw = gatewayNodes[0];
    const testPodNodes = nodes.filter(n => n.data?.type === 'test-pod');
    const exposableHttpSvcs = [
      ...serviceNodes.filter(s => {
        const sn = (s.data?.name || '').toLowerCase();
        if (/(mongo|postgres|mysql|redis)/.test(sn) || s.data?.type === 'headless-service') return false;
        const sNs = s.data?.namespace || 'default';
        const alreadyRouted = httpRouteNodes.some(
          r =>
            (r.data?.namespace || 'default') === sNs &&
            ((r.data?.backendService || '').toLowerCase() === sn || isConnected(r.id, s.id))
        );
        return !alreadyRouted;
      }),
      ...testPodNodes.filter(tp => {
        if (nodesMissingPrereq.has(tp.id)) return false; // Wait until mandatory prerequisites are installed first!
        const tn = (tp.data?.name || '').toLowerCase();
        const tNs = tp.data?.namespace || 'testing';
        const alreadyRouted = httpRouteNodes.some(
          r =>
            (r.data?.namespace || 'default') === tNs &&
            ((r.data?.backendService || '').toLowerCase() === tn || isConnected(r.id, tp.id))
        );
        return !alreadyRouted;
      })
    ];

    const resolveHttpPortForNode = svc => {
      if (svc.data?.type === 'test-pod') return Number(svc.data?.port) || 8080;
      const extra = Array.isArray(svc.data?.extraPorts) ? svc.data.extraPorts : [];
      const namedHttp = extra.find(
        p =>
          /^(http|https|web|ui|management|mgmt|api)$/i.test(String(p.name || '')) ||
          [80, 8080, 3000, 15672, 9090, 9093].includes(Number(p.port))
      );
      if (namedHttp?.port) return Number(namedHttp.port);
      const sn = (svc.data?.name || '').toLowerCase();
      const raw = Number(svc.data?.port) || 80;
      if (raw === 5672) return 15672;
      if (sn.includes('rocketchat') || sn.includes('grafana')) return 3000;
      if (sn.includes('prometheus')) return 9090;
      if (sn.includes('alertmanager')) return 9093;
      return raw;
    };

    exposableHttpSvcs.forEach(svc => {
      const svcName = svc.data?.name || 'app';
      const svcNs = svc.data?.namespace || 'default';
      const svcPort = resolveHttpPortForNode(svc);
      addAdvice(primaryGw.id, {
        kind: 'recommendation',
        severity: 'info',
        title: `Expor '${svcName}' via kgateway`,
        detail: `Gateway '${primaryGw.data?.name}' pronto! Crie e conecte automaticamente o HTTPRoute (${svcName}.local ➔ ${svcNs}/${svcName}:${svcPort}). Bancos internos permanecem protegidos.`,
        source: 'motor',
        action: {
          id: `create-httproute-${svcNs}-${svcName}`,
          label: `⚡ Criar HTTPRoute p/ ${svcName}`,
          type: 'create-httproute',
          payload: {
            gatewayId: primaryGw.id,
            gatewayName: primaryGw.data?.name || 'sandbox-gateway',
            gatewayNamespace: primaryGw.data?.namespace || 'kgateway-system',
            serviceId: svc.id,
            serviceName: svcName,
            servicePort: svcPort,
            namespace: svcNs,
            hostname: `${svcName}.local`,
            path: '/'
          }
        }
      });
    });
  }

  // 1.6 Rocket.Chat Webhook without Alertmanager / Observability Stack -> offer 1-click Observability stack addition
  const webhookNodes = nodes.filter(n => n.data?.type === 'rocketchat-webhook');
  const hasAlertmanagerNode = nodes.some(
    n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('alertmanager')
  );
  const hasAlertmanagerInCluster = existingItems.some(
    i => i.kind === 'Deployment' && (i.name || '').toLowerCase().includes('alertmanager')
  );
  if (webhookNodes.length > 0 && !hasAlertmanagerNode && !hasAlertmanagerInCluster) {
    webhookNodes.forEach(wh => {
      addAdvice(wh.id, {
        kind: 'tech-debt',
        severity: 'warn',
        title: 'Alertmanager / Observabilidade ausente',
        detail: `O webhook '${wh.data?.name}' existe no canvas, mas não há Alertmanager nem stack de observabilidade para disparar alertas. Adicione a stack completa (Prometheus + Alertmanager + Grafana) e conecte automaticamente.`,
        source: 'motor',
        action: {
          id: `add-obs-stack-for-${wh.id}`,
          label: '⚡ Adicionar Stack Observabilidade & Conectar',
          type: 'add-stack',
          payload: {
            stackId: 'observability-full',
            reason: 'Alertmanager + Prometheus + Grafana conectados ao Rocket.Chat Webhook'
          }
        }
      });
    });
  }

  // 1.7 UNIVERSAL OBSERVABILITY COVERAGE SENSOR (emits candidate signal for AI Agent whenever Prometheus is missing)
  const workloadCards = nodes.filter(n =>
    ['rabbitmq-broker', 'deployment', 'test-pod', 'gateway'].includes(n.data?.type || '')
  );
  const alreadySuggestedObs = Object.values(advisoriesByNode).some(list =>
    (list || []).some(a => a.action?.type === 'add-stack' && a.action?.payload?.stackId === 'observability-full')
  );

  if (workloadCards.length > 0 && !hasPrometheus && !alreadySuggestedObs) {
    // Anchor on primary workload (prioritize rabbitmq-broker, then user app deployment, then argocd/gitea, then gateway)
    const anchor =
      workloadCards.find(n => n.data?.type === 'rabbitmq-broker') ||
      workloadCards.find(
        n =>
          n.data?.type === 'deployment' &&
          !isNativePlatformAddon(n) &&
          !/(mongo|postgres|mysql|redis)/.test((n.data?.name || '').toLowerCase())
      ) ||
      workloadCards.find(n => (n.data?.name || '').toLowerCase() === 'argocd-server') ||
      workloadCards.find(n => n.data?.type === 'test-pod') ||
      workloadCards[0];

    if (anchor) {
      const isRmq = anchor.data?.type === 'rabbitmq-broker';
      const isArgo = (anchor.data?.name || '').toLowerCase() === 'argocd-server';
      addAdvice(anchor.id, {
        kind: 'recommendation',
        severity: 'info',
        title: isRmq
          ? 'Conectar RabbitMQ (:15692) à Observabilidade'
          : isArgo
          ? 'Monitorar ArgoCD & Cluster com Observabilidade'
          : `Observabilidade ausente para '${anchor.data.name}'`,
        detail: isRmq
          ? `O RabbitMQ Broker já expõe métricas Prometheus na porta :15692 (/metrics), mas não há Stack de Observabilidade no plano nem no cluster. Adicione Prometheus + Alertmanager + Grafana para coletar métricas e disparar alertas.`
          : isArgo
          ? `O ArgoCD e o Gitea já estão ativos no cluster, mas ainda não há Stack de Observabilidade (Prometheus + Alertmanager + Grafana) para monitorar métricas de sync GitOps, saúde dos pods e alertas.`
          : `O recurso '${anchor.data.name}' está sem monitoramento (Prometheus/Alertmanager/Grafana) no plano nem no cluster. Adicione a Stack de Observabilidade para coletar métricas e alertas.`,
        source: 'motor',
        action: {
          id: `universal-add-obs-${anchor.id}`,
          label: '⚡ Adicionar Stack Observabilidade & Conectar',
          type: 'add-stack',
          payload: { stackId: 'observability-full' }
        }
      });
    }
  }

  // 1.8 GATEWAY API EXPOSURE SENSOR FOR NATIVE GITOPS (suggests HTTPRoute via sandbox-gateway when missing)
  if (gatewayNodes.length > 0) {
    const primaryGw = gatewayNodes[0];
    const gitopsWebNodes = deploymentNodes.filter(n => {
      const nm = (n.data?.name || '').toLowerCase();
      return nm === 'argocd-server' || nm === 'gitea';
    });
    gitopsWebNodes.forEach(gn => {
      const gName = gn.data?.name;
      const gNs = gn.data?.namespace || 'default';
      const svcName = gName === 'gitea' ? 'gitea-http' : 'argocd-server';
      const svcPort = gName === 'gitea' ? 3000 : 80;
      const hasRoute = httpRouteNodes.some(
        r =>
          (r.data?.backendService || '').toLowerCase().includes(gName.split('-')[0]) ||
          (r.data?.name || '').toLowerCase().includes(gName.split('-')[0])
      );
      if (!hasRoute) {
        addAdvice(gn.id, {
          kind: 'integration',
          severity: 'info',
          title: `Expor '${gName}' via Gateway API (${primaryGw.data?.name})`,
          detail: `O '${gName}' está acessível via NodePort, mas ainda não possui uma HTTPRoute conectada ao '${primaryGw.data?.name}' para roteamento L7 por hostname.`,
          source: 'motor',
          action: {
            id: `expose-gitops-route-${gName}`,
            label: `⚡ Criar HTTPRoute para ${gName}`,
            type: 'create-httproute',
            payload: {
              namespace: gNs,
              serviceName: svcName,
              serviceNamespace: gNs,
              servicePort: svcPort,
              gatewayId: primaryGw.id,
              gatewayName: primaryGw.data?.name || 'sandbox-gateway',
              gatewayNamespace: primaryGw.data?.namespace || 'kgateway-system'
            }
          }
        });
      }
    });
  }

  // 2. Optional LangChain + Ollama Deep Integration & Adjustment Evaluation
  let aiSummary = null;
  if (useLlm && nodes.length > 0) {
    try {
      const systemPrompt =
        'Você é um arquiteto SRE Kubernetes embarcado no K8s Visual Sandbox. O cluster possui Kubernetes Gateway API com kgateway (Gateway padrão sandbox-gateway em kgateway-system). REGRAS OBRIGATÓRIAS: (1) Para expor serviços HTTP/UI (Grafana, Prometheus, Alertmanager, Rocket.Chat, APIs web), use o padrão Gateway ➔ HTTPRoute ➔ Service (NUNCA exponha bancos internos como MongoDB via Gateway). (2) Workloads com workloadRole="worker" ou hasExposedPort=false (ex.: producers, consumers, workers de fila, daemons/jobs sem containerPort) apenas fazem conexões de saída — NUNCA sugira criar Service ou HTTPRoute para eles; avalie sua conectividade com brokers/gateways, filas e observabilidade. (3) HTTPRoutes com isCrossCluster=true apontam para um Backend remoto do kgateway em outro cluster, NÃO para um Service local. Analise os cards no canvas e os recursos já ativos no cluster. Retorne SOMENTE JSON válido em português no formato: {"summary": "resumo curto em 1-2 frases", "installOrder": ["ordem recomendada dos serviços"], "cardAdvisories": [{"nodeName": "nome exato do card", "kind": "integration"|"tech-debt"|"recommendation", "severity": "info"|"warn", "title": "título curto (max 45 chars)", "detail": "explicação técnica concisa de como integrar ou ajustar"}]}. Gere de 2 a 5 conselhos práticos focando em integrações entre os cards presentes e ajustes em recursos já existentes.';

      const payload = {
        cluster: targetCluster || 'sandbox',
        triggerNode: triggerNodeId ? nodes.find(n => n.id === triggerNodeId)?.data?.name : null,
        canvasNodes: nodes
          .filter(n => n.data?.type !== 'control-plane' && n.data?.type !== 'worker-nodes')
          .map(n => ({
            name: n.data?.name,
            type: n.data?.type,
            namespace: n.data?.namespace || 'default',
            workloadRole: n.data?.workloadRole || (n.data?.hasExposedPort === false ? 'worker' : undefined),
            hasExposedPort: n.data?.hasExposedPort,
            port: n.data?.port ?? null,
            isCrossCluster: Boolean(n.data?.isCrossCluster),
            targetCluster: n.data?.targetCluster || undefined
          })),
        clusterDeployments: existingItems
          .filter(i => i.kind === 'Deployment')
          .map(i => `${i.namespace}/${i.name}`)
      };

      const aiResp = await this.invokeLangChain(systemPrompt, JSON.stringify(payload, null, 2), () => {});
      if (!aiResp.skipped) {
        const parsed = extractJsonBlock(aiResp.raw);
        if (parsed) {
          aiSummary = {
            summary: parsed.summary || '',
            installOrder: parsed.installOrder || []
          };
          (parsed.cardAdvisories || []).forEach(adv => {
            const matchedNode = nodes.find(
              n => (n.data?.name || '').toLowerCase() === String(adv.nodeName || '').toLowerCase()
            );
            if (matchedNode && adv.title) {
              const inferredAction = this.inferActionForAdvisory(matchedNode, adv, nodes, edges, existingItems);
              const actionSig = inferredAction
                ? `${inferredAction.type}:${inferredAction.payload?.stackId || inferredAction.payload?.serviceName || inferredAction.payload?.gatewayName || ''}`
                : null;
              const existingList = advisoriesByNode[matchedNode.id] || [];
              const alreadyCovered = actionSig
                ? existingList.some(a => {
                    if (!a.action) return false;
                    const sig = `${a.action.type}:${a.action.payload?.stackId || a.action.payload?.serviceName || a.action.payload?.gatewayName || ''}`;
                    return sig === actionSig;
                  })
                : false;
              if (!alreadyCovered) {
                addAdvice(matchedNode.id, {
                  kind: adv.kind || 'recommendation',
                  severity: adv.severity || 'info',
                  title: adv.title,
                  detail: adv.detail || '',
                  source: 'ollama',
                  ...(inferredAction ? { action: inferredAction } : {})
                });
              }
            }
          });
        }
      }
    } catch {
      // Non-blocking: deterministic advisories are already populated
    }
  }

  return {
    advisoriesByNode,
    aiSummary,
    model: this.getConfig().model
  };
}

// On-demand AI Log OR Describe Analysis (invoked ONLY when user clicks to save tokens)

export function inferActionForAdvisory(matchedNode, adv, nodes = [], edges = [], existingItems = []) {
  const text = `${adv.title || ''} ${adv.detail || ''}`.toLowerCase();
  const nodeType = matchedNode?.data?.type || '';
  const nodeName = (matchedNode?.data?.name || '').toLowerCase();
  const nodeNs = matchedNode?.data?.namespace || 'default';

  const gateways = nodes.filter(n => n.data?.type === 'gateway');
  const services = nodes.filter(n => n.data?.type === 'service' || n.data?.type === 'headless-service');
  const hasAlertmanager =
    nodes.some(n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('alertmanager')) ||
    existingItems.some(i => i.kind === 'Deployment' && (i.name || '').toLowerCase().includes('alertmanager'));

  // 1. Webhook / Alertmanager / Observability
  if (nodeType === 'rocketchat-webhook' || /webhook|alertmanager|observabilid/.test(text)) {
    if (!hasAlertmanager) {
      return {
        id: `ai-add-obs-${matchedNode.id}`,
        label: '⚡ Adicionar Stack Observabilidade (Alertmanager) & Conectar',
        type: 'add-stack',
        payload: { stackId: 'observability-full' }
      };
    }
    return {
      id: `ai-connect-webhook-${matchedNode.id}`,
      label: '⚡ Conectar Alertmanager ➔ Webhook',
      type: 'auto-connect-all',
      payload: { focusNodeId: matchedNode.id }
    };
  }

  // 2. Keep internal DB (MongoDB/Postgres/Redis) strictly ClusterIP and not exposed via Gateway
  if (/não exponha|manter.*interno|banco.*interno|clusterip/.test(text) && /(mongo|postgres|mysql|redis)/.test(nodeName + text)) {
    const dbPort = nodeName.includes('mongo') ? 27017 : nodeName.includes('postgres') ? 5432 : nodeName.includes('redis') ? 6379 : 3306;
    return {
      id: `ai-internal-db-${matchedNode.id}`,
      label: `⚡ Garantir Service ${matchedNode.data.name} ClusterIP Interno`,
      type: 'ensure-service-config',
      payload: {
        deploymentId: matchedNode.id,
        serviceName: matchedNode.data.name,
        namespace: nodeNs,
        serviceType: 'ClusterIP',
        port: dbPort,
        ensureNoGateway: true
      }
    };
  }

  // 3. Create / Wire HTTPRoute via kgateway
  if (/httproute|expor.*gateway|rota.*gateway/.test(text) && !/não exponha/.test(text)) {
    const primaryGw = gateways[0];
    const targetSvc =
      services.find(s => !/(mongo|postgres|mysql|redis)/.test((s.data?.name || '').toLowerCase()) && text.includes((s.data?.name || '').toLowerCase())) ||
      services.find(s => (s.data?.namespace || 'default') === nodeNs && !/(mongo|postgres|mysql|redis)/.test((s.data?.name || '').toLowerCase())) ||
      services.find(s => !/(mongo|postgres|mysql|redis)/.test((s.data?.name || '').toLowerCase()));

    if (primaryGw && targetSvc) {
      const svcName = targetSvc.data.name;
      const svcNs = targetSvc.data.namespace || 'default';
      const extra = Array.isArray(targetSvc.data?.extraPorts) ? targetSvc.data.extraPorts : [];
      const namedHttp = extra.find(
        p =>
          /^(http|https|web|ui|management|mgmt|api)$/i.test(String(p.name || '')) ||
          [80, 8080, 3000, 15672, 9090, 9093].includes(Number(p.port))
      );
      const rawPort = Number(targetSvc.data.port) || 80;
      const svcPort = targetSvc.data?.type === 'test-pod'
        ? Number(targetSvc.data.port) || 8080
        : namedHttp?.port
        ? Number(namedHttp.port)
        : rawPort === 5672
        ? 15672
        : svcName.toLowerCase().includes('rocketchat')
        ? 3000
        : rawPort;
      return {
        id: `ai-create-httproute-${svcNs}-${svcName}`,
        label: `⚡ Criar HTTPRoute (${svcName}.local ➔ ${svcName}:${svcPort})`,
        type: 'create-httproute',
        payload: {
          gatewayId: primaryGw.id,
          gatewayName: primaryGw.data.name || 'sandbox-gateway',
          gatewayNamespace: primaryGw.data.namespace || 'kgateway-system',
          serviceId: targetSvc.id,
          serviceName: svcName,
          servicePort: svcPort,
          namespace: svcNs,
          hostname: `${svcName}.local`,
          path: '/'
        }
      };
    }
  }

  // 4. Configure Service / ClusterIP / Port for a Deployment
  if (nodeType === 'deployment' && /service|clusterip|porta|port/.test(text)) {
    const expectedPort = nodeName.includes('rocketchat')
      ? 3000
      : nodeName.includes('grafana')
      ? 3000
      : nodeName.includes('prometheus')
      ? 9090
      : nodeName.includes('alertmanager')
      ? 9093
      : nodeName.includes('mongo')
      ? 27017
      : Number(matchedNode.data?.port) || 80;
    return {
      id: `ai-ensure-svc-${matchedNode.id}`,
      label: `⚡ Configurar Service ${matchedNode.data.name} (ClusterIP :${expectedPort})`,
      type: 'ensure-service-config',
      payload: {
        deploymentId: matchedNode.id,
        serviceName: matchedNode.data.name,
        namespace: nodeNs,
        serviceType: 'ClusterIP',
        port: expectedPort
      }
    };
  }

  // 5. Generic connection / integration fix
  if (/conect|integr|vincul|ligar|scrape/.test(text)) {
    return {
      id: `ai-autoconnect-${matchedNode.id}`,
      label: '⚡ Conectar Integrações Automaticamente',
      type: 'auto-connect-all',
      payload: { focusNodeId: matchedNode.id }
    };
  }

  return null;
}

// Real-time streaming Card Advisor with live stages, detailed O quê/Como/Por quê/Para quê logs, and live Ollama token stream
export async function adviseTopologyStream({ cluster, nodes = [], edges = [], triggerNodeId = null, useLlm = true }, emit) {
  const targetCluster = cluster || this.clusterService.activeCluster;
  const cfg = this.getConfig();
  const startedAt = new Date().toISOString();
  const capturedLogs = [];

  const log = (level, message) => {
    const entry = {
      type: 'log',
      timestamp: new Date().toISOString(),
      level,
      message
    };
    capturedLogs.push({ timestamp: entry.timestamp, level, message });
    emit(entry);
  };

  const setStep = (id, status, summary = '') => {
    emit({
      type: 'step',
      id,
      status,
      summary,
      timestamp: new Date().toISOString()
    });
  };

  const stepsInit = [
    { id: 'cluster-scan', name: '1. Inspeção do Cluster Real', status: 'pending' },
    { id: 'topology-map', name: '2. Mapeamento da Topologia & Arestas', status: 'pending' },
    { id: 'motor-audit', name: '3. Auditoria de Integrações & Pendências', status: 'pending' },
    { id: 'ollama-agent', name: `4. Raciocínio do Agente IA (${cfg.model})`, status: 'pending' },
    { id: 'conclusions', name: '5. Conclusões & Atualização dos Cards', status: 'pending' }
  ];

  emit({ type: 'init', cluster: targetCluster, model: cfg.model, steps: stepsInit });

  log('info', `Iniciando avaliação de arquitetura e integrações no cluster '${targetCluster || 'standalone'}' (Modelo: ${cfg.model}).`);
  if (triggerNodeId) {
    const trig = nodes.find(n => n.id === triggerNodeId);
    if (trig) {
      log('info', `Gatilho: recurso '${trig.data?.name || triggerNodeId}' (${trig.data?.type}) adicionado/selecionado.`);
    }
  }

  // STEP 1: Cluster Scan
  setStep('cluster-scan', 'running', 'Consultando recursos já instalados no cluster...');
  log('info', '[Etapa 1/5 — Inspeção do Cluster]');
  log('info', '   • O quê: Leitura de Deployments, Services, ConfigMaps, Secrets e Namespaces ativos.');
  log('info', `   • Como:  kubectl get via ClusterService no contexto kind-${targetCluster || 'nenhum'}.`);
  log('info', '   • Para quê: Detectar recursos já existentes que precisam se adaptar às novas stacks (pendências técnicas).');

  const existingResources = targetCluster
    ? await this.clusterService.getClusterResources(targetCluster, 'all')
    : { items: [], namespaces: [], nodes: [] };
  const existingItems = existingResources.items || [];
  const existingDeps = existingItems.filter(i => i.kind === 'Deployment');

  setStep('cluster-scan', 'passed', `${existingItems.length} recurso(s) ativos (${existingDeps.length} deployments)`);
  log(
    'success',
    `   ✓ Conclusão Etapa 1: ${existingItems.length} recurso(s) encontrado(s) no cluster (${existingDeps.map(d => `${d.namespace}/${d.name}`).join(', ') || 'cluster limpo'}).`
  );

  // STEP 2: Topology Map
  setStep('topology-map', 'running', 'Mapeando cards, namespaces e conexões do canvas...');
  const workloadNodes = nodes.filter(
    n => n.data?.type !== 'control-plane' && n.data?.type !== 'worker-nodes'
  );
  const namespacesSet = new Set(workloadNodes.map(n => n.data?.namespace || 'default'));

  log('info', '[Etapa 2/5 — Mapeamento da Topologia]');
  log('info', `   • O quê: ${workloadNodes.length} card(s) de recurso e ${edges.length} conexão(ões) visual(is) distribuídos em ${namespacesSet.size} namespace(s): [${Array.from(namespacesSet).join(', ') || 'nenhum'}].`);
  log('info', '   • Como:  Indexação de tipos (Observabilidade, ChatOps, RabbitMQ, Workloads, Rede, Configs) e matriz de adjacência das arestas.');
  log('info', '   • Por quê: Entender quais stacks já conversam entre si e quais integrações ainda estão desconectadas.');
  setStep('topology-map', 'passed', `${workloadNodes.length} cards • ${edges.length} conexões`);

  // STEP 3: Deterministic Sensors (Facts & Candidate Signals — AI Agent decides official recommendations!)
  setStep('motor-audit', 'running', 'Coletando fatos objetivos e sinais candidatos para o Agente IA...');
  log('info', '[Etapa 3/5 — Sensores Determinísticos (Fatos & Sinais para a IA)]');
  log('info', '   • O quê: Coleta de fatos objetivos (erros reais no cluster, dependências obrigatórias) e sinais candidatos (Services, rotas, observabilidade).');
  log('info', '   • Como:  Cruzamento determinístico entre canvas e cluster real — guardrails rígidos são mantidos; sinais opinativos são enviados para o Agente IA decidir.');
  log('info', '   • Para quê: Dar contexto preciso ao Agente IA sem poluir os cards antes do raciocínio da IA.');

  const motorResult = await this.adviseTopology({
    cluster: targetCluster,
    nodes,
    edges,
    triggerNodeId,
    useLlm: false
  });
  const rawMotorByNode = motorResult.advisoriesByNode || {};

  // Split deterministic detections into:
  // 1) hardFactsByNode (severity === 'error' -> objective blockers / guardrails)
  // 2) candidateSignalsByNode (warn / info -> sent to AI Agent as evidence/options; used as fallback only if Ollama is offline)
  const hardFactsByNode = {};
  const candidateSignalsByNode = {};
  const candidateSignalsFlat = [];

  Object.entries(rawMotorByNode).forEach(([nodeId, list]) => {
    const cardName = nodes.find(n => n.id === nodeId)?.data?.name || nodeId;
    (list || []).forEach(adv => {
      if (adv.severity === 'error') {
        if (!hardFactsByNode[nodeId]) hardFactsByNode[nodeId] = [];
        hardFactsByNode[nodeId].push(adv);
        log('error', `   🚨 [Guardrail/${cardName}] ${adv.title}: ${adv.detail}`);
      } else {
        if (!candidateSignalsByNode[nodeId]) candidateSignalsByNode[nodeId] = [];
        candidateSignalsByNode[nodeId].push(adv);
        candidateSignalsFlat.push({
          nodeId,
          card: cardName,
          kind: adv.kind,
          severity: adv.severity,
          title: adv.title,
          detail: adv.detail,
          action: adv.action || null
        });
        log('info', `   📡 [Sinal p/ IA • ${cardName}] ${adv.title}`);
      }
    });
  });

  // Start official advisories ONLY with objective hard errors (guardrails); AI decides the rest!
  const advisoriesByNode = {};
  Object.entries(hardFactsByNode).forEach(([nid, list]) => {
    advisoriesByNode[nid] = [...list];
  });

  const hardCount = Object.values(hardFactsByNode).reduce((acc, l) => acc + l.length, 0);
  const signalCount = candidateSignalsFlat.length;

  if (hardCount > 0) {
    emit({ type: 'advisories', advisoriesByNode });
  }
  setStep('motor-audit', 'passed', `${hardCount} guardrail(s) • ${signalCount} sinal(is) p/ IA`);
  log(
    'success',
    `   ✓ Conclusão Etapa 3: ${hardCount} fato(s) crítico(s) e ${signalCount} sinal(is) candidato(s) encaminhados ao Agente IA.`
  );

  // Helper to promote motor candidate signals as safe fallback when Ollama is offline/unavailable
  const applyMotorFallback = reason => {
    Object.entries(candidateSignalsByNode).forEach(([nid, list]) => {
      if (!advisoriesByNode[nid]) advisoriesByNode[nid] = [];
      list.forEach(adv => {
        if (!advisoriesByNode[nid].some(a => a.title === adv.title)) {
          advisoriesByNode[nid].push(adv);
        }
      });
    });
    emit({ type: 'advisories', advisoriesByNode });
    log('warn', `   ↩️ Fallback determinístico ativado (${reason}): ${signalCount} sinal(is) promovidos.`);
  };

  // STEP 4: Live Streaming LangChain + Ollama Agent (Official Architectural Decider)
  let aiSummary = null;
  const resolvedRecommendedEdges = [];
  const llmInteractions = [];
  const advisorLlmTrace = {
    stage: 'advise-topology-stream',
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    latencyMs: 0,
    invoked: false,
    responded: false,
    validJson: false,
    timedOut: false,
    fallbackTriggered: false,
    fallbackReason: null,
    error: null,
    promptChars: 0,
    responseChars: 0,
    streamChunks: 0,
    estimatedInputTokens: 0,
    estimatedOutputTokens: 0,
    promptPreview: '',
    promptFull: '',
    responsePreview: '',
    rawStreamOutput: ''
  };

  if (useLlm && workloadNodes.length > 0) {
    setStep('ollama-agent', 'running', `Conectando ao Ollama (${cfg.model})...`);
    log('info', `[Etapa 4/5 — Agente Especialista IA (${cfg.model}) — Decisor Oficial]`);
    log('info', `   • O quê: Avaliar os fatos reais e os ${signalCount} sinal(is) do motor para decidir o que é pendência, integração ou recomendação em cada card.`);
    log('info', `   • Como:  Streaming via LangChain ChatOllama em ${cfg.baseUrl} (temp=${cfg.temperature}, ctx=${cfg.numCtx}).`);
    log('info', '   • Para quê: Garantir que a IA tenha autonomia arquitetural sobre recomendações e descarte falsos positivos.');

    const status = await this.getStatus();
    if (!status.online || !status.modelAvailable) {
      advisorLlmTrace.fallbackTriggered = true;
      advisorLlmTrace.fallbackReason = !status.online
        ? `Ollama offline (${status.reason || 'sem conexão'})`
        : `Modelo '${cfg.model}' indisponível no Ollama`;
      advisorLlmTrace.finishedAt = new Date().toISOString();
      llmInteractions.push(advisorLlmTrace);
      setStep('ollama-agent', 'skipped', 'Ollama indisponível — fallback motor');
      applyMotorFallback(advisorLlmTrace.fallbackReason);
    } else {
      const startedAtMs = Date.now();
      advisorLlmTrace.startedAt = new Date(startedAtMs).toISOString();
      try {
        const systemPrompt =
          'Você é o Agente Arquiteto SRE Kubernetes DECISOR embarcado no K8s Visual Sandbox. Você trabalha em conjunto com o motor determinístico: o motor coletou os fatos do cluster (hardFacts), as conexões atuais (canvasEdges), as stacks disponíveis no catálogo (availableStacks) e sinais candidatos (candidateSignals), mas É VOCÊ QUEM DECIDE quais recomendações, pendências e conexões (recommendedEdges) devem existir no plano! REGRAS OBRIGATÓRIAS: (1) Infraestrutura nativa do cluster (gitops-system/gitea, argocd/argocd-server, kgateway-system/sandbox-gateway) já possui seus Services internos prontos — NÃO acuse "Service ausente" para eles. PORÉM, avalie proativamente integrações reais de plataforma que ainda faltam: adicionar Observabilidade (observability-full) para monitorar ArgoCD/Gitea/cluster, expor argocd-server ou gitea via HTTPRoute no sandbox-gateway, ou integrar ChatOps (rocketchat-chatops) para alertas de deploy. (2) Analise os candidateSignals enviados pelo motor: aprove/refine os que fazem sentido (preenchendo signalTitle com o título exato do sinal para manter o botão 1-clique!) e descarte falsos positivos. (3) SEMPRE verifique todos os cards presentes em canvasNodes e, se houver conexões lógicas faltando entre cards JÁ existentes no plano (ex.: prometheus ➔ argocd-server, prometheus ➔ gitea, httproute ➔ workload, app ➔ banco/fila), declare-as em recommendedEdges para que o motor conecte automaticamente! (4) Workloads com workloadRole="worker" ou hasExposedPort=false apenas iniciam conexões de saída — NUNCA sugira Service ou HTTPRoute para eles. Retorne SOMENTE JSON válido em português: {"summary": "parecer arquitetural claro em 2 a 3 frases", "installOrder": ["ordem recomendada dos serviços"], "reasoning": ["passo 1 do que avaliou e por quê", "passo 2", "passo 3"], "cardAdvisories": [{"nodeName": "nome exato do card", "kind": "integration"|"tech-debt"|"recommendation", "severity": "info"|"warn", "title": "título curto", "detail": "explicação técnica clara", "signalTitle": "opcional: título exato do candidateSignal aproveitado"}], "recommendedEdges": [{"sourceName": "nome exato do card origem", "targetName": "nome exato do card destino", "label": "rótulo curto da conexão"}]}.';

        const availableStacks = loadAvailableStacksCatalog();
        const nodeNameById = new Map(nodes.map(n => [n.id, n.data?.name || n.id]));

        const payload = {
          cluster: targetCluster || 'sandbox',
          triggerNode: triggerNodeId ? nodes.find(n => n.id === triggerNodeId)?.data?.name : null,
          canvasNodes: workloadNodes.map(n => ({
            name: n.data?.name,
            type: n.data?.type,
            namespace: n.data?.namespace || 'default',
            isNativePlatform:
              (n.data?.namespace === 'gitops-system' && n.data?.name === 'gitea') ||
              (n.data?.namespace === 'argocd' && n.data?.name === 'argocd-server') ||
              (n.data?.namespace === 'kgateway-system' && n.data?.name === 'sandbox-gateway'),
            workloadRole: n.data?.workloadRole || (n.data?.hasExposedPort === false ? 'worker' : undefined),
            hasExposedPort: n.data?.hasExposedPort,
            port: n.data?.port ?? null,
            isCrossCluster: Boolean(n.data?.isCrossCluster),
            targetCluster: n.data?.targetCluster || undefined,
            envKeys: n.data?.envMap ? Object.keys(n.data.envMap) : undefined
          })),
          canvasEdges: edges.map(e => ({
            from: nodeNameById.get(e.source) || e.source,
            to: nodeNameById.get(e.target) || e.target,
            label: e.label || ''
          })),
          availableStacks,
          existingClusterDeployments: existingDeps.map(d => `${d.namespace}/${d.name}`),
          hardFacts: Object.entries(hardFactsByNode).map(([nid, list]) => ({
            card: nodes.find(n => n.id === nid)?.data?.name || nid,
            items: list.map(a => ({ title: a.title, detail: a.detail }))
          })),
          candidateSignals: candidateSignalsFlat.map(s => ({
            card: s.card,
            kind: s.kind,
            severity: s.severity,
            title: s.title,
            detail: s.detail,
            availableAction: s.action ? s.action.label : null
          }))
        };

        const payloadStr = JSON.stringify(payload, null, 2);
        advisorLlmTrace.promptChars = systemPrompt.length + payloadStr.length;
        advisorLlmTrace.estimatedInputTokens = Math.ceil(advisorLlmTrace.promptChars / 4);
        advisorLlmTrace.promptPreview = payloadStr.slice(0, 600);
        advisorLlmTrace.promptFull = payloadStr.slice(0, 8192);
        advisorLlmTrace.invoked = true;

        const llm = this.createLlm();
        const messages = [new SystemMessage(systemPrompt), new HumanMessage(payloadStr)];

        log('ai', `   ⏳ Tentativa 1/1: enviando topologia (${workloadNodes.length} cards + ${signalCount} sinais) para ${cfg.model} decidir em streaming...`);

        const stream = await llm.stream(messages);
        let fullRaw = '';
        let chunkCount = 0;
        let lastProgressEmit = 0;

        for await (const chunk of stream) {
          const textPart = typeof chunk?.content === 'string' ? chunk.content : '';
          if (!textPart) continue;
          fullRaw += textPart;
          chunkCount++;

          const now = Date.now();
          if (now - lastProgressEmit >= 350) {
            lastProgressEmit = now;
            const elapsedSec = ((now - startedAtMs) / 1000).toFixed(1);
            setStep('ollama-agent', 'running', `Decidindo recomendações (${chunkCount} tokens • ${elapsedSec}s)...`);
            emit({
              type: 'ai_stream',
              tokens: chunkCount,
              elapsedSec: Number(elapsedSec),
              preview: fullRaw.slice(-420)
            });
          }
        }

        const latencyMs = Date.now() - startedAtMs;
        const totalSec = (latencyMs / 1000).toFixed(1);
        const cleanedRaw = stripThinkTags(fullRaw);
        advisorLlmTrace.finishedAt = new Date().toISOString();
        advisorLlmTrace.latencyMs = latencyMs;
        advisorLlmTrace.streamChunks = chunkCount;
        advisorLlmTrace.responded = cleanedRaw.length > 0;
        advisorLlmTrace.responseChars = cleanedRaw.length;
        advisorLlmTrace.estimatedOutputTokens = Math.ceil(cleanedRaw.length / 4);
        advisorLlmTrace.responsePreview = cleanedRaw.slice(0, 700);
        advisorLlmTrace.rawStreamOutput = fullRaw.slice(0, 16384);
        log('ai', `   ✓ Stream concluído pelo ${cfg.model}: ${chunkCount} tokens recebidos em ${totalSec}s.`);
        capturedLogs.push({
          timestamp: new Date().toISOString(),
          level: 'ai',
          message: `[Stream Bruto ${cfg.model} (${fullRaw.length} chars)]\n${fullRaw.slice(0, 12000)}${fullRaw.length > 12000 ? '\n...(truncado para auditoria)' : ''}`
        });

        const parsed = extractJsonBlock(fullRaw);
        advisorLlmTrace.validJson = Boolean(parsed);
        if (parsed) {
          aiSummary = {
            summary: parsed.summary || '',
            installOrder: parsed.installOrder || [],
            reasoning: parsed.reasoning || []
          };

          if (aiSummary.summary) {
            log('ai', `   • Parecer IA: ${aiSummary.summary}`);
          }
          (aiSummary.reasoning || []).forEach((r, idx) => {
            log('ai', `   • Raciocínio IA ${idx + 1}: ${r}`);
          });
          if (aiSummary.installOrder.length > 0) {
            log('ai', `   • Ordem recomendada pela IA: ${aiSummary.installOrder.join(' ➔ ')}`);
          }

          let addedCards = 0;
          (parsed.cardAdvisories || []).forEach(adv => {
            const matchedNode = nodes.find(
              n => (n.data?.name || '').toLowerCase() === String(adv.nodeName || '').toLowerCase()
            );
            if (matchedNode && adv.title) {
              if (!advisoriesByNode[matchedNode.id]) advisoriesByNode[matchedNode.id] = [];
              if (!advisoriesByNode[matchedNode.id].some(a => a.title === adv.title)) {
                // Hydrate 1-click action from matching motor candidateSignal first, then fallback to inferActionForAdvisory
                const matchedSignal = (candidateSignalsByNode[matchedNode.id] || []).find(
                  s =>
                    (adv.signalTitle && s.title.toLowerCase() === String(adv.signalTitle).toLowerCase()) ||
                    s.title.toLowerCase() === String(adv.title).toLowerCase()
                );
                const inferredAction =
                  matchedSignal?.action ||
                  this.inferActionForAdvisory(matchedNode, adv, nodes, edges, existingItems);
                const actionSig = inferredAction
                  ? `${inferredAction.type}:${inferredAction.payload?.stackId || inferredAction.payload?.serviceName || inferredAction.payload?.gatewayName || ''}`
                  : null;
                const alreadyCovered = actionSig
                  ? advisoriesByNode[matchedNode.id].some(a => {
                      if (!a.action) return false;
                      const sig = `${a.action.type}:${a.action.payload?.stackId || a.action.payload?.serviceName || a.action.payload?.gatewayName || ''}`;
                      return sig === actionSig;
                    })
                  : false;
                if (!alreadyCovered) {
                  advisoriesByNode[matchedNode.id].push({
                    kind: adv.kind || 'recommendation',
                    severity: adv.severity || 'info',
                    title: adv.title,
                    detail: adv.detail || '',
                    source: 'ollama',
                    ...(inferredAction ? { action: inferredAction } : {})
                  });
                  addedCards++;
                  log('ai', `   ↳ [Decisão IA • ${matchedNode.data.name}] (${adv.kind || 'recommendation'}) ${adv.title} — ${adv.detail}`);
                }
              }
            }
          });

          // Resolve AI-recommended edges between existing canvas cards so the motor connects them automatically!
          const existingEdgeSet = new Set(edges.map(e => `${e.source}->${e.target}`));
          (parsed.recommendedEdges || []).forEach(re => {
            const srcNode = nodes.find(
              n => (n.data?.name || '').toLowerCase() === String(re.sourceName || '').toLowerCase()
            );
            const tgtNode = nodes.find(
              n => (n.data?.name || '').toLowerCase() === String(re.targetName || '').toLowerCase()
            );
            if (!srcNode || !tgtNode || srcNode.id === tgtNode.id) return;
            const pairKey = `${srcNode.id}->${tgtNode.id}`;
            if (existingEdgeSet.has(pairKey)) return;
            existingEdgeSet.add(pairKey);
            const edgeObj = {
              id: `ai-edge-${srcNode.id}-${tgtNode.id}`,
              source: srcNode.id,
              target: tgtNode.id,
              sourceName: srcNode.data?.name || srcNode.id,
              targetName: tgtNode.data?.name || tgtNode.id,
              label: String(re.label || 'IA link').slice(0, 32)
            };
            resolvedRecommendedEdges.push(edgeObj);
            log('ai', `   🔗 [Conexão IA] ${edgeObj.sourceName} ➔ ${edgeObj.targetName} (${edgeObj.label})`);
          });

          if (resolvedRecommendedEdges.length > 0) {
            emit({ type: 'recommended_edges', edges: resolvedRecommendedEdges });
          }

          llmInteractions.push(advisorLlmTrace);
          emit({ type: 'advisories', advisoriesByNode });
          setStep(
            'ollama-agent',
            'passed',
            `${chunkCount} tokens em ${totalSec}s • ${addedCards} decisão(ões)${resolvedRecommendedEdges.length > 0 ? ` • +${resolvedRecommendedEdges.length} conexão(ões)` : ''}`
          );
        } else {
          advisorLlmTrace.fallbackTriggered = true;
          advisorLlmTrace.fallbackReason = 'Resposta do modelo veio fora do formato JSON estruturado';
          llmInteractions.push(advisorLlmTrace);
          aiSummary = {
            summary: stripThinkTags(fullRaw).slice(0, 600),
            installOrder: [],
            reasoning: []
          };
          log('warn', '   ⚠ Resposta da IA veio em texto livre (fora do JSON); aplicando fallback seguro dos sinais do motor.');
          applyMotorFallback(advisorLlmTrace.fallbackReason);
          setStep('ollama-agent', 'passed', `Concluído em ${totalSec}s (fallback sinais)`);
        }
      } catch (err) {
        const latencyMs = Date.now() - startedAtMs;
        const timedOut = /timeout|abort|etimedout/i.test(String(err.message || ''));
        advisorLlmTrace.finishedAt = new Date().toISOString();
        advisorLlmTrace.latencyMs = latencyMs;
        advisorLlmTrace.timedOut = timedOut;
        advisorLlmTrace.error = err.message;
        advisorLlmTrace.fallbackTriggered = true;
        advisorLlmTrace.fallbackReason = timedOut ? `Timeout do modelo (${cfg.timeoutMs}ms)` : `Erro Ollama: ${err.message}`;
        llmInteractions.push(advisorLlmTrace);
        setStep('ollama-agent', 'failed', err.message);
        log('error', `   ✗ Erro ao consultar Ollama (${cfg.model}): ${err.message}`);
        applyMotorFallback(advisorLlmTrace.fallbackReason);
      }
    }
  } else {
    advisorLlmTrace.fallbackTriggered = true;
    advisorLlmTrace.fallbackReason = !useLlm ? 'Modo determinístico (useLlm=false)' : 'Nenhum workload no canvas';
    advisorLlmTrace.finishedAt = new Date().toISOString();
    llmInteractions.push(advisorLlmTrace);
    applyMotorFallback(advisorLlmTrace.fallbackReason);
    setStep('ollama-agent', 'skipped', 'Análise apenas determinística');
  }

  // STEP 5: Final Conclusions, LLMOps Telemetry & In-Cluster Audit Persistence
  setStep('conclusions', 'running', 'Consolidando relatório, telemetria LLMOps e gravando auditoria no cluster...');
  const allFinalAdvisories = Object.values(advisoriesByNode).flat();
  const finalTotal = allFinalAdvisories.length;
  const affectedCards = Object.keys(advisoriesByNode).filter(k => (advisoriesByNode[k] || []).length > 0).length;

  const suggestionOrigin = {
    ollama: allFinalAdvisories.filter(a => a.source === 'ollama').length,
    deterministic: allFinalAdvisories.filter(a => a.source !== 'ollama' && a.severity !== 'error').length,
    hardGuardrails: allFinalAdvisories.filter(a => a.severity === 'error').length,
    recommendedEdgesByAi: resolvedRecommendedEdges.length
  };

  const llmTelemetry = summarizeLlmTelemetry(llmInteractions, {
    model: cfg.model,
    baseUrl: cfg.baseUrl,
    suggestionOrigin
  });

  log(
    'info',
    `📊 [LLMOps Audit] Modelo=${llmTelemetry.model} | Invocado=${llmTelemetry.invoked ? 'SIM' : 'NÃO'} | Respondeu=${llmTelemetry.responded ? 'SIM' : 'NÃO'} | JSON Válido=${llmTelemetry.validJson ? 'SIM' : 'NÃO'} | Timeout=${llmTelemetry.timedOut ? 'SIM' : 'NÃO'} | Fallback=${llmTelemetry.fallbackTriggered ? `SIM (${llmTelemetry.fallbackReason})` : 'NÃO'} | Origem Sugestões: IA=${suggestionOrigin.ollama}, Determinístico=${suggestionOrigin.deterministic}, Guardrails=${suggestionOrigin.hardGuardrails}, Conexões IA=${suggestionOrigin.recommendedEdgesByAi}`
  );

  let auditMeta = null;
  if (this.auditService && targetCluster) {
    try {
      const beforeSnapshot = AuditService.snapshot(existingResources);
      auditMeta = await this.auditService.recordAudit(targetCluster, {
        type: 'advise',
        status: 'COMPLETED',
        model: cfg.model,
        startedAt,
        finishedAt: new Date().toISOString(),
        beforeState: beforeSnapshot,
        afterState: beforeSnapshot,
        advisoriesByNode,
        aiDecisions: { advisorSummary: aiSummary, recommendedEdges: resolvedRecommendedEdges },
        llmTelemetry,
        logs: capturedLogs
      });
      log(
        'info',
        `📦 Auditoria salva no cluster: ConfigMap ${auditMeta.namespace}/${auditMeta.configMapName} (${auditMeta.inCluster ? 'gravado no cluster + espelho JSON' : 'espelho JSON local'}).`
      );
    } catch (err) {
      log('warn', `Aviso ao gravar auditoria: ${err.message}`);
    }
  }

  setStep('conclusions', 'passed', `${finalTotal} recomendação(ões) em ${affectedCards} card(s)`);
  log(
    'success',
    `✅ Avaliação concluída: ${finalTotal} sugestão(ões)/pendência(s) distribuídas em ${affectedCards} card(s) (ícones ✨ atualizados no canvas).`
  );

  emit({
    type: 'done',
    advisoriesByNode,
    recommendedEdges: resolvedRecommendedEdges,
    aiSummary,
    llmTelemetry,
    audit: auditMeta,
    model: cfg.model,
    updatedAt: new Date().toISOString()
  });
}
