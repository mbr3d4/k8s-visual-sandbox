import { Node, Edge } from 'reactflow';

export interface ConnectionSuggestion {
  sourceId: string;
  sourceName: string;
  targetId: string;
  targetName: string;
  sourceHandle: string;
  targetHandle: string;
  reason: string;
  type: 'config' | 'network' | 'observability' | 'infra' | 'chatops' | 'messaging';
  color: string;
}

export function generateSmartEdges(nodes: Node[]): Edge[] {
  const edges: Edge[] = [];
  const edgeSet = new Set<string>();

  const addEdgeSafe = (
    source: string,
    target: string,
    sourceHandle: string,
    targetHandle: string,
    color: string,
    animated = true,
    label?: string
  ) => {
    if (source === target) return;
    const key = `${source}:${target}:${sourceHandle}:${targetHandle}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);

    edges.push({
      id: `e-${source}-${target}-${Date.now().toString(36)}-${Math.random().toString(36).substr(2, 4)}`,
      source,
      target,
      sourceHandle,
      targetHandle,
      animated,
      ...(label
        ? {
            label,
            labelStyle: { fill: '#e2e8f0', fontSize: 10, fontFamily: 'monospace', fontWeight: 600 },
            labelBgStyle: { fill: '#0b1622', fillOpacity: 0.9 },
            labelBgPadding: [6, 3] as [number, number],
            labelBgBorderRadius: 6
          }
        : {}),
      style: { stroke: color, strokeWidth: 2 }
    });
  };

  const sameNamespace = (a: Node, b: Node) =>
    (a.data?.namespace || 'default') === (b.data?.namespace || 'default');

  const deployments = nodes.filter(n => n.data.type === 'deployment');
  const services = nodes.filter(n => n.data.type === 'service' || n.data.type === 'headless-service');
  const gateways = nodes.filter(n => n.data.type === 'gateway');
  const httpRoutes = nodes.filter(n => n.data.type === 'httproute');
  const testPods = nodes.filter(n => n.data.type === 'test-pod');
  const configMaps = nodes.filter(n => n.data.type === 'configmap');
  const secrets = nodes.filter(n => n.data.type === 'secret');
  const workerNodes = nodes.find(n => n.data.type === 'worker-nodes');
  const controlPlane = nodes.find(n => n.data.type === 'control-plane');

  // 0a. Test Pods -> Target workloads & HTTPRoutes
  testPods.forEach(tp => {
    const target = (tp.data.testTarget || 'all').toLowerCase();
    const rmq = nodes.find(n => n.data.type === 'rabbitmq-broker');
    const rc = deployments.find(d => (d.data.name || '').toLowerCase().includes('rocketchat'));
    const am = deployments.find(d => (d.data.name || '').toLowerCase().includes('alertmanager'));
    const prom = deployments.find(d => (d.data.name || '').toLowerCase().includes('prometheus'));

    if ((target === 'all' || target === 'rabbitmq') && rmq) {
      addEdgeSafe(tp.id, rmq.id, 'network-out', 'network-in', '#84cc16', true, 'test AMQP/API');
    }
    if ((target === 'all' || target === 'alertmanager') && am) {
      addEdgeSafe(tp.id, am.id, 'network-out', 'network-in', '#84cc16', true, 'test alerts');
    }
    if ((target === 'all' || target === 'alertmanager') && rc) {
      addEdgeSafe(tp.id, rc.id, 'network-out', 'network-in', '#84cc16', true, 'test HTTP');
    }
    if ((target === 'all' || target === 'metrics') && prom) {
      addEdgeSafe(prom.id, tp.id, 'network-out', 'network-in', '#84cc16', true, 'scrape /metrics');
    }
    httpRoutes.forEach(rt => {
      if ((rt.data.backendService || '').toLowerCase() === (tp.data.name || '').toLowerCase() && sameNamespace(rt, tp)) {
        addEdgeSafe(rt.id, tp.id, 'network-out', 'network-in', '#14b8a6', true, `${rt.data.path || '/'} :${tp.data.port || 8080}`);
      }
    });
  });

  // 0. Gateway API (kgateway): Gateway -> HTTPRoute -> Service
  httpRoutes.forEach(route => {
    const routeBroken = route.data.clusterHealth === 'error';
    const parentName = (route.data.parentGateway || 'sandbox-gateway').toLowerCase();
    const matchedGw =
      gateways.find(g => (g.data.name || '').toLowerCase() === parentName) || gateways[0];
    if (matchedGw) {
      addEdgeSafe(
        matchedGw.id,
        route.id,
        'network-out',
        'network-in',
        routeBroken ? '#ef4444' : '#06b6d4',
        true,
        routeBroken ? '✗ ROTA QUEBRADA' : 'Gateway API'
      );
    }

    const backendSvc = (route.data.backendService || '').toLowerCase();
    if (backendSvc) {
      const matchedSvc = services.find(
        s => sameNamespace(route, s) && (s.data.name || '').toLowerCase() === backendSvc
      );
      const matchedTarget =
        matchedSvc ||
        deployments.find(d => {
          const dName = (d.data.name || '').toLowerCase();
          return (
            sameNamespace(route, d) &&
            (dName === backendSvc || backendSvc.startsWith(`${dName}-`) || dName.startsWith(`${backendSvc}-`))
          );
        });
      if (matchedTarget) {
        const pathLabel = routeBroken
          ? `✗ FALHA :${route.data.backendPort || '?'}`
          : `${route.data.path || '/'} :${route.data.backendPort || matchedTarget.data.port || 80}`;
        addEdgeSafe(
          route.id,
          matchedTarget.id,
          'network-out',
          'network-in',
          routeBroken ? '#ef4444' : '#14b8a6',
          true,
          pathLabel
        );
      }
    }
  });

  // 1. Control Plane <-> Worker Nodes
  if (controlPlane && workerNodes) {
    addEdgeSafe(controlPlane.id, workerNodes.id, 'config-out', 'config-in', '#0ea5e9', false);
  }

  // 2. Deployment <-> Service / ConfigMap / Secret / Worker Nodes
  deployments.forEach(deploy => {
    const depName = (deploy.data.name || '').toLowerCase();

    services.forEach(svc => {
      if (!sameNamespace(deploy, svc)) return;
      const svcName = (svc.data.name || '').toLowerCase();
      if (svcName === depName || svcName.includes(depName) || depName.includes(svcName)) {
        addEdgeSafe(deploy.id, svc.id, 'network-out', 'network-in', '#a855f7', true);
      }
    });

    configMaps.forEach(cm => {
      if (!sameNamespace(deploy, cm)) return;
      const cmName = (cm.data.name || '').toLowerCase();
      if (
        cmName.includes(depName) ||
        depName.includes(cmName) ||
        (depName.includes('prometheus') && cmName.includes('prometheus')) ||
        (depName.includes('grafana') && cmName.includes('grafana')) ||
        (depName.includes('alertmanager') && cmName.includes('alertmanager'))
      ) {
        addEdgeSafe(cm.id, deploy.id, 'config-out', 'config-in', '#f59e0b', true);
      }
    });

    secrets.forEach(sec => {
      if (!sameNamespace(deploy, sec)) return;
      const secName = (sec.data.name || '').toLowerCase();
      if (secName.includes(depName) || depName.includes(secName)) {
        addEdgeSafe(sec.id, deploy.id, 'config-out', 'config-in', '#f59e0b', true);
      }
    });

    if (workerNodes) {
      addEdgeSafe(deploy.id, workerNodes.id, 'config-out', 'config-in', '#22c55e', false);
    }
  });

  // 3. Semantic Observability Interconnections (aligned with compiled prometheus.yml, alertmanager.yml & grafana-datasources)
  const prometheus = deployments.find(d => (d.data.name || '').toLowerCase().includes('prometheus'));
  const grafana = deployments.find(d => (d.data.name || '').toLowerCase().includes('grafana'));
  const alertmanager = deployments.find(d => (d.data.name || '').toLowerCase().includes('alertmanager'));
  const promRules = nodes.filter(n => n.data.type === 'prometheusrule');
  const recRules = nodes.filter(n => n.data.type === 'recordingrule');

  if (grafana && prometheus) {
    addEdgeSafe(grafana.id, prometheus.id, 'network-out', 'network-in', '#38bdf8', true, 'PromQL :9090');
  }

  if (prometheus && alertmanager) {
    addEdgeSafe(prometheus.id, alertmanager.id, 'network-out', 'network-in', '#f59e0b', true, 'alerts :9093');
  }

  // Collect real alert channels declared in PrometheusRule multi-group cards
  const alertChannels = Array.from(
    new Set(
      promRules.flatMap(rule => {
        const groups = Array.isArray(rule.data.ruleGroups) && rule.data.ruleGroups.length > 0
          ? rule.data.ruleGroups
          : rule.data.channel
          ? [{ rules: [{ channel: rule.data.channel }] }]
          : [];
        return groups.flatMap((g: any) =>
          (g.rules || []).map((r: any) => (r.channel || '').trim()).filter(Boolean)
        );
      })
    )
  );

  promRules.forEach(rule => {
    if (prometheus) {
      addEdgeSafe(rule.id, prometheus.id, 'config-out', 'config-in', '#f43f5e', true, 'alert rules');
    }
    if (alertmanager) {
      const chLabel = alertChannels.length > 0 ? alertChannels.slice(0, 2).join(', ') + (alertChannels.length > 2 ? ` +${alertChannels.length - 2}` : '') : 'routes';
      addEdgeSafe(rule.id, alertmanager.id, 'network-out', 'network-in', '#fb7185', true, chLabel);
    }
  });

  recRules.forEach(rule => {
    if (prometheus) {
      addEdgeSafe(rule.id, prometheus.id, 'config-out', 'config-in', '#f59e0b', true, 'record rules');
    }
  });

  // 4. Semantic ChatOps (Rocket.Chat + MongoDB + Alertmanager Webhooks)
  const rocketchat = deployments.find(
    d => d.data.appKind === 'rocketchat' || (d.data.name || '').toLowerCase().includes('rocketchat')
  );
  const mongodb = deployments.find(
    d => d.data.appKind === 'mongodb' || (d.data.name || '').toLowerCase().includes('mongo')
  );
  const rcWebhooks = nodes.filter(n => n.data.type === 'rocketchat-webhook');

  if (rocketchat && mongodb) {
    addEdgeSafe(rocketchat.id, mongodb.id, 'network-out', 'network-in', '#10b981', true, 'MONGO_URL (rs0)');
  }

  rcWebhooks.forEach(wh => {
    if (rocketchat) {
      const whChannels = alertChannels.length > 0 ? alertChannels.slice(0, 2).join(', ') : wh.data.channel || '#alerts';
      addEdgeSafe(wh.id, rocketchat.id, 'network-out', 'network-in', '#fb7185', true, whChannels);
    }
    if (alertmanager) {
      addEdgeSafe(alertmanager.id, wh.id, 'network-out', 'network-in', '#f43f5e', true, 'webhook');
    }
  });

  // Direct Alertmanager -> Rocket.Chat if there is no explicit webhook node (or when multi-channel alert rules route directly to Rocket.Chat hooks)
  if (alertmanager && rocketchat && rcWebhooks.length === 0) {
    const chLabel = alertChannels.length > 0 ? alertChannels.slice(0, 2).join(', ') : 'alerts';
    addEdgeSafe(alertmanager.id, rocketchat.id, 'network-out', 'network-in', '#f43f5e', true, chLabel);
  }

  // 5. Semantic Messaging (RabbitMQ Broker, VHosts, Users, Exchanges, Queues, Policies)
  const rabbitBrokers = nodes.filter(n => n.data.type === 'rabbitmq-broker');
  const rabbitVhosts = nodes.filter(n => n.data.type === 'rabbitmq-vhost');
  const rabbitUsers = nodes.filter(n => n.data.type === 'rabbitmq-user');
  const rabbitExchanges = nodes.filter(n => n.data.type === 'rabbitmq-exchange');
  const rabbitQueues = nodes.filter(n => n.data.type === 'rabbitmq-queue');
  const rabbitPolicies = nodes.filter(n => n.data.type === 'rabbitmq-policy');

  // 5b. Native GitOps Flow: Gitea -> ArgoCD & Prometheus -> ArgoCD/Gitea metrics
  const giteaNode = deployments.find(d => (d.data.name || '').toLowerCase() === 'gitea');
  const argoNode = deployments.find(d => (d.data.name || '').toLowerCase() === 'argocd-server');
  if (giteaNode && argoNode) {
    addEdgeSafe(giteaNode.id, argoNode.id, 'network-out', 'network-in', '#10b981', true, 'GitOps sync (main)');
  }
  if (prometheus && argoNode) {
    addEdgeSafe(prometheus.id, argoNode.id, 'network-out', 'network-in', '#f59e0b', true, 'scrape :8082');
  }
  if (prometheus && giteaNode) {
    addEdgeSafe(prometheus.id, giteaNode.id, 'network-out', 'network-in', '#f59e0b', true, 'scrape /metrics');
  }

  // 5a. Cross-Stack Observability <-> Messaging & Test Pods: Prometheus scraping RabbitMQ (:15692), test-pods (/metrics) & live prometheus.yml targets!
  if (prometheus) {
    const allRabbitTargets = [
      ...rabbitBrokers,
      ...deployments.filter(d => (d.data.name || '').toLowerCase().includes('rabbitmq') && !rabbitBrokers.some(b => b.id === d.id))
    ];
    allRabbitTargets.forEach(broker => {
      addEdgeSafe(prometheus.id, broker.id, 'network-out', 'network-in', '#f97316', true, 'scrape :15692');
    });

    // Prometheus scraping HTTP test-pods that expose /metrics (:8080)
    nodes
      .filter(n => n.data.type === 'test-pod' && n.data.hasExposedPort !== false && n.data.workloadRole !== 'worker')
      .forEach(tp => {
        const tpPort = Number(tp.data.port) || 8080;
        addEdgeSafe(prometheus.id, tp.id, 'network-out', 'network-in', '#f97316', true, `scrape :${tpPort}`);
      });

    // Also parse real prometheus.yml scrape_configs from synced/configured prometheus-config ConfigMap
    const promCfgCm = configMaps.find(
      cm => (cm.data.name || '').toLowerCase().includes('prometheus') && cm.data.keys?.['prometheus.yml']
    );
    if (promCfgCm?.data?.keys?.['prometheus.yml']) {
      const rawPromYml = String(promCfgCm.data.keys['prometheus.yml']);
      const targetRegex = /([a-z0-9-]+)\.([a-z0-9-]+)\.svc\.cluster\.local:(\d+)/gi;
      let match: RegExpExecArray | null;
      while ((match = targetRegex.exec(rawPromYml)) !== null) {
        const [, svcName, svcNs, portStr] = match;
        const targetWorkload = nodes.find(
          n =>
            (n.data.type === 'deployment' || n.data.type === 'rabbitmq-broker' || n.data.type === 'statefulset') &&
            (n.data.namespace || 'default').toLowerCase() === svcNs.toLowerCase() &&
            (n.data.name || '').toLowerCase() === svcName.toLowerCase()
        );
        if (targetWorkload && targetWorkload.id !== prometheus.id) {
          // Skip duplicating already-wired alertmanager/grafana edges if direction already represents them cleanly
          const isAm = alertmanager && targetWorkload.id === alertmanager.id;
          const isGraf = grafana && targetWorkload.id === grafana.id;
          if (!isAm && !isGraf) {
            addEdgeSafe(
              prometheus.id,
              targetWorkload.id,
              'network-out',
              'network-in',
              '#f97316',
              true,
              `scrape :${portStr}`
            );
          }
        }
      }
    }
  }

  rabbitBrokers.forEach(broker => {
    const brokerName = (broker.data.name || '').toLowerCase();

    // Broker -> Worker Nodes
    if (workerNodes) {
      addEdgeSafe(broker.id, workerNodes.id, 'config-out', 'config-in', '#22c55e', false);
    }

    // Broker -> Matching Service
    services.forEach(svc => {
      if (!sameNamespace(broker, svc)) return;
      const svcName = (svc.data.name || '').toLowerCase();
      if (svcName === brokerName || svcName.includes('rabbit') || brokerName.includes(svcName)) {
        addEdgeSafe(broker.id, svc.id, 'network-out', 'network-in', '#a855f7', true);
      }
    });

    // Matching Secret / ConfigMap -> Broker
    secrets.forEach(sec => {
      if (!sameNamespace(broker, sec)) return;
      if ((sec.data.name || '').toLowerCase().includes('rabbit')) {
        addEdgeSafe(sec.id, broker.id, 'config-out', 'config-in', '#f59e0b', true);
      }
    });

    // VHosts -> Broker
    const nsVhosts = rabbitVhosts.filter(vh => sameNamespace(broker, vh));
    const getVhList = (vhNode: Node): string[] =>
      Array.isArray(vhNode.data.vhosts) && vhNode.data.vhosts.length > 0
        ? vhNode.data.vhosts.map((v: any) => v.name || '/')
        : [vhNode.data.vhostName || '/app'];

    nsVhosts.forEach(vh => {
      const list = getVhList(vh);
      const label = list.length > 1 ? `${list.length} vhosts` : list[0];
      addEdgeSafe(vh.id, broker.id, 'config-out', 'config-in', '#f97316', true, label);
    });

    // Users -> VHost (or Broker)
    rabbitUsers
      .filter(u => sameNamespace(broker, u))
      .forEach(user => {
        const userList: any[] = Array.isArray(user.data.users) && user.data.users.length > 0
          ? user.data.users
          : [{ vhosts: [user.data.vhost || '/'], tags: user.data.tags || 'user' }];
        const userVhosts = new Set(userList.flatMap(u => (Array.isArray(u.vhosts) ? u.vhosts : [u.vhost || '/'])));
        const targetVh = nsVhosts.find(vh => getVhList(vh).some(v => userVhosts.has(v))) || nsVhosts[0];
        const label = userList.length > 1 ? `${userList.length} users` : (userList[0]?.role || userList[0]?.tags || 'user');
        if (targetVh) {
          addEdgeSafe(user.id, targetVh.id, 'config-out', 'config-in', '#10b981', true, label);
        } else {
          addEdgeSafe(user.id, broker.id, 'config-out', 'config-in', '#10b981', true, label);
        }
      });

    // Exchanges -> VHost (or Broker)
    const nsExchanges = rabbitExchanges.filter(ex => sameNamespace(broker, ex));
    nsExchanges.forEach(ex => {
      const exList: any[] = Array.isArray(ex.data.exchanges) && ex.data.exchanges.length > 0
        ? ex.data.exchanges
        : [{ vhost: ex.data.vhost || '/app', name: ex.data.exchangeName || ex.data.name }];
      const exVhosts = new Set(exList.map(e => e.vhost || '/app'));
      const targetVh = nsVhosts.find(vh => getVhList(vh).some(v => exVhosts.has(v))) || nsVhosts[0];
      const label = exList.length > 1 ? `${exList.length} exchanges` : undefined;
      if (targetVh) {
        addEdgeSafe(targetVh.id, ex.id, 'network-out', 'network-in', '#fb923c', true, label);
      } else {
        addEdgeSafe(broker.id, ex.id, 'network-out', 'network-in', '#fb923c', true, label);
      }
    });

    // Exchanges -> Queues (Bindings by explicit bindings[] or vhost/routing)
    const nsQueues = rabbitQueues.filter(q => sameNamespace(broker, q));
    nsQueues.forEach(q => {
      const qList: any[] = Array.isArray(q.data.queues) && q.data.queues.length > 0
        ? q.data.queues
        : [{ name: q.data.queueName || q.data.name, vhost: q.data.vhost || '/app', routingKey: q.data.routingKey }];
      const qVhosts = new Set(qList.map(item => item.vhost || '/app'));
      const totalBindings = qList.reduce((acc, item) => acc + (Array.isArray(item.bindings) ? item.bindings.length : item.routingKey ? 1 : 0), 0);

      const matchingExchanges = nsExchanges.filter(ex => {
        const exList: any[] = Array.isArray(ex.data.exchanges) && ex.data.exchanges.length > 0
          ? ex.data.exchanges
          : [{ vhost: ex.data.vhost || '/app', name: ex.data.exchangeName || ex.data.name }];
        return exList.some(e => qVhosts.has(e.vhost || '/app'));
      });

      if (matchingExchanges.length === 0) {
        const targetVh = nsVhosts.find(vh => getVhList(vh).some(v => qVhosts.has(v))) || nsVhosts[0];
        addEdgeSafe((targetVh || broker).id, q.id, 'network-out', 'network-in', '#06b6d4', true);
      } else {
        matchingExchanges.forEach(ex => {
          const label = totalBindings > 1 ? `${totalBindings} bindings` : (qList[0]?.bindings?.[0]?.routingKey || qList[0]?.routingKey || '#');
          addEdgeSafe(ex.id, q.id, 'network-out', 'network-in', '#22d3ee', true, label);
        });
      }
    });

    // Policies -> VHost / matching Queues
    rabbitPolicies
      .filter(p => sameNamespace(broker, p))
      .forEach(policy => {
        const polList: any[] = Array.isArray(policy.data.policies) && policy.data.policies.length > 0
          ? policy.data.policies
          : [{ vhost: policy.data.vhost || '/app', pattern: policy.data.pattern || '' }];
        const pVhosts = new Set(polList.map(pl => pl.vhost || '/app'));
        const targetVh = nsVhosts.find(vh => getVhList(vh).some(v => pVhosts.has(v))) || nsVhosts[0];
        const label = polList.length > 1 ? `${polList.length} policies` : 'policy';
        if (targetVh) {
          addEdgeSafe(policy.id, targetVh.id, 'config-out', 'config-in', '#f43f5e', true, label);
        } else {
          addEdgeSafe(policy.id, broker.id, 'config-out', 'config-in', '#f43f5e', true, label);
        }

        // Visually connect policy card to queues card if any policy regex matches any queue
        nsQueues.forEach(q => {
          const qItems: any[] = Array.isArray(q.data.queues) && q.data.queues.length > 0
            ? q.data.queues
            : [{ name: q.data.queueName || q.data.name || '', vhost: q.data.vhost || '/app' }];
          const matched = polList.some(pl => {
            if (!pl.pattern) return false;
            try {
              const rx = new RegExp(pl.pattern);
              return qItems.some(qi => (qi.vhost || '/app') === (pl.vhost || '/app') && rx.test(qi.name || ''));
            } catch {
              return false;
            }
          });
          if (matched) {
            addEdgeSafe(policy.id, q.id, 'config-out', 'config-in', '#fb7185', false);
          }
        });
      });
  });

  // 6. Semantic Workload Runtime Dependencies (Producers, Consumers & Service/Gateway clients)
  const allHttpRoutes = nodes.filter(n => n.data.type === 'httproute');
  const allGateways = nodes.filter(n => n.data.type === 'gateway');
  const runtimeClients = nodes.filter(n => n.data.type === 'deployment' || n.data.type === 'test-pod');

  runtimeClients.forEach(deploy => {
    const depName = (deploy.data.name || '').toLowerCase();
    const envMap: Record<string, string> = deploy.data.envMap || {};
    const runtimeText: string = String(deploy.data.runtimeText || '').toLowerCase();
    const targetHost = (envMap.TARGET_HOST || '').trim().toLowerCase();
    const queueName = (envMap.QUEUE_NAME || '').trim();

    // 6a. Workload calling a cross-cluster or Gateway HTTPRoute (e.g., msg-producer)
    if (targetHost) {
      const matchedRoute = allHttpRoutes.find(r => {
        const hosts: string[] = Array.isArray(r.data.hostnames) && r.data.hostnames.length > 0
          ? r.data.hostnames
          : r.data.hostname
            ? [r.data.hostname]
            : [];
        return hosts.some(h => String(h || '').toLowerCase() === targetHost);
      });
      if (matchedRoute) {
        const label = queueName ? `📤 ${queueName} → ${targetHost}` : `📤 → ${targetHost}`;
        addEdgeSafe(deploy.id, matchedRoute.id, 'network-out', 'network-in', '#10b981', true, label);
      } else if (allGateways.length > 0) {
        addEdgeSafe(deploy.id, allGateways[0].id, 'network-out', 'network-in', '#10b981', true, `📤 → ${targetHost}`);
      }
    } else if (allGateways.length > 0 && runtimeText.includes((allGateways[0].data.name || 'sandbox-gateway').toLowerCase())) {
      addEdgeSafe(deploy.id, allGateways[0].id, 'network-out', 'network-in', '#06b6d4', true, 'HTTP → Gateway');
    }

    // 6b. Workload consuming/calling a local Service (e.g., msg-consumer -> rabbitmq-broker)
    services.forEach(svc => {
      const svcName = (svc.data.name || '').toLowerCase();
      const svcNs = (svc.data.namespace || 'default').toLowerCase();
      if (!svcName) return;
      const referencesSvc =
        runtimeText.includes(`${svcName}.${svcNs}.svc`) ||
        runtimeText.includes(`http://${svcName}:`) ||
        runtimeText.includes(`amqp://${svcName}`);
      if (!referencesSvc) return;
      // Avoid duplicating ownership edge if deploy owns this service
      if (depName === svcName) return;

      const isConsumer = depName.includes('consumer') || runtimeText.includes('/get');
      if (isConsumer) {
        const label = queueName ? `📥 consome: ${queueName}` : `📥 consome`;
        addEdgeSafe(svc.id, deploy.id, 'network-out', 'network-in', '#f59e0b', true, label);
      } else {
        addEdgeSafe(deploy.id, svc.id, 'network-out', 'network-in', '#38bdf8', true, `→ ${svcName}`);
      }
    });
  });

  return edges;
}

export function findSuggestionsForNode(
  node: Node,
  allNodes: Node[],
  existingEdges: Edge[]
): ConnectionSuggestion[] {
  const suggestions: ConnectionSuggestion[] = [];
  const nodeName = (node.data.name || '').toLowerCase();
  const nodeType = node.data.type;

  const isConnected = (idA: string, idB: string) => {
    return existingEdges.some(
      e => (e.source === idA && e.target === idB) || (e.source === idB && e.target === idA)
    );
  };

  // Service -> Deployment / RabbitMQ Broker
  if (nodeType === 'service' || nodeType === 'headless-service') {
    allNodes
      .filter(n => n.data.type === 'deployment' || n.data.type === 'rabbitmq-broker')
      .forEach(dep => {
        const depName = (dep.data.name || '').toLowerCase();
        if (
          (depName === nodeName || depName.includes(nodeName) || nodeName.includes(depName)) &&
          !isConnected(node.id, dep.id)
        ) {
          suggestions.push({
            sourceId: dep.id,
            sourceName: dep.data.name,
            targetId: node.id,
            targetName: node.data.name,
            sourceHandle: 'network-out',
            targetHandle: 'network-in',
            reason: `O Service '${node.data.name}' pode expor os pods de '${dep.data.name}'.`,
            type: 'network',
            color: '#a855f7'
          });
        }
      });
  }

  // ConfigMap / Secret -> Deployment / RabbitMQ Broker
  if (nodeType === 'configmap' || nodeType === 'secret') {
    allNodes
      .filter(n => n.data.type === 'deployment' || n.data.type === 'rabbitmq-broker')
      .forEach(dep => {
        const depName = (dep.data.name || '').toLowerCase();
        if ((nodeName.includes(depName) || depName.includes(nodeName)) && !isConnected(node.id, dep.id)) {
          suggestions.push({
            sourceId: node.id,
            sourceName: node.data.name,
            targetId: dep.id,
            targetName: dep.data.name,
            sourceHandle: 'config-out',
            targetHandle: 'config-in',
            reason: `Injetar configurações de '${node.data.name}' em '${dep.data.name}'.`,
            type: 'config',
            color: '#f59e0b'
          });
        }
      });
  }

  // Alertmanager -> Rocket.Chat Webhook / Rocket.Chat
  if (nodeName.includes('alertmanager') && nodeType === 'deployment') {
    const wh = allNodes.find(n => n.data.type === 'rocketchat-webhook');
    if (wh && !isConnected(node.id, wh.id)) {
      suggestions.push({
        sourceId: node.id,
        sourceName: node.data.name,
        targetId: wh.id,
        targetName: wh.data.name,
        sourceHandle: 'network-out',
        targetHandle: 'network-in',
        reason: `Enviar alertas do Alertmanager para o canal ${wh.data.channel || '#alerts'} via Rocket.Chat Webhook.`,
        type: 'chatops',
        color: '#f43f5e'
      });
    } else {
      const rc = allNodes.find(
        n => n.data.type === 'deployment' && (n.data.appKind === 'rocketchat' || (n.data.name || '').toLowerCase().includes('rocketchat'))
      );
      if (rc && !isConnected(node.id, rc.id)) {
        suggestions.push({
          sourceId: node.id,
          sourceName: node.data.name,
          targetId: rc.id,
          targetName: rc.data.name,
          sourceHandle: 'network-out',
          targetHandle: 'network-in',
          reason: `Notificar alertas do Alertmanager diretamente no Rocket.Chat.`,
          type: 'chatops',
          color: '#f43f5e'
        });
      }
    }
  }

  // Rocket.Chat -> MongoDB
  if ((node.data.appKind === 'rocketchat' || nodeName.includes('rocketchat')) && nodeType === 'deployment') {
    const mongo = allNodes.find(
      n => n.data.type === 'deployment' && (n.data.appKind === 'mongodb' || (n.data.name || '').toLowerCase().includes('mongo'))
    );
    if (mongo && !isConnected(node.id, mongo.id)) {
      suggestions.push({
        sourceId: node.id,
        sourceName: node.data.name,
        targetId: mongo.id,
        targetName: mongo.data.name,
        sourceHandle: 'network-out',
        targetHandle: 'network-in',
        reason: `Conectar Rocket.Chat ao MongoDB ReplicaSet (injeta MONGO_URL e MONGO_OPLOG_URL).`,
        type: 'chatops',
        color: '#10b981'
      });
    }
  }

  // RabbitMQ Exchange -> Queues in same vhost
  if (nodeType === 'rabbitmq-exchange') {
    allNodes
      .filter(
        n =>
          n.data.type === 'rabbitmq-queue' &&
          (n.data.vhost || '/app') === (node.data.vhost || '/app') &&
          !isConnected(node.id, n.id)
      )
      .forEach(q => {
        suggestions.push({
          sourceId: node.id,
          sourceName: node.data.name,
          targetId: q.id,
          targetName: q.data.name,
          sourceHandle: 'network-out',
          targetHandle: 'network-in',
          reason: `Criar binding da Exchange '${node.data.exchangeName || node.data.name}' para a Fila '${q.data.queueName || q.data.name}'.`,
          type: 'messaging',
          color: '#22d3ee'
        });
      });
  }

  // Prometheus -> Alertmanager / Grafana
  if (nodeName.includes('prometheus') && nodeType === 'deployment') {
    const am = allNodes.find(n => (n.data.name || '').toLowerCase().includes('alertmanager') && n.data.type === 'deployment');
    if (am && !isConnected(node.id, am.id)) {
      suggestions.push({
        sourceId: node.id,
        sourceName: node.data.name,
        targetId: am.id,
        targetName: am.data.name,
        sourceHandle: 'network-out',
        targetHandle: 'network-in',
        reason: `Encaminhar regras de alerta ativadas para o Alertmanager na porta 9093.`,
        type: 'observability',
        color: '#38bdf8'
      });
    }

    const graf = allNodes.find(n => (n.data.name || '').toLowerCase().includes('grafana') && n.data.type === 'deployment');
    if (graf && !isConnected(graf.id, node.id)) {
      suggestions.push({
        sourceId: graf.id,
        sourceName: graf.data.name,
        targetId: node.id,
        targetName: node.data.name,
        sourceHandle: 'network-out',
        targetHandle: 'network-in',
        reason: `Vincular o Grafana para consultar métricas do Prometheus na porta 9090.`,
        type: 'observability',
        color: '#38bdf8'
      });
    }

    allNodes
      .filter(n => n.data.type === 'rabbitmq-broker')
      .forEach(broker => {
        if (!isConnected(node.id, broker.id)) {
          suggestions.push({
            sourceId: node.id,
            sourceName: node.data.name,
            targetId: broker.id,
            targetName: broker.data.name,
            sourceHandle: 'network-out',
            targetHandle: 'network-in',
            reason: `Conectar Prometheus ao RabbitMQ Broker para scraping de métricas na porta 15692 (rabbitmq_prometheus).`,
            type: 'observability',
            color: '#f97316'
          });
        }
      });
  }

  // RabbitMQ Broker -> Prometheus (reverse suggestion)
  if (nodeType === 'rabbitmq-broker') {
    const prom = allNodes.find(n => (n.data.name || '').toLowerCase().includes('prometheus') && n.data.type === 'deployment');
    if (prom && !isConnected(prom.id, node.id)) {
      suggestions.push({
        sourceId: prom.id,
        sourceName: prom.data.name,
        targetId: node.id,
        targetName: node.data.name,
        sourceHandle: 'network-out',
        targetHandle: 'network-in',
        reason: `Expor métricas do RabbitMQ (:15692) para coleta automática pelo Prometheus.`,
        type: 'observability',
        color: '#f97316'
      });
    }
  }

  // Grafana -> Prometheus
  if (nodeName.includes('grafana') && nodeType === 'deployment') {
    const prom = allNodes.find(n => (n.data.name || '').toLowerCase().includes('prometheus') && n.data.type === 'deployment');
    if (prom && !isConnected(node.id, prom.id)) {
      suggestions.push({
        sourceId: node.id,
        sourceName: node.data.name,
        targetId: prom.id,
        targetName: prom.data.name,
        sourceHandle: 'network-out',
        targetHandle: 'network-in',
        reason: `Configurar Prometheus como datasource padrão do Grafana.`,
        type: 'observability',
        color: '#38bdf8'
      });
    }
  }

  return suggestions;
}
