import yaml from 'js-yaml';
import { Node, Edge } from 'reactflow';

export interface CompilationResult {
  yaml: string;
  manifests: any[];
  nodeYamlMap: Record<string, string>;
  kindClusterConfig?: string;
  summary: {
    namespaces: number;
    deployments: number;
    services: number;
    configMaps: number;
    secrets: number;
    ingress: number;
    rules: number;
    messaging: number;
    total: number;
  };
}

const sanitizeK8sName = (raw: string, fallback = 'resource'): string => {
  const cleaned = (raw || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 63);
  return cleaned || fallback;
};

// Pure synchronous SHA-256 implementation for RabbitMQ rabbit_password_hashing_sha256
const sha256Bytes = (data: Uint8Array): Uint8Array => {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => outView.setUint32(idx * 4, val, false));
  return out;
};

const rabbitPasswordHash = (password: string, seed = 'k8sv'): string => {
  const encoder = new TextEncoder();
  const saltBytes = encoder.encode(seed.padEnd(4, '0')).slice(0, 4);
  const passBytes = encoder.encode(password);
  const combined = new Uint8Array(4 + passBytes.length);
  combined.set(saltBytes, 0);
  combined.set(passBytes, 4);

  const digest = sha256Bytes(combined);
  const finalBytes = new Uint8Array(4 + digest.length);
  finalBytes.set(saltBytes, 0);
  finalBytes.set(digest, 4);

  let binary = '';
  for (let i = 0; i < finalBytes.length; i++) {
    binary += String.fromCharCode(finalBytes[i]);
  }
  return btoa(binary);
};

export function compileTopology(nodes: Node[], edges: Edge[]): CompilationResult {
  const manifests: any[] = [];
  const nodeYamlMap: Record<string, string> = {};
  const summary = {
    namespaces: 0,
    deployments: 0,
    services: 0,
    configMaps: 0,
    secrets: 0,
    ingress: 0,
    rules: 0,
    messaging: 0,
    total: 0
  };

  let workerNodesCount = 1;
  let hasControlPlane = false;

  // Build connection lookups
  const incomingMap = new Map<string, string[]>();
  const outgoingMap = new Map<string, string[]>();

  edges.forEach(edge => {
    if (!outgoingMap.has(edge.source)) outgoingMap.set(edge.source, []);
    outgoingMap.get(edge.source)!.push(edge.target);

    if (!incomingMap.has(edge.target)) incomingMap.set(edge.target, []);
    incomingMap.get(edge.target)!.push(edge.source);
  });

  const nodeMap = new Map<string, Node>(nodes.map(n => [n.id, n]));

  const getNeighbors = (nodeId: string): Node[] => {
    const ids = new Set([
      ...(incomingMap.get(nodeId) || []),
      ...(outgoingMap.get(nodeId) || [])
    ]);
    return Array.from(ids)
      .map(id => nodeMap.get(id))
      .filter((n): n is Node => Boolean(n));
  };

  // Detect Rocket.Chat webhook URL if Alertmanager is connected to Rocket.Chat or a Rocket.Chat Webhook
  const findRocketChatWebhookUrl = (originNode: Node): { url: string; channel: string; webhookName: string } | null => {
    const directNeighbors = getNeighbors(originNode.id);

    // Also inspect neighbors of Alertmanager deployment if originNode is alertmanager-config
    const extraNeighbors: Node[] = [];
    if (originNode.data?.type === 'configmap' && (originNode.data?.name || '').toLowerCase().includes('alertmanager')) {
      directNeighbors.forEach(n => {
        if (n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('alertmanager')) {
          extraNeighbors.push(...getNeighbors(n.id));
        }
      });
    }

    const candidates = [...directNeighbors, ...extraNeighbors];
    const webhookNode = candidates.find(n => n.data?.type === 'rocketchat-webhook');
    if (webhookNode) {
      const rcNs = webhookNode.data.namespace || 'chatops';
      const rcNeighbors = getNeighbors(webhookNode.id);
      const rcTarget = rcNeighbors.find(
        n =>
          (n.data?.type === 'service' || n.data?.type === 'deployment') &&
          ((n.data?.name || '').toLowerCase().includes('rocketchat') || n.data?.appKind === 'rocketchat')
      );
      const svcHost = rcTarget ? `${rcTarget.data.name}.${rcTarget.data.namespace || rcNs}.svc.cluster.local` : `rocketchat.${rcNs}.svc.cluster.local`;
      const svcPort = rcTarget?.data?.port || 3000;
      const webhookPath = webhookNode.data.webhookPath || '/hooks/alertmanager-token';
      const normalizedPath = webhookPath.startsWith('/') ? webhookPath : `/${webhookPath}`;
      return {
        url: `http://${svcHost}:${svcPort}${normalizedPath}`,
        channel: webhookNode.data.channel || '#alerts',
        webhookName: webhookNode.data.name || 'rocketchat-webhook'
      };
    }

    const rcNode = candidates.find(
      n =>
        (n.data?.type === 'deployment' || n.data?.type === 'service') &&
        ((n.data?.name || '').toLowerCase().includes('rocketchat') || n.data?.appKind === 'rocketchat')
    );
    if (rcNode) {
      const rcNs = rcNode.data.namespace || 'chatops';
      return {
        url: `http://${rcNode.data.name}.${rcNs}.svc.cluster.local:${rcNode.data.port || 3000}/hooks/alertmanager-token`,
        channel: '#alerts',
        webhookName: rcNode.data.name
      };
    }

    return null;
  };

  // 1. Collect all custom namespaces (non-default) and emit Namespace manifests FIRST
  const customNamespaces = new Set<string>();
  const systemNamespaces = new Set(['default', 'kube-system', 'kube-public', 'kube-node-lease']);

  nodes.forEach(node => {
    const ns = node.data?.namespace;
    if (ns && typeof ns === 'string' && ns.trim() && !systemNamespaces.has(ns.trim())) {
      customNamespaces.add(ns.trim());
    }
  });

  customNamespaces.forEach(ns => {
    summary.namespaces++;
    manifests.push({
      apiVersion: 'v1',
      kind: 'Namespace',
      metadata: {
        name: ns,
        labels: {
          'managed-by': 'k8s-visual-sandbox'
        }
      }
    });
  });

  // Pre-collect RabbitMQ topology entities for RabbitMQ Broker compilation
  const rabbitBrokers = nodes.filter(n => n.data?.type === 'rabbitmq-broker');
  const rabbitVhosts = nodes.filter(n => n.data?.type === 'rabbitmq-vhost');
  const rabbitExchanges = nodes.filter(n => n.data?.type === 'rabbitmq-exchange');
  const rabbitQueues = nodes.filter(n => n.data?.type === 'rabbitmq-queue');
  const rabbitPolicies = nodes.filter(n => n.data?.type === 'rabbitmq-policy');
  const rabbitUsers = nodes.filter(n => n.data?.type === 'rabbitmq-user');

  // Helper to collect RabbitMQ entities belonging to a specific broker
  const getEntitiesForBroker = (broker: Node, pool: Node[]): Node[] => {
    const brokerNs = broker.data?.namespace || 'messaging';
    if (rabbitBrokers.length === 1) {
      return pool.filter(item => (item.data?.namespace || 'messaging') === brokerNs);
    }

    // Multi-broker: BFS across RabbitMQ nodes connected to this broker
    const visited = new Set<string>([broker.id]);
    const queue = [broker.id];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const nb of getNeighbors(curr)) {
        if (!visited.has(nb.id) && (nb.data?.type || '').startsWith('rabbitmq-')) {
          visited.add(nb.id);
          queue.push(nb.id);
        }
      }
    }
    return pool.filter(item => visited.has(item.id));
  };

  // 2. Compile each node
  nodes.forEach(node => {
    const data = node.data || {};
    const name = data.name || `k8s-${node.id.substring(0, 6)}`;
    const namespace = data.namespace || 'default';

    // Respect human-edited validated customYaml override when present
    if (typeof data.customYaml === 'string' && data.customYaml.trim().length > 0) {
      try {
        const customDocs = yaml.loadAll(data.customYaml).filter((d: any) => d && typeof d === 'object');
        if (customDocs.length > 0) {
          customDocs.forEach((doc: any) => {
            manifests.push(doc);
            const k = String(doc.kind || '').toLowerCase();
            if (k === 'deployment' || k === 'statefulset' || k === 'pod') summary.deployments++;
            else if (k === 'service') summary.services++;
            else if (k === 'configmap') summary.configMaps++;
            else if (k === 'secret') summary.secrets++;
            else if (k === 'ingress' || k === 'gateway' || k === 'httproute') summary.ingress++;
          });
          nodeYamlMap[node.id] = data.customYaml.trim();
          return;
        }
      } catch {
        // Fallback to normal compilation if customYaml is malformed
      }
    }

    // Shield native cluster GitOps control plane (Gitea & ArgoCD) from accidental overwrite during app deploys
    if (
      (namespace === 'gitops-system' && name === 'gitea') ||
      (namespace === 'argocd' && name === 'argocd-server')
    ) {
      nodeYamlMap[node.id] = `# Infraestrutura GitOps Nativa do Cluster (${namespace}/${name})\n# Gerenciada pelo bootstrap GitOps do cluster (protegida contra sobrescrita acidental).\n`;
      return;
    }

    switch (data.type) {
      case 'control-plane': {
        hasControlPlane = true;
        nodeYamlMap[node.id] = yaml.dump(
          {
            kind: 'Cluster',
            apiVersion: 'kind.x-k8s.io/v1alpha4',
            name: name.replace('-control-plane', ''),
            nodes: [{ role: 'control-plane' }]
          },
          { indent: 2 }
        );
        break;
      }

      case 'worker-nodes': {
        workerNodesCount = Number(data.nodeCount) || 1;
        nodeYamlMap[node.id] = yaml.dump(
          {
            kind: 'WorkerPool',
            metadata: { name },
            spec: {
              replicas: workerNodesCount,
              cpuPerNode: data.cpu || '4',
              memoryPerNode: data.memory || '8 GiB',
              instanceType: data.instanceType || 'kind-node'
            }
          },
          { indent: 2 }
        );
        break;
      }

      case 'configmap': {
        summary.configMaps++;
        const cmNameLower = name.toLowerCase();
        const configMapData: Record<string, string> = {
          ...(data.keys || {
            APP_ENV: 'production',
            FEATURE_FLAG: 'true'
          })
        };

        // 1. Alertmanager ConfigMap -> auto-wire Rocket.Chat per-channel routes driven by Alert Rules!
        if (cmNameLower.includes('alertmanager')) {
          const rcWebhook = findRocketChatWebhookUrl(node);
          const rcDep = nodes.find(
            n =>
              (n.data?.type === 'deployment' || n.data?.type === 'service') &&
              (n.data?.appKind === 'rocketchat' || (n.data?.name || '').toLowerCase().includes('rocketchat'))
          );
          const rcBaseUrl = rcDep
            ? `http://${rcDep.data.name}.${rcDep.data.namespace || 'chatops'}.svc.cluster.local:${rcDep.data.port || 3000}`
            : 'http://rocketchat.chatops.svc.cluster.local:3000';

          // Collect all distinct Rocket.Chat channels defined inside PrometheusRule alert items
          const alertChannels = new Set<string>();
          nodes
            .filter(n => n.data?.type === 'prometheusrule')
            .forEach(rn => {
              const groups = Array.isArray(rn.data?.ruleGroups) ? rn.data.ruleGroups : [];
              groups.forEach((g: any) => {
                (g.rules || []).forEach((r: any) => {
                  const rawCh = String(r.channel || '').trim();
                  if (rawCh) {
                    alertChannels.add(rawCh.startsWith('#') ? rawCh : `#${rawCh}`);
                  }
                });
              });
              if (groups.length === 0 && rn.data?.channel) {
                const rawCh = String(rn.data.channel).trim();
                if (rawCh) alertChannels.add(rawCh.startsWith('#') ? rawCh : `#${rawCh}`);
              }
            });

          if (rcWebhook || alertChannels.size > 0) {
            const defaultUrl = rcWebhook?.url || `${rcBaseUrl}/hooks/alertmanager-token`;
            const routes: any[] = [];
            const receivers: any[] = [
              {
                name: 'rocketchat-notifications',
                webhook_configs: [
                  {
                    url: defaultUrl,
                    send_resolved: true
                  }
                ]
              }
            ];

            alertChannels.forEach(ch => {
              const slug = sanitizeK8sName(ch.replace(/^#/, ''), 'alerts');
              const receiverName = `rocketchat-${slug}`;
              routes.push({
                matchers: [`channel="${ch}"`],
                receiver: receiverName
              });
              receivers.push({
                name: receiverName,
                webhook_configs: [
                  {
                    url: `${rcBaseUrl}/hooks/rc-${slug}/token-${slug}`,
                    send_resolved: true
                  }
                ]
              });
            });

            configMapData['alertmanager.yml'] = yaml.dump(
              {
                global: { resolve_timeout: '5m' },
                route: {
                  group_by: ['alertname', 'severity', 'channel'],
                  group_wait: '15s',
                  group_interval: '2m',
                  repeat_interval: '1h',
                  receiver: 'rocketchat-notifications',
                  ...(routes.length > 0 ? { routes } : {})
                },
                receivers
              },
              { indent: 2 }
            );
          }
        }

        // 2. Prometheus ConfigMap -> compile valid prometheus.yml with rules, alertmanagers & live scrape targets
        if (cmNameLower.includes('prometheus')) {
          const amNode = nodes.find(
            n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('alertmanager')
          );
          const grafanaNode = nodes.find(
            n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('grafana')
          );
          const ruleNodes = nodes.filter(
            n => (n.data?.type === 'prometheusrule' || n.data?.type === 'recordingrule') && !n.data?.useCrd
          );
          const ruleFilePaths = ruleNodes.map(
            rn => `/etc/prometheus/rules/${rn.data?.name || 'rules'}/*.yml`
          );

          const scrapeConfigs: any[] = [
            {
              job_name: 'prometheus',
              static_configs: [{ targets: ['localhost:9090'] }]
            }
          ];

          if (amNode) {
            const amNs = amNode.data.namespace || namespace;
            scrapeConfigs.push({
              job_name: 'alertmanager',
              static_configs: [{ targets: [`${amNode.data.name}.${amNs}.svc.cluster.local:${amNode.data.port || 9093}`] }]
            });
          }

          if (grafanaNode) {
            const gNs = grafanaNode.data.namespace || namespace;
            scrapeConfigs.push({
              job_name: 'grafana',
              static_configs: [{ targets: [`${grafanaNode.data.name}.${gNs}.svc.cluster.local:${grafanaNode.data.port || 3000}`] }]
            });
          }

          rabbitBrokers.forEach(broker => {
            const bNs = broker.data.namespace || 'messaging';
            const bName = sanitizeK8sName(broker.data.appLabel || broker.data.name, 'rabbitmq-broker');
            scrapeConfigs.push({
              job_name: bName,
              static_configs: [{ targets: [`${bName}.${bNs}.svc.cluster.local:15692`] }]
            });
          });

          const promConfigObj: any = {
            global: {
              scrape_interval: '15s',
              evaluation_interval: '15s'
            },
            ...(ruleFilePaths.length > 0 ? { rule_files: ruleFilePaths } : {}),
            ...(amNode
              ? {
                  alerting: {
                    alertmanagers: [
                      {
                        static_configs: [
                          {
                            targets: [
                              `${amNode.data.name}.${amNode.data.namespace || namespace}.svc.cluster.local:${amNode.data.port || 9093}`
                            ]
                          }
                        ]
                      }
                    ]
                  }
                }
              : {}),
            scrape_configs: scrapeConfigs
          };

          configMapData['prometheus.yml'] = yaml.dump(promConfigObj, { indent: 2 });
        }

        // 3. Grafana Datasources ConfigMap -> valid Grafana provisioning YAML pointing to Prometheus
        if (cmNameLower.includes('grafana')) {
          const promNode = nodes.find(
            n => n.data?.type === 'deployment' && (n.data?.name || '').toLowerCase().includes('prometheus')
          );
          const promUrl = promNode
            ? `http://${promNode.data.name}.${promNode.data.namespace || namespace}.svc.cluster.local:${promNode.data.port || 9090}`
            : `http://prometheus.${namespace}.svc.cluster.local:9090`;

          configMapData['prometheus.yaml'] = yaml.dump(
            {
              apiVersion: 1,
              datasources: [
                {
                  name: 'Prometheus',
                  type: 'prometheus',
                  access: 'proxy',
                  url: promUrl,
                  isDefault: true,
                  editable: true
                }
              ]
            },
            { indent: 2 }
          );
        }

        const manifest = {
          apiVersion: 'v1',
          kind: 'ConfigMap',
          metadata: {
            name,
            namespace
          },
          data: configMapData
        };
        manifests.push(manifest);
        nodeYamlMap[node.id] = yaml.dump(manifest, { indent: 2 });
        break;
      }

      case 'secret': {
        summary.secrets++;
        const secretData = data.keys || {
          API_KEY: 'super-secret-token-12345'
        };
        const manifest = {
          apiVersion: 'v1',
          kind: 'Secret',
          metadata: {
            name,
            namespace
          },
          type: 'Opaque',
          stringData: secretData
        };
        manifests.push(manifest);
        nodeYamlMap[node.id] = yaml.dump(manifest, { indent: 2 });
        break;
      }

      case 'rocketchat-webhook': {
        summary.configMaps++;
        const rcNeighbors = getNeighbors(node.id);
        const rcTarget = rcNeighbors.find(
          n =>
            (n.data?.type === 'service' || n.data?.type === 'deployment') &&
            ((n.data?.name || '').toLowerCase().includes('rocketchat') || n.data?.appKind === 'rocketchat')
        );
        const svcHost = rcTarget
          ? `${rcTarget.data.name}.${rcTarget.data.namespace || namespace}.svc.cluster.local`
          : `rocketchat.${namespace}.svc.cluster.local`;
        const svcPort = rcTarget?.data?.port || 3000;
        const webhookPath = data.webhookPath || '/hooks/alertmanager-token';
        const normalizedPath = webhookPath.startsWith('/') ? webhookPath : `/${webhookPath}`;
        const fullWebhookUrl = `http://${svcHost}:${svcPort}${normalizedPath}`;

        const manifest = {
          apiVersion: 'v1',
          kind: 'ConfigMap',
          metadata: {
            name: sanitizeK8sName(name, 'rocketchat-webhook'),
            namespace,
            labels: {
              'chatops.io/provider': 'rocketchat',
              'chatops.io/type': 'incoming-webhook'
            }
          },
          data: {
            ROCKETCHAT_CHANNEL: data.channel || '#alerts',
            ROCKETCHAT_BOT_USERNAME: data.botUsername || 'Alertmanager Bot',
            ROCKETCHAT_WEBHOOK_PATH: normalizedPath,
            ROCKETCHAT_WEBHOOK_URL: fullWebhookUrl
          }
        };
        manifests.push(manifest);
        nodeYamlMap[node.id] = yaml.dump(manifest, { indent: 2 });
        break;
      }

      case 'prometheusrule': {
        const rawGroups =
          Array.isArray(data.ruleGroups) && data.ruleGroups.length > 0
            ? data.ruleGroups
            : [
                {
                  name: data.ruleGroup || 'alerting-rules',
                  rules: [
                    {
                      alert: data.ruleName || 'HighCPUUsage',
                      expr: data.expr || 'sum(rate(container_cpu_usage_seconds_total[5m])) > 0.8',
                      duration: data.duration || '2m',
                      severity: data.severity || 'critical',
                      summary: data.summary || 'Uso elevado de recursos detectado no cluster',
                      channel: data.channel || '#alertas-criticos'
                    }
                  ]
                }
              ];

        const compiledGroups = rawGroups.map((grp: any, gIdx: number) => ({
          name: grp.name || `alert-group-${gIdx + 1}`,
          rules: (grp.rules || []).map((r: any, rIdx: number) => {
            summary.rules++;
            const alertName = r.alert || `Alert${rIdx + 1}`;
            const rawChannel = String(r.channel || '').trim();
            const normalizedChannel = rawChannel
              ? rawChannel.startsWith('#')
                ? rawChannel
                : `#${rawChannel}`
              : '';
            return {
              alert: alertName,
              expr: r.expr || 'up == 0',
              for: r.duration || '2m',
              labels: {
                severity: r.severity || 'warning',
                ...(normalizedChannel ? { channel: normalizedChannel } : {})
              },
              annotations: {
                summary: r.summary || `Alerta ${alertName} disparado.`,
                description: normalizedChannel
                  ? `Regra ${alertName} roteada para o canal ${normalizedChannel} no Rocket.Chat.`
                  : `Regra ${alertName} disparada para o Alertmanager.`
              }
            };
          })
        }));

        const ruleGroupSpec = { groups: compiledGroups };

        let manifest: any;
        if (data.useCrd) {
          manifest = {
            apiVersion: 'monitoring.coreos.com/v1',
            kind: 'PrometheusRule',
            metadata: {
              name,
              namespace,
              labels: {
                role: 'alert-rules',
                release: 'prometheus'
              }
            },
            spec: ruleGroupSpec
          };
        } else {
          manifest = {
            apiVersion: 'v1',
            kind: 'ConfigMap',
            metadata: {
              name,
              namespace,
              labels: {
                'prometheus.io/rule-type': 'alerting',
                role: 'prometheus-rule'
              }
            },
            data: {
              [`${name}.yml`]: yaml.dump(ruleGroupSpec, { indent: 2 })
            }
          };
        }

        manifests.push(manifest);
        nodeYamlMap[node.id] = yaml.dump(manifest, { indent: 2 });
        break;
      }

      case 'recordingrule': {
        const rawGroups =
          Array.isArray(data.ruleGroups) && data.ruleGroups.length > 0
            ? data.ruleGroups
            : [
                {
                  name: data.ruleGroup || 'recording-rules',
                  interval: data.interval || '30s',
                  rules: [
                    {
                      record: data.ruleName || 'job:http_requests:rate5m',
                      expr: data.expr || 'sum by (job) (rate(http_requests_total[5m]))'
                    }
                  ]
                }
              ];

        const compiledGroups = rawGroups.map((grp: any, gIdx: number) => ({
          name: grp.name || `record-group-${gIdx + 1}`,
          interval: grp.interval || '30s',
          rules: (grp.rules || []).map((r: any, rIdx: number) => {
            summary.rules++;
            return {
              record: r.record || `job:metric_${rIdx + 1}:rate5m`,
              expr: r.expr || 'up',
              labels: {
                source: 'recording-rule'
              }
            };
          })
        }));

        const ruleGroupSpec = { groups: compiledGroups };

        let manifest: any;
        if (data.useCrd) {
          manifest = {
            apiVersion: 'monitoring.coreos.com/v1',
            kind: 'PrometheusRule',
            metadata: {
              name,
              namespace,
              labels: {
                role: 'recording-rules',
                release: 'prometheus'
              }
            },
            spec: ruleGroupSpec
          };
        } else {
          manifest = {
            apiVersion: 'v1',
            kind: 'ConfigMap',
            metadata: {
              name,
              namespace,
              labels: {
                'prometheus.io/rule-type': 'recording',
                role: 'recording-rule'
              }
            },
            data: {
              [`${name}.yml`]: yaml.dump(ruleGroupSpec, { indent: 2 })
            }
          };
        }

        manifests.push(manifest);
        nodeYamlMap[node.id] = yaml.dump(manifest, { indent: 2 });
        break;
      }

      case 'rabbitmq-broker': {
        summary.deployments++;
        summary.configMaps++;
        summary.messaging++;

        const appLabel = sanitizeK8sName(data.appLabel || name, 'rabbitmq');
        const replicas = Number(data.replicas) || 1;
        const image = data.image || 'rabbitmq:3.13-management-alpine';
        const amqpPort = Number(data.amqpPort) || 5672;
        const managementPort = Number(data.managementPort) || 15672;
        const defaultUser = data.defaultUser || 'admin';
        const defaultPass = data.defaultPass || 'admin123';
        const erlangCookie = data.erlangCookie || 'k8s-visual-sandbox-cookie';

        // Gather associated RabbitMQ entities
        const myVhosts = getEntitiesForBroker(node, rabbitVhosts);
        const myExchanges = getEntitiesForBroker(node, rabbitExchanges);
        const myQueues = getEntitiesForBroker(node, rabbitQueues);
        const myPolicies = getEntitiesForBroker(node, rabbitPolicies);
        const myUsers = getEntitiesForBroker(node, rabbitUsers);

        // Flatten multi-item RabbitMQ cards (with full backward-compatibility for legacy single-item cards)
        const flatVhosts = myVhosts.flatMap(vh =>
          Array.isArray(vh.data.vhosts) && vh.data.vhosts.length > 0
            ? vh.data.vhosts
            : [{
                name: vh.data.vhostName || '/app',
                description: vh.data.description,
                defaultQueueType: vh.data.defaultQueueType,
                tracing: vh.data.tracing
              }]
        );

        const flatUsers = myUsers.flatMap(u =>
          Array.isArray(u.data.users) && u.data.users.length > 0
            ? u.data.users
            : [{
                username: u.data.username || 'app-user',
                password: u.data.password || 'app-pass-123',
                role: u.data.role || 'app',
                tags: u.data.tags ?? 'management',
                vhosts: [u.data.vhost || '/app'],
                configure: u.data.configure ?? '.*',
                write: u.data.write ?? '.*',
                read: u.data.read ?? '.*'
              }]
        );

        const flatExchanges = myExchanges.flatMap(ex =>
          Array.isArray(ex.data.exchanges) && ex.data.exchanges.length > 0
            ? ex.data.exchanges.map((item: any) => ({ ...item, _nodeId: ex.id }))
            : [{
                name: ex.data.exchangeName || ex.data.name,
                vhost: ex.data.vhost || '/app',
                exchangeType: ex.data.exchangeType || 'topic',
                durable: ex.data.durable !== false,
                autoDelete: Boolean(ex.data.autoDelete),
                _nodeId: ex.id
              }]
        );

        const flatQueues = myQueues.flatMap(q =>
          Array.isArray(q.data.queues) && q.data.queues.length > 0
            ? q.data.queues.map((item: any) => ({ ...item, _nodeId: q.id }))
            : [{
                name: q.data.queueName || q.data.name,
                vhost: q.data.vhost || '/app',
                queueType: q.data.queueType || 'quorum',
                durable: q.data.durable !== false,
                bindings: q.data.routingKey
                  ? [{ exchange: q.data.bindExchange || '', routingKey: q.data.routingKey }]
                  : [],
                deadLetterExchange: q.data.deadLetterExchange || '',
                deadLetterRoutingKey: q.data.deadLetterRoutingKey || '',
                messageTtl: Number(q.data.messageTtl) || 0,
                _nodeId: q.id
              }]
        );

        const flatPolicies = myPolicies.flatMap(p =>
          Array.isArray(p.data.policies) && p.data.policies.length > 0
            ? p.data.policies
            : [{
                name: p.data.policyName || p.data.name,
                vhost: p.data.vhost || '/app',
                pattern: p.data.pattern || '^orders\\.',
                applyTo: p.data.applyTo || 'queues',
                priority: Number(p.data.priority) || 0,
                definition: p.data.definition || { 'message-ttl': 60000 }
              }]
        );

        // Assemble vhosts (always keep default '/')
        const vhostNames = new Set<string>(['/']);
        const vhostsDef: any[] = [{ name: '/' }];
        flatVhosts.forEach((vh: any) => {
          const vhName = (vh.name || '/app').trim();
          if (!vhostNames.has(vhName)) {
            vhostNames.add(vhName);
            vhostsDef.push({
              name: vhName,
              ...(vh.description ? { description: vh.description } : {}),
              ...(vh.defaultQueueType ? { default_queue_type: vh.defaultQueueType } : {}),
              tracing: Boolean(vh.tracing)
            });
          }
        });

        // Ensure vhosts referenced by exchanges/queues/policies/users exist in definitions.json
        [...flatExchanges, ...flatQueues, ...flatPolicies].forEach((item: any) => {
          const vhName = (item.vhost || '/').trim();
          if (vhName && !vhostNames.has(vhName)) {
            vhostNames.add(vhName);
            vhostsDef.push({ name: vhName });
          }
        });
        flatUsers.forEach((u: any) => {
          (Array.isArray(u.vhosts) ? u.vhosts : [u.vhost || '/']).forEach((vhName: string) => {
            const clean = (vhName || '/').trim();
            if (clean && !vhostNames.has(clean)) {
              vhostNames.add(clean);
              vhostsDef.push({ name: clean });
            }
          });
        });

        // Build users array (admin + extra RabbitMQ Users) with real rabbit_password_hashing_sha256 hashes
        const usersDef: any[] = [
          {
            name: defaultUser,
            password_hash: rabbitPasswordHash(defaultPass, defaultUser),
            hashing_algorithm: 'rabbit_password_hashing_sha256',
            tags: ['administrator']
          }
        ];

        // Grant defaultUser full permissions on all vhosts
        const permissionsDef: any[] = Array.from(vhostNames).map(vh => ({
          user: defaultUser,
          vhost: vh,
          configure: '.*',
          write: '.*',
          read: '.*'
        }));

        const extraUsersMeta: { username: string; password: string; role: string; tags: string; vhosts: string[] }[] = [];

        flatUsers.forEach((u: any) => {
          const uname = (u.username || 'app-user').trim();
          const upass = u.password || 'app-pass-123';
          const utags = String(u.tags ?? '')
            .split(',')
            .map(t => t.trim())
            .filter(Boolean);
          const uVhosts: string[] = Array.isArray(u.vhosts) && u.vhosts.length > 0 ? u.vhosts : [u.vhost || '/app'];

          if (!usersDef.some(existing => existing.name === uname)) {
            usersDef.push({
              name: uname,
              password_hash: rabbitPasswordHash(upass, uname),
              hashing_algorithm: 'rabbit_password_hashing_sha256',
              tags: utags
            });
            extraUsersMeta.push({
              username: uname,
              password: upass,
              role: u.role || (utags[0] || 'app'),
              tags: utags.join(','),
              vhosts: uVhosts
            });
          }

          uVhosts.forEach(uvhost => {
            if (!permissionsDef.some(p => p.user === uname && p.vhost === uvhost)) {
              permissionsDef.push({
                user: uname,
                vhost: uvhost,
                configure: u.configure ?? '.*',
                write: u.write ?? '.*',
                read: u.read ?? '.*'
              });
            }
          });
        });

        const exchangesDef = flatExchanges.map((ex: any) => ({
          name: ex.name,
          vhost: ex.vhost || '/app',
          type: ex.exchangeType || 'topic',
          durable: ex.durable !== false,
          auto_delete: Boolean(ex.autoDelete),
          internal: false,
          arguments: {}
        }));

        const queuesDef = flatQueues.map((q: any) => {
          const args: Record<string, any> = {};
          if (q.queueType === 'quorum') {
            args['x-queue-type'] = 'quorum';
          }
          if (q.deadLetterExchange) {
            args['x-dead-letter-exchange'] = q.deadLetterExchange;
          }
          if (q.deadLetterRoutingKey) {
            args['x-dead-letter-routing-key'] = q.deadLetterRoutingKey;
          }
          if (q.messageTtl && Number(q.messageTtl) > 0) {
            args['x-message-ttl'] = Number(q.messageTtl);
          }
          return {
            name: q.name,
            vhost: q.vhost || '/app',
            durable: q.durable !== false,
            auto_delete: false,
            arguments: args
          };
        });

        // Build bindings from explicit queue.bindings[] + legacy Exchange -> Queue edges fallback
        const bindingsDef: any[] = [];
        const bindingKeySet = new Set<string>();
        const addBinding = (source: string, vhost: string, destination: string, routingKey: string) => {
          if (!source || !destination) return;
          const bKey = `${vhost}|${source}|${destination}|${routingKey}`;
          if (bindingKeySet.has(bKey)) return;
          bindingKeySet.add(bKey);
          bindingsDef.push({
            source,
            vhost,
            destination,
            destination_type: 'queue',
            routing_key: routingKey || '#',
            arguments: {}
          });
        };

        flatQueues.forEach((q: any) => {
          const qVhost = q.vhost || '/app';
          const explicitBindings: any[] = Array.isArray(q.bindings) ? q.bindings : [];
          let addedExplicit = false;
          explicitBindings.forEach((b: any) => {
            if (b.exchange) {
              addBinding(b.exchange.trim(), qVhost, q.name, b.routingKey || '#');
              addedExplicit = true;
            }
          });
          // Fallback for legacy single-queue cards without explicit exchange name (uses canvas edge)
          if (!addedExplicit && q._nodeId) {
            const incomingEx = (incomingMap.get(q._nodeId) || [])
              .map(id => nodeMap.get(id))
              .filter((n): n is Node => Boolean(n && n.data?.type === 'rabbitmq-exchange'));
            incomingEx.forEach(exNode => {
              const exName = exNode.data.exchangeName || exNode.data.exchanges?.[0]?.name || exNode.data.name;
              addBinding(exName, qVhost, q.name, explicitBindings[0]?.routingKey || '#');
            });
          }
        });

        const policiesDef = flatPolicies.map((p: any) => ({
          vhost: p.vhost || '/app',
          name: p.name,
          pattern: p.pattern || '^orders\\.',
          'apply-to': p.applyTo || 'queues',
          definition: p.definition || { 'message-ttl': 60000 },
          priority: Number(p.priority) || 0
        }));

        const definitionsObj = {
          rabbit_version: '3.13.0',
          users: usersDef,
          vhosts: vhostsDef,
          permissions: permissionsDef,
          exchanges: exchangesDef,
          queues: queuesDef,
          bindings: bindingsDef,
          policies: policiesDef
        };

        const rabbitmqConf = [
          `listeners.tcp.default = ${amqpPort}`,
          `management.tcp.port = ${managementPort}`,
          'load_definitions = /etc/rabbitmq/definitions.json',
          'loopback_users.guest = false'
        ].join('\n');

        // Check if a custom Secret is already connected; otherwise emit broker auth Secret
        const incomingSources = getNeighbors(node.id);
        const connectedSecret = incomingSources.find(s => s.data?.type === 'secret');
        const secretName = connectedSecret
          ? connectedSecret.data.name
          : `${appLabel}-credentials`;

        const brokerManifests: any[] = [];

        if (!connectedSecret) {
          summary.secrets++;
          const secretManifest = {
            apiVersion: 'v1',
            kind: 'Secret',
            metadata: {
              name: secretName,
              namespace,
              labels: { app: appLabel }
            },
            type: 'Opaque',
            stringData: {
              RABBITMQ_DEFAULT_USER: defaultUser,
              RABBITMQ_DEFAULT_PASS: defaultPass,
              RABBITMQ_ERLANG_COOKIE: erlangCookie,
              ...(extraUsersMeta.length > 0
                ? { RABBITMQ_EXTRA_USERS_JSON: JSON.stringify(extraUsersMeta) }
                : {})
            }
          };
          manifests.push(secretManifest);
          brokerManifests.push(secretManifest);
        }

        const configMapName = `${appLabel}-definitions`;
        const configManifest = {
          apiVersion: 'v1',
          kind: 'ConfigMap',
          metadata: {
            name: configMapName,
            namespace,
            labels: {
              app: appLabel,
              'rabbitmq.io/definitions': 'true'
            }
          },
          data: {
            'rabbitmq.conf': rabbitmqConf,
            'enabled_plugins': '[rabbitmq_management,rabbitmq_prometheus].',
            'definitions.json': JSON.stringify(definitionsObj, null, 2)
          }
        };
        manifests.push(configManifest);
        brokerManifests.push(configManifest);

        const deploymentManifest = {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          metadata: {
            name: appLabel,
            namespace,
            labels: {
              app: appLabel,
              'app.kubernetes.io/component': 'rabbitmq-broker'
            }
          },
          spec: {
            replicas,
            selector: {
              matchLabels: { app: appLabel }
            },
            template: {
              metadata: {
                labels: { app: appLabel }
              },
              spec: {
                containers: [
                  {
                    name: 'rabbitmq',
                    image,
                    ports: [
                      { name: 'amqp', containerPort: amqpPort },
                      { name: 'management', containerPort: managementPort },
                      { name: 'metrics', containerPort: 15692 }
                    ],
                    envFrom: [{ secretRef: { name: secretName } }],
                    volumeMounts: [
                      {
                        name: 'rabbitmq-config',
                        mountPath: '/etc/rabbitmq/conf.d/20-sandbox.conf',
                        subPath: 'rabbitmq.conf'
                      },
                      {
                        name: 'rabbitmq-config',
                        mountPath: '/etc/rabbitmq/enabled_plugins',
                        subPath: 'enabled_plugins'
                      },
                      {
                        name: 'rabbitmq-config',
                        mountPath: '/etc/rabbitmq/definitions.json',
                        subPath: 'definitions.json'
                      }
                    ]
                  }
                ],
                volumes: [
                  {
                    name: 'rabbitmq-config',
                    configMap: { name: configMapName }
                  }
                ]
              }
            }
          }
        };

        manifests.push(deploymentManifest);
        brokerManifests.push(deploymentManifest);
        nodeYamlMap[node.id] = brokerManifests.map(m => yaml.dump(m, { indent: 2 })).join('---\n');
        break;
      }

      case 'rabbitmq-vhost': {
        summary.messaging++;
        const vList = Array.isArray(data.vhosts) && data.vhosts.length > 0
          ? data.vhosts
          : [{ name: data.vhostName || '/app', description: data.description, defaultQueueType: data.defaultQueueType || 'quorum', tracing: Boolean(data.tracing) }];
        const docs = vList.map((v: any) =>
          yaml.dump(
            {
              apiVersion: 'rabbitmq.com/v1beta1',
              kind: 'Vhost',
              metadata: { name: sanitizeK8sName(v.name, 'vhost'), namespace },
              spec: { name: v.name, description: v.description || '', defaultQueueType: v.defaultQueueType || 'quorum', tracing: Boolean(v.tracing) }
            },
            { indent: 2 }
          )
        );
        nodeYamlMap[node.id] = `# ${vList.length} VHost(s) compilados no definitions.json do RabbitMQ Broker\n${docs.join('---\n')}`;
        break;
      }

      case 'rabbitmq-exchange': {
        summary.messaging++;
        const eList = Array.isArray(data.exchanges) && data.exchanges.length > 0
          ? data.exchanges
          : [{ name: data.exchangeName || name, vhost: data.vhost || '/app', exchangeType: data.exchangeType || 'topic', durable: data.durable !== false, autoDelete: Boolean(data.autoDelete) }];
        const docs = eList.map((ex: any) =>
          yaml.dump(
            {
              apiVersion: 'rabbitmq.com/v1beta1',
              kind: 'Exchange',
              metadata: { name: sanitizeK8sName(ex.name, 'exchange'), namespace },
              spec: { name: ex.name, vhost: ex.vhost || '/app', type: ex.exchangeType || 'topic', durable: ex.durable !== false, autoDelete: Boolean(ex.autoDelete) }
            },
            { indent: 2 }
          )
        );
        nodeYamlMap[node.id] = `# ${eList.length} Exchange(s) compiladas no definitions.json do RabbitMQ Broker\n${docs.join('---\n')}`;
        break;
      }

      case 'rabbitmq-queue': {
        summary.messaging++;
        const qList = Array.isArray(data.queues) && data.queues.length > 0
          ? data.queues
          : [{ name: data.queueName || name, vhost: data.vhost || '/app', queueType: data.queueType || 'quorum', durable: data.durable !== false, bindings: data.routingKey ? [{ exchange: data.bindExchange || '', routingKey: data.routingKey }] : [], deadLetterExchange: data.deadLetterExchange, messageTtl: data.messageTtl }];
        const docs = qList.map((q: any) =>
          yaml.dump(
            {
              apiVersion: 'rabbitmq.com/v1beta1',
              kind: 'Queue',
              metadata: { name: sanitizeK8sName(q.name, 'queue'), namespace },
              spec: {
                name: q.name,
                vhost: q.vhost || '/app',
                type: q.queueType || 'quorum',
                durable: q.durable !== false,
                ...(q.deadLetterExchange ? { deadLetterExchange: q.deadLetterExchange } : {}),
                ...(q.deadLetterRoutingKey ? { deadLetterRoutingKey: q.deadLetterRoutingKey } : {}),
                ...(q.messageTtl ? { messageTtl: Number(q.messageTtl) } : {}),
                ...(Array.isArray(q.bindings) && q.bindings.length > 0 ? { bindings: q.bindings.map((b: any) => ({ sourceExchange: b.exchange, routingKey: b.routingKey || '#' })) } : {})
              }
            },
            { indent: 2 }
          )
        );
        nodeYamlMap[node.id] = `# ${qList.length} Fila(s) e Bindings compilados no definitions.json do RabbitMQ Broker\n${docs.join('---\n')}`;
        break;
      }

      case 'rabbitmq-policy': {
        summary.messaging++;
        const pList = Array.isArray(data.policies) && data.policies.length > 0
          ? data.policies
          : [{ name: data.policyName || name, vhost: data.vhost || '/app', pattern: data.pattern || '^orders\\.', applyTo: data.applyTo || 'queues', priority: Number(data.priority) || 0, definition: data.definition || {} }];
        const docs = pList.map((p: any) =>
          yaml.dump(
            {
              apiVersion: 'rabbitmq.com/v1beta1',
              kind: 'Policy',
              metadata: { name: sanitizeK8sName(p.name, 'policy'), namespace },
              spec: { name: p.name, vhost: p.vhost || '/app', pattern: p.pattern, applyTo: p.applyTo || 'queues', priority: Number(p.priority) || 0, definition: p.definition || {} }
            },
            { indent: 2 }
          )
        );
        nodeYamlMap[node.id] = `# ${pList.length} Policy(ies) compiladas no definitions.json do RabbitMQ Broker\n${docs.join('---\n')}`;
        break;
      }

      case 'rabbitmq-user': {
        summary.messaging++;
        const uList = Array.isArray(data.users) && data.users.length > 0
          ? data.users
          : [{ username: data.username || 'app-user', role: data.role || 'app', tags: data.tags || 'management', vhosts: [data.vhost || '/app'], configure: '.*', write: '.*', read: '.*' }];
        const docs = uList.map((u: any) =>
          yaml.dump(
            {
              apiVersion: 'rabbitmq.com/v1beta1',
              kind: 'User',
              metadata: { name: sanitizeK8sName(u.username, 'rmq-user'), namespace },
              spec: {
                username: u.username,
                role: u.role || 'app',
                tags: u.tags || '',
                vhosts: u.vhosts || ['/app'],
                permissions: { configure: u.configure ?? '.*', write: u.write ?? '.*', read: u.read ?? '.*' }
              }
            },
            { indent: 2 }
          )
        );
        nodeYamlMap[node.id] = `# ${uList.length} Usuário(s) compilados com hash SHA-256 no definitions.json do RabbitMQ Broker\n${docs.join('---\n')}`;
        break;
      }

      case 'deployment': {
        summary.deployments++;
        const appLabel = sanitizeK8sName(data.appLabel || name, 'app');
        const replicas = Number(data.replicas) || 1;
        const image = data.image || 'nginx:alpine';
        const containerPort = Number(data.port) || 80;

        // Check incoming & connected nodes
        const incomingSources = (incomingMap.get(node.id) || [])
          .map(srcId => nodeMap.get(srcId))
          .filter((n): n is Node => Boolean(n));
        const allNeighbors = getNeighbors(node.id);

        const envFrom: any[] = [];
        const env: any[] = [];
        const volumes: any[] = [];
        const volumeMounts: any[] = [];
        let command: string[] | undefined = undefined;
        let args: string[] | undefined = undefined;

        const nameLower = name.toLowerCase();
        const isPrometheus = nameLower.includes('prometheus');
        const isGrafana = nameLower.includes('grafana');
        const isAlertmanager = nameLower.includes('alertmanager');

        incomingSources.forEach(source => {
          const srcNs = source.data.namespace || 'default';
          const isSameNs = srcNs === namespace;

          if (source.data.type === 'configmap' && isSameNs) {
            const cmName = source.data.name || 'app-config';
            const cmLower = cmName.toLowerCase();

            // Observability configmaps are mounted as files, not envFrom
            if (isPrometheus && cmLower.includes('prometheus')) {
              volumes.push({ name: 'prometheus-config-vol', configMap: { name: cmName } });
              volumeMounts.push({
                name: 'prometheus-config-vol',
                mountPath: '/etc/prometheus/prometheus.yml',
                subPath: 'prometheus.yml'
              });
            } else if (isGrafana && cmLower.includes('grafana')) {
              volumes.push({ name: 'grafana-datasources-vol', configMap: { name: cmName } });
              volumeMounts.push({
                name: 'grafana-datasources-vol',
                mountPath: '/etc/grafana/provisioning/datasources'
              });
            } else if (isAlertmanager && cmLower.includes('alertmanager')) {
              volumes.push({ name: 'alertmanager-config-vol', configMap: { name: cmName } });
              volumeMounts.push({
                name: 'alertmanager-config-vol',
                mountPath: '/etc/alertmanager'
              });
            } else {
              envFrom.push({ configMapRef: { name: cmName } });
            }
          } else if (source.data.type === 'secret' && isSameNs) {
            envFrom.push({
              secretRef: {
                name: source.data.name || 'app-secret'
              }
            });
          } else if (source.data.type === 'rocketchat-webhook' && !isAlertmanager && !nameLower.includes('rocketchat') && data.appKind !== 'rocketchat') {
            if (isSameNs) {
              envFrom.push({
                configMapRef: {
                  name: sanitizeK8sName(source.data.name, 'rocketchat-webhook')
                }
              });
            } else {
              const whPath = source.data.webhookPath || '/hooks/alertmanager-token';
              const normPath = whPath.startsWith('/') ? whPath : `/${whPath}`;
              env.push(
                { name: 'ROCKETCHAT_CHANNEL', value: source.data.channel || '#alerts' },
                { name: 'ROCKETCHAT_WEBHOOK_URL', value: `http://rocketchat.${srcNs}.svc.cluster.local:3000${normPath}` }
              );
            }
          } else if (
            isPrometheus &&
            isSameNs &&
            (source.data.type === 'prometheusrule' || source.data.type === 'recordingrule') &&
            !source.data.useCrd
          ) {
            const ruleName = source.data.name || 'rules';
            const volName = `rule-${ruleName}`.replace(/[^a-z0-9-]/g, '-').substring(0, 63);
            volumes.push({
              name: volName,
              configMap: { name: ruleName }
            });
            volumeMounts.push({
              name: volName,
              mountPath: `/etc/prometheus/rules/${ruleName}`
            });
          }
        });

        // If any non-rocketchat, non-alertmanager app has outgoing edge to rocketchat-webhook, wire env safely (supports cross-namespace!)
        if (!nameLower.includes('rocketchat') && data.appKind !== 'rocketchat' && !isAlertmanager) {
          const outWebhooks = (outgoingMap.get(node.id) || [])
            .map(id => nodeMap.get(id))
            .filter((n): n is Node => Boolean(n && n.data?.type === 'rocketchat-webhook'));
          outWebhooks.forEach(wh => {
            const whNs = wh.data.namespace || 'chatops';
            if (whNs === namespace) {
              const cmName = sanitizeK8sName(wh.data.name, 'rocketchat-webhook');
              if (!envFrom.some(e => e.configMapRef?.name === cmName)) {
                envFrom.push({ configMapRef: { name: cmName } });
              }
            } else if (!env.some(e => e.name === 'ROCKETCHAT_WEBHOOK_URL')) {
              const whPath = wh.data.webhookPath || '/hooks/alertmanager-token';
              const normPath = whPath.startsWith('/') ? whPath : `/${whPath}`;
              env.push(
                { name: 'ROCKETCHAT_CHANNEL', value: wh.data.channel || '#alerts' },
                { name: 'ROCKETCHAT_WEBHOOK_URL', value: `http://rocketchat.${whNs}.svc.cluster.local:3000${normPath}` }
              );
            }
          });
        }

        // Specialized MongoDB ReplicaSet configuration for Rocket.Chat (no fragile postStart hook!)
        if (data.appKind === 'mongodb' || nameLower.includes('mongo')) {
          const rsName = data.replicaSet || 'rs0';
          const mongoSvcHost = `${appLabel}.${namespace}.svc.cluster.local:${containerPort}`;
          command = [
            'sh',
            '-c',
            `(until mongosh --quiet --eval "db.adminCommand('ping')" >/dev/null 2>&1; do sleep 2; done; for i in $(seq 1 40); do mongosh --quiet --eval 'try { if (rs.status().ok === 1) quit(0); } catch(e) {} const r = rs.initiate({_id:"${rsName}",members:[{_id:0,host:"${mongoSvcHost}"}]}); quit(r.ok === 1 ? 0 : 1);' >/dev/null 2>&1 && break; sleep 2; done) & exec docker-entrypoint.sh mongod --replSet ${rsName} --bind_ip_all`
          ];
        }

        // Specialized Rocket.Chat configuration (auto-wire MongoDB URL & ROOT_URL)
        if (data.appKind === 'rocketchat' || nameLower.includes('rocketchat')) {
          const mongoNode = allNeighbors.find(
            n =>
              (n.data?.type === 'deployment' || n.data?.type === 'service') &&
              (n.data?.appKind === 'mongodb' || (n.data?.name || '').toLowerCase().includes('mongo'))
          );
          const mongoHost = mongoNode
            ? `${mongoNode.data.name}.${mongoNode.data.namespace || namespace}.svc.cluster.local`
            : `mongodb.${namespace}.svc.cluster.local`;
          const mongoPort = mongoNode?.data?.port || 27017;
          const rsName = mongoNode?.data?.replicaSet || 'rs0';

          env.push(
            { name: 'PORT', value: String(containerPort) },
            { name: 'ROOT_URL', value: data.rootUrl || 'http://localhost:3000' },
            { name: 'ADMIN_USERNAME', value: data.adminUser || 'admin' },
            { name: 'ADMIN_PASS', value: data.adminPass || 'admin123' },
            { name: 'ADMIN_EMAIL', value: data.adminEmail || 'admin@sandbox.local' },
            { name: 'OVERWRITE_SETTING_Show_Setup_Wizard', value: 'completed' },
            {
              name: 'MONGO_URL',
              value: `mongodb://${mongoHost}:${mongoPort}/rocketchat?replicaSet=${rsName}`
            },
            {
              name: 'MONGO_OPLOG_URL',
              value: `mongodb://${mongoHost}:${mongoPort}/local?replicaSet=${rsName}`
            }
          );
        }

        // Specialized Grafana sandbox credentials
        if (isGrafana) {
          env.push(
            { name: 'GF_SECURITY_ADMIN_USER', value: data.adminUser || 'admin' },
            { name: 'GF_SECURITY_ADMIN_PASSWORD', value: data.adminPass || 'admin' }
          );
        }

        const deploymentManifest: any = {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          metadata: {
            name,
            namespace,
            labels: {
              app: appLabel
            }
          },
          spec: {
            replicas,
            selector: {
              matchLabels: {
                app: appLabel
              }
            },
            template: {
              metadata: {
                labels: {
                  app: appLabel
                }
              },
              spec: {
                containers: [
                  {
                    name: appLabel,
                    image,
                    ...(command ? { command } : {}),
                    ...(args ? { args } : {}),
                    ports: [
                      {
                        containerPort
                      }
                    ],
                    ...(env.length > 0 ? { env } : {}),
                    ...(envFrom.length > 0 ? { envFrom } : {}),
                    ...(volumeMounts.length > 0 ? { volumeMounts } : {})
                  }
                ],
                ...(volumes.length > 0 ? { volumes } : {})
              }
            }
          }
        };

        manifests.push(deploymentManifest);
        nodeYamlMap[node.id] = yaml.dump(deploymentManifest, { indent: 2 });
        break;
      }

      case 'pod': {
        const podManifest = {
          apiVersion: 'v1',
          kind: 'Pod',
          metadata: {
            name,
            namespace,
            labels: { app: name }
          },
          spec: {
            containers: [
              {
                name,
                image: data.image || 'busybox',
                command: data.command ? data.command.split(' ') : ['sleep', '3600']
              }
            ]
          }
        };
        manifests.push(podManifest);
        nodeYamlMap[node.id] = yaml.dump(podManifest, { indent: 2 });
        break;
      }

      case 'service':
      case 'headless-service': {
        summary.services++;
        const isHeadless = data.type === 'headless-service' || data.serviceType === 'Headless';
        const serviceType = isHeadless ? 'ClusterIP' : data.serviceType || 'ClusterIP';
        const port = Number(data.port) || 80;
        const targetPort = Number(data.targetPort) || port;

        const connectedNodes = getNeighbors(node.id);
        const targetWorkload = connectedNodes.find(
          n => n.data.type === 'deployment' || n.data.type === 'rabbitmq-broker'
        );
        const selectorApp = targetWorkload
          ? sanitizeK8sName(targetWorkload.data.appLabel || targetWorkload.data.name)
          : sanitizeK8sName(data.selectorApp || name);

        const servicePorts =
          Array.isArray(data.extraPorts) && data.extraPorts.length > 0
            ? data.extraPorts.map((p: any, idx: number) => ({
                name: p.name || `port-${idx}`,
                port: Number(p.port),
                targetPort: Number(p.targetPort || p.port),
                protocol: p.protocol || 'TCP'
              }))
            : [
                {
                  port,
                  targetPort,
                  protocol: 'TCP',
                  name: 'http'
                }
              ];

        // Auto-expose RabbitMQ Prometheus metrics port 15692 when targeting a RabbitMQ Broker
        if (targetWorkload?.data?.type === 'rabbitmq-broker' && !servicePorts.some((p: any) => p.port === 15692)) {
          servicePorts.push({
            name: 'metrics',
            port: 15692,
            targetPort: 15692,
            protocol: 'TCP'
          });
        }

        const serviceManifest: any = {
          apiVersion: 'v1',
          kind: 'Service',
          metadata: {
            name,
            namespace
          },
          spec: {
            type: serviceType,
            ...(isHeadless ? { clusterIP: 'None' } : {}),
            selector: {
              app: selectorApp
            },
            ports: servicePorts
          }
        };

        manifests.push(serviceManifest);
        nodeYamlMap[node.id] = yaml.dump(serviceManifest, { indent: 2 });
        break;
      }

      case 'test-pod': {
        summary.deployments++;
        const testPort = Number(data.port) || 8080;
        const target = data.testTarget || 'all';

        if (target === 'rmq-producer') {
          const targetHost = String(data.targetHost || data.envMap?.TARGET_HOST || 'rmq.teste-app2.local').trim();
          const queueName = String(data.queueName || data.envMap?.QUEUE_NAME || 'cross-cluster-events').trim();
          const intervalSec = Number(data.intervalSec) || 5;
          const producerScript = [
            'import urllib.request, base64, json, os, time, socket, datetime',
            'target_host = os.environ["TARGET_HOST"]',
            'queue = os.environ["QUEUE_NAME"]',
            'interval = float(os.environ.get("INTERVAL_SEC", "5"))',
            'pod = socket.gethostname()',
            'auth = base64.b64encode(b"guest:guest").decode()',
            'gw_url = "http://sandbox-gateway.kgateway-system.svc.cluster.local:80/api/exchanges/%2F/amq.default/publish"',
            'headers = {"Authorization": f"Basic {auth}", "Content-Type": "application/json", "Host": target_host}',
            'ts = lambda: datetime.datetime.now(datetime.timezone.utc).strftime("%H:%M:%S")',
            'time.sleep(3)',
            'seq = 0',
            'while True:',
            '    seq += 1',
            '    payload_obj = {"seq": seq, "producer_pod": pod, "target_host": target_host, "message": f"Evento #{seq} enviado por {pod} para {target_host}"}',
            '    pub = {"properties": {"delivery_mode": 2}, "routing_key": queue, "payload": json.dumps(payload_obj), "payload_encoding": "string"}',
            '    try:',
            '        req = urllib.request.Request(gw_url, data=json.dumps(pub).encode(), headers=headers, method="POST")',
            '        with urllib.request.urlopen(req, timeout=6) as r:',
            '            res = json.loads(r.read().decode() or "{}")',
            '            print(f"[{ts()}] [PRODUCER] 📤 ENVIADA seq=#{seq} fila={queue} | host={target_host} | HTTP {r.status} routed={res.get(\'routed\')}")',
            '    except Exception as e:',
            '        print(f"[{ts()}] [PRODUCER] ❌ Erro seq=#{seq}: {e}")',
            '    time.sleep(interval)'
          ].join('\n');

          const producerDeploy = {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: {
              name,
              namespace,
              labels: { app: name, 'sandbox.io/role': 'test-pod', 'sandbox.io/test-target': 'rmq-producer' }
            },
            spec: {
              replicas: Number(data.replicas) || 1,
              selector: { matchLabels: { app: name } },
              template: {
                metadata: { labels: { app: name, 'sandbox.io/role': 'test-pod' } },
                spec: {
                  containers: [
                    {
                      name: 'producer',
                      image: data.image || 'python:3.12-alpine',
                      env: [
                        { name: 'PYTHONUNBUFFERED', value: '1' },
                        { name: 'TARGET_HOST', value: targetHost },
                        { name: 'QUEUE_NAME', value: queueName },
                        { name: 'INTERVAL_SEC', value: String(intervalSec) }
                      ],
                      command: ['python3', '-c', producerScript]
                    }
                  ]
                }
              }
            }
          };
          manifests.push(producerDeploy);
          nodeYamlMap[node.id] = yaml.dump(producerDeploy, { indent: 2 });
          break;
        }

        if (target === 'rmq-consumer') {
          const queueName = String(data.queueName || data.envMap?.QUEUE_NAME || 'cross-cluster-events').trim();
          const consumerScript = [
            'import urllib.request, base64, json, os, time, datetime',
            'queue = os.environ["QUEUE_NAME"]',
            'auth = base64.b64encode(b"guest:guest").decode()',
            'base = "http://rabbitmq-broker.messaging.svc.cluster.local:15672"',
            'headers = {"Authorization": f"Basic {auth}", "Content-Type": "application/json"}',
            'ts = lambda: datetime.datetime.now(datetime.timezone.utc).strftime("%H:%M:%S")',
            'while True:',
            '    try:',
            '        req = urllib.request.Request(f"{base}/api/queues/%2F/{queue}", data=json.dumps({"durable": True}).encode(), headers=headers, method="PUT")',
            '        with urllib.request.urlopen(req, timeout=5) as r:',
            '            print(f"[{ts()}] [CONSUMER] ✅ Fila \'{queue}\' pronta no RabbitMQ local (HTTP {r.status})")',
            '            break',
            '    except Exception as e:',
            '        print(f"[{ts()}] [CONSUMER] ⏳ Aguardando RabbitMQ local: {e}")',
            '        time.sleep(2)',
            'while True:',
            '    try:',
            '        body = json.dumps({"count": 10, "ackmode": "ack_requeue_false", "encoding": "auto"}).encode()',
            '        req = urllib.request.Request(f"{base}/api/queues/%2F/{queue}/get", data=body, headers=headers, method="POST")',
            '        with urllib.request.urlopen(req, timeout=5) as r:',
            '            msgs = json.loads(r.read().decode() or "[]")',
            '            for m in msgs:',
            '                print(f"[{ts()}] [CONSUMER] 📥 RECEBIDA fila={queue} | payload={m.get(\'payload\')}")',
            '    except Exception as e:',
            '        print(f"[{ts()}] [CONSUMER] ⚠️ Erro ao consumir: {e}")',
            '    time.sleep(2)'
          ].join('\n');

          const consumerDeploy = {
            apiVersion: 'apps/v1',
            kind: 'Deployment',
            metadata: {
              name,
              namespace,
              labels: { app: name, 'sandbox.io/role': 'test-pod', 'sandbox.io/test-target': 'rmq-consumer' }
            },
            spec: {
              replicas: Number(data.replicas) || 1,
              selector: { matchLabels: { app: name } },
              template: {
                metadata: { labels: { app: name, 'sandbox.io/role': 'test-pod' } },
                spec: {
                  containers: [
                    {
                      name: 'consumer',
                      image: data.image || 'python:3.12-alpine',
                      env: [
                        { name: 'PYTHONUNBUFFERED', value: '1' },
                        { name: 'QUEUE_NAME', value: queueName }
                      ],
                      command: ['python3', '-c', consumerScript]
                    }
                  ]
                }
              }
            }
          };
          manifests.push(consumerDeploy);
          nodeYamlMap[node.id] = yaml.dump(consumerDeploy, { indent: 2 });
          break;
        }

        summary.services++;
        const pyServer = [
          'import http.server, json, time, urllib.request',
          'START = time.time()',
          'REQS = 0',
          'def probe(url, method="GET", body=None, headers=None):',
          '  try:',
          '    req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)',
          '    with urllib.request.urlopen(req, timeout=3) as r:',
          '      return {"ok": True, "status": r.status}',
          '  except Exception as e:',
          '    return {"ok": False, "error": str(e)}',
          'class H(http.server.BaseHTTPRequestHandler):',
          '  def do_GET(self):',
          '    global REQS; REQS += 1',
          '    if self.path == "/metrics":',
          '      body = f"sandbox_test_requests_total {REQS}\\nsandbox_test_uptime_seconds {int(time.time()-START)}\\n".encode()',
          '      self.send_response(200); self.send_header("Content-Type", "text/plain"); self.end_headers(); self.wfile.write(body); return',
          '    res = {"pod": "' + name + '", "target": "' + target + '", "path": self.path, "status": "ok"}',
          '    if self.path in ("/test/all", "/test/rabbitmq"):',
          '      res["rabbitmq"] = probe("http://rabbitmq-broker.messaging.svc.cluster.local:15672/api/overview")',
          '    if self.path in ("/test/all", "/test/rocketchat"):',
          '      res["rocketchat"] = probe("http://rocketchat.chatops.svc.cluster.local:3000/api/info")',
          '    if self.path in ("/test/all", "/test/alertmanager"):',
          '      res["alertmanager"] = probe("http://alertmanager.monitoring.svc.cluster.local:9093/-/healthy")',
          '    if self.path in ("/test/all", "/test/prometheus"):',
          '      res["prometheus"] = probe("http://prometheus.monitoring.svc.cluster.local:9090/-/healthy")',
          '    out = json.dumps(res).encode()',
          '    self.send_response(200); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)',
          `http.server.HTTPServer(("0.0.0.0", ${testPort}), H).serve_forever()`
        ].join('\n');

        const testDeploy = {
          apiVersion: 'apps/v1',
          kind: 'Deployment',
          metadata: {
            name,
            namespace,
            labels: { app: name, 'sandbox.io/role': 'test-pod', 'sandbox.io/test-target': target }
          },
          spec: {
            replicas: Number(data.replicas) || 1,
            selector: { matchLabels: { app: name } },
            template: {
              metadata: {
                labels: { app: name, 'sandbox.io/role': 'test-pod' },
                annotations: {
                  'prometheus.io/scrape': 'true',
                  'prometheus.io/port': String(testPort),
                  'prometheus.io/path': '/metrics'
                }
              },
              spec: {
                containers: [
                  {
                    name: 'tester',
                    image: data.image || 'python:3.12-alpine',
                    command: ['python3', '-c', pyServer],
                    ports: [{ name: 'http', containerPort: testPort }]
                  }
                ]
              }
            }
          }
        };

        const testService = {
          apiVersion: 'v1',
          kind: 'Service',
          metadata: {
            name,
            namespace,
            labels: { app: name, 'sandbox.io/role': 'test-pod' }
          },
          spec: {
            type: 'ClusterIP',
            selector: { app: name },
            ports: [{ name: 'http', port: testPort, targetPort: testPort }]
          }
        };

        manifests.push(testDeploy, testService);
        nodeYamlMap[node.id] = [testDeploy, testService].map(m => yaml.dump(m, { indent: 2 })).join('---\n');
        break;
      }

      case 'gateway': {
        summary.ingress++;
        const gwClass = data.gatewayClassName || 'kgateway';
        const gwPort = Number(data.port) || 80;
        const gwProtocol = data.protocol || 'HTTP';

        const gatewayManifest = {
          apiVersion: 'gateway.networking.k8s.io/v1',
          kind: 'Gateway',
          metadata: {
            name,
            namespace,
            labels: {
              'app.kubernetes.io/managed-by': 'k8s-visual-sandbox'
            }
          },
          spec: {
            gatewayClassName: gwClass,
            listeners: [
              {
                name: gwProtocol.toLowerCase(),
                protocol: gwProtocol,
                port: gwPort,
                allowedRoutes: {
                  namespaces: {
                    from: 'All'
                  }
                }
              }
            ]
          }
        };

        manifests.push(gatewayManifest);
        nodeYamlMap[node.id] = yaml.dump(gatewayManifest, { indent: 2 });
        break;
      }

      case 'httproute': {
        summary.ingress++;
        const connectedNodes = getNeighbors(node.id);
        const connectedGw = connectedNodes.find(n => n.data.type === 'gateway');
        const connectedSvc = connectedNodes.find(
          n => n.data.type === 'service' || n.data.type === 'headless-service'
        );

        const parentName = connectedGw?.data?.name || data.parentGateway || 'sandbox-gateway';
        const parentNamespace = connectedGw?.data?.namespace || data.parentNamespace || 'kgateway-system';
        const serviceName = connectedSvc?.data?.name || data.backendService || 'my-service';
        const resolveHttpPort = (svc: Node | undefined, fallback: number): number => {
          if (!svc) return fallback;
          const extra: any[] = Array.isArray(svc.data?.extraPorts) ? svc.data.extraPorts : [];
          const namedHttp = extra.find(p =>
            /^(http|https|web|ui|management|mgmt|api)$/i.test(String(p.name || '')) ||
            [80, 8080, 3000, 15672, 9090, 9093].includes(Number(p.port))
          );
          if (namedHttp?.port) return Number(namedHttp.port);
          const rawPort = Number(svc.data?.port) || fallback;
          if (rawPort === 5672 && (svc.data?.name || '').toLowerCase().includes('rabbit')) return 15672;
          return rawPort;
        };
        const explicitPort = Number(data.backendPort);
        const servicePort =
          explicitPort && explicitPort !== 80
            ? explicitPort === 5672 && serviceName.toLowerCase().includes('rabbit')
              ? 15672
              : explicitPort
            : connectedSvc
            ? resolveHttpPort(connectedSvc, 80)
            : explicitPort || 80;
        const routePath = data.path || '/';
        const hostname = data.hostname ? String(data.hostname).trim() : '';
        const allHostnames: string[] = Array.isArray(data.hostnames) && data.hostnames.length > 0
          ? data.hostnames.map((h: any) => String(h).trim()).filter(Boolean)
          : hostname
            ? [hostname]
            : [];
        const isCrossCluster =
          Boolean(data.isCrossCluster) ||
          data.backendKind === 'Backend' ||
          String(data.backendGroup || '').includes('kgateway');

        const backendRefObj: any = isCrossCluster
          ? {
              group: data.backendGroup || 'gateway.kgateway.dev',
              kind: data.backendKind || 'Backend',
              name: data.backendService || serviceName
            }
          : {
              name: serviceName,
              port: servicePort
            };

        const httpRouteManifest: any = {
          apiVersion: 'gateway.networking.k8s.io/v1',
          kind: 'HTTPRoute',
          metadata: {
            name,
            namespace,
            ...(isCrossCluster
              ? {
                  labels: {
                    'app.kubernetes.io/managed-by': 'k8s-visual-sandbox',
                    'k8s-visual-sandbox/cross-cluster': 'true',
                    ...(data.targetCluster ? { 'k8s-visual-sandbox/target-cluster': data.targetCluster } : {})
                  }
                }
              : {})
          },
          spec: {
            parentRefs: [
              {
                name: parentName,
                namespace: parentNamespace
              }
            ],
            ...(allHostnames.length > 0 ? { hostnames: allHostnames } : {}),
            rules: [
              {
                matches: [
                  {
                    path: {
                      type: 'PathPrefix',
                      value: routePath
                    }
                  }
                ],
                backendRefs: [backendRefObj]
              }
            ]
          }
        };

        manifests.push(httpRouteManifest);
        nodeYamlMap[node.id] = yaml.dump(httpRouteManifest, { indent: 2 });
        break;
      }

      case 'ingress': {
        summary.ingress++;
        const host = data.host || 'app.local';
        const ingressPath = data.path || '/';

        const connectedNodes = getNeighbors(node.id);
        const targetService = connectedNodes.find(
          n => n.data.type === 'service' || n.data.type === 'headless-service'
        );
        const serviceName = targetService ? targetService.data.name : 'my-service';
        const servicePort = targetService ? Number(targetService.data.port) || 80 : 80;

        const ingressManifest = {
          apiVersion: 'networking.k8s.io/v1',
          kind: 'Ingress',
          metadata: {
            name,
            namespace,
            annotations: {
              'nginx.ingress.kubernetes.io/rewrite-target': '/'
            }
          },
          spec: {
            rules: [
              {
                host,
                http: {
                  paths: [
                    {
                      path: ingressPath,
                      pathType: 'Prefix',
                      backend: {
                        service: {
                          name: serviceName,
                          port: {
                            number: servicePort
                          }
                        }
                      }
                    }
                  ]
                }
              }
            ]
          }
        };

        manifests.push(ingressManifest);
        nodeYamlMap[node.id] = yaml.dump(ingressManifest, { indent: 2 });
        break;
      }
    }
  });

  summary.total = manifests.length;

  const yamlString = manifests.map(m => yaml.dump(m, { indent: 2 })).join('---\n');

  let kindClusterConfig: string | undefined = undefined;
  if (hasControlPlane || workerNodesCount > 1) {
    const kindConfigObj = {
      kind: 'Cluster',
      apiVersion: 'kind.x-k8s.io/v1alpha4',
      nodes: [
        { role: 'control-plane' },
        ...Array.from({ length: workerNodesCount }).map(() => ({ role: 'worker' }))
      ]
    };
    kindClusterConfig = yaml.dump(kindConfigObj, { indent: 2 });
  }

  return {
    yaml: yamlString,
    manifests,
    nodeYamlMap,
    kindClusterConfig,
    summary
  };
}
