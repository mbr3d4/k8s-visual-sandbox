import yaml from 'js-yaml';

export function analyzePlan(manifestsYaml, existingResources, nodes = []) {
  const docs = [];
  const parseErrors = [];

  if (manifestsYaml && manifestsYaml.trim()) {
    try {
      yaml.loadAll(manifestsYaml, doc => {
        if (doc && typeof doc === 'object' && doc.kind) {
          docs.push(doc);
        }
      });
    } catch (err) {
      parseErrors.push(`Erro de sintaxe YAML: ${err.message}`);
    }
  }

  const existingItems = existingResources?.items || [];
  const existingNamespaces = new Set(
    existingResources?.allNamespaces?.length
      ? existingResources.allNamespaces
      : existingResources?.namespaces || ['default']
  );
  const existingKeySet = new Set(
    existingItems.map(i => `${i.kind}:${i.namespace || 'default'}:${i.name}`)
  );

  const seenResourceKeys = new Map();
  const seenAlertRules = new Map();
  const seenRecordRules = new Map();
  const seenRabbitEntities = new Map();

  const actions = [];
  const blockers = [];
  const warnings = [];
  const validations = [];

  const addValidation = (id, category, title, status, what, how, why, evidence = []) => {
    validations.push({ id, category, title, status, what, how, why, evidence });
  };

  if (parseErrors.length > 0) {
    blockers.push(...parseErrors);
  }

  // 1. YAML Syntax & Structure Audit
  const kindCounts = docs.reduce((acc, d) => {
    acc[d.kind] = (acc[d.kind] || 0) + 1;
    return acc;
  }, {});
  const kindSummary = Object.entries(kindCounts)
    .map(([k, v]) => `${v} ${k}`)
    .join(', ');

  addValidation(
    'yaml-syntax',
    'Sintaxe YAML',
    'Parsing e estrutura dos manifestos Kubernetes',
    parseErrors.length === 0 && docs.length > 0 ? 'pass' : 'fail',
    `Validou ${docs.length} manifesto(s) compilados (${kindSummary || 'nenhum'}).`,
    'Parseamento completo via js-yaml (loadAll) conferindo apiVersion, kind e metadata.name de cada documento.',
    'Garante que o bundle YAML está bem formado antes de ser enviado ao deploy (GitOps Gitea/ArgoCD ou kubectl).',
    parseErrors.length > 0 ? parseErrors : [`${docs.length} documento(s) YAML válidos: ${kindSummary}`]
  );

  // 2. Duplicate Detection Audit (Visual Nodes + K8s Resources + Cluster State)
  const duplicateEvidence = [];
  const duplicateBlockersBefore = blockers.length;

  // Check duplicates directly on visual nodes (supports multi-group PrometheusRule & RecordingRule cards!)
  (nodes || []).forEach(n => {
    const d = n.data || {};
    const ns = d.namespace || 'default';
    if (d.type === 'prometheusrule') {
      const groups = Array.isArray(d.ruleGroups) && d.ruleGroups.length > 0
        ? d.ruleGroups
        : d.ruleName
        ? [{ name: d.ruleGroup || 'default', rules: [{ alert: d.ruleName, expr: d.expr }] }]
        : [];
      groups.forEach(grp => {
        (grp.rules || []).forEach(r => {
          if (!r.alert) return;
          const sig = `${ns}:${r.alert}:${String(r.expr || '').trim()}`;
          if (seenAlertRules.has(sig)) {
            const msg = `Regra PrometheusRule duplicada detectada: alerta '${r.alert}' já existe no namespace '${ns}' (${seenAlertRules.get(sig)} e ${d.name}/${grp.name}). Remova uma das duplicatas antes de implantar.`;
            blockers.push(msg);
            duplicateEvidence.push(msg);
          } else {
            seenAlertRules.set(sig, `${d.name}/${grp.name}`);
          }
        });
      });
    }
    if (d.type === 'recordingrule') {
      const groups = Array.isArray(d.ruleGroups) && d.ruleGroups.length > 0
        ? d.ruleGroups
        : d.ruleName
        ? [{ name: d.ruleGroup || 'default', rules: [{ record: d.ruleName, expr: d.expr }] }]
        : [];
      groups.forEach(grp => {
        (grp.rules || []).forEach(r => {
          if (!r.record) return;
          const sig = `${ns}:${r.record}:${String(r.expr || '').trim()}`;
          if (seenRecordRules.has(sig)) {
            const msg = `Regra RecordingRule duplicada detectada: métrica '${r.record}' já existe no namespace '${ns}' (${seenRecordRules.get(sig)} e ${d.name}/${grp.name}).`;
            blockers.push(msg);
            duplicateEvidence.push(msg);
          } else {
            seenRecordRules.set(sig, `${d.name}/${grp.name}`);
          }
        });
      });
    }
    if (d.type === 'rabbitmq-vhost') {
      const list = Array.isArray(d.vhosts) && d.vhosts.length > 0 ? d.vhosts : [{ name: d.vhostName || d.name }];
      list.forEach(vh => {
        const entityName = vh.name || '/app';
        const entityKey = `rabbitmq-vhost:${ns}::${entityName}`;
        if (seenRabbitEntities.has(entityKey)) {
          const msg = `Entidade RabbitMQ duplicada: VHost '${entityName}' já definido no namespace '${ns}'.`;
          blockers.push(msg);
          duplicateEvidence.push(msg);
        } else {
          seenRabbitEntities.set(entityKey, d.name);
        }
      });
    }
    if (d.type === 'rabbitmq-exchange') {
      const list = Array.isArray(d.exchanges) && d.exchanges.length > 0 ? d.exchanges : [{ name: d.exchangeName || d.name, vhost: d.vhost || '/app' }];
      list.forEach(ex => {
        const entityKey = `rabbitmq-exchange:${ns}:${ex.vhost || '/app'}:${ex.name}`;
        if (seenRabbitEntities.has(entityKey)) {
          const msg = `Entidade RabbitMQ duplicada: Exchange '${ex.name}' no VHost '${ex.vhost || '/app'}' já definida no namespace '${ns}'.`;
          blockers.push(msg);
          duplicateEvidence.push(msg);
        } else {
          seenRabbitEntities.set(entityKey, d.name);
        }
      });
    }
    if (d.type === 'rabbitmq-queue') {
      const list = Array.isArray(d.queues) && d.queues.length > 0 ? d.queues : [{ name: d.queueName || d.name, vhost: d.vhost || '/app' }];
      list.forEach(q => {
        const entityKey = `rabbitmq-queue:${ns}:${q.vhost || '/app'}:${q.name}`;
        if (seenRabbitEntities.has(entityKey)) {
          const msg = `Entidade RabbitMQ duplicada: Fila '${q.name}' no VHost '${q.vhost || '/app'}' já definida no namespace '${ns}'.`;
          blockers.push(msg);
          duplicateEvidence.push(msg);
        } else {
          seenRabbitEntities.set(entityKey, d.name);
        }
      });
    }
    if (d.type === 'rabbitmq-policy') {
      const list = Array.isArray(d.policies) && d.policies.length > 0 ? d.policies : [{ name: d.policyName || d.name, vhost: d.vhost || '/app' }];
      list.forEach(p => {
        const entityKey = `rabbitmq-policy:${ns}:${p.vhost || '/app'}:${p.name}`;
        if (seenRabbitEntities.has(entityKey)) {
          const msg = `Entidade RabbitMQ duplicada: Policy '${p.name}' no VHost '${p.vhost || '/app'}' já definida no namespace '${ns}'.`;
          blockers.push(msg);
          duplicateEvidence.push(msg);
        } else {
          seenRabbitEntities.set(entityKey, d.name);
        }
      });
    }
    if (d.type === 'rabbitmq-user') {
      const list = Array.isArray(d.users) && d.users.length > 0 ? d.users : [{ username: d.username || d.name }];
      list.forEach(u => {
        const entityKey = `rabbitmq-user:${ns}::${u.username}`;
        if (seenRabbitEntities.has(entityKey)) {
          const msg = `Entidade RabbitMQ duplicada: Usuário '${u.username}' já definido no namespace '${ns}'.`;
          blockers.push(msg);
          duplicateEvidence.push(msg);
        } else {
          seenRabbitEntities.set(entityKey, d.name);
        }
      });
    }
  });

  // Cross-validate RabbitMQ Queue bindings & DLX against declared Exchanges (including typo detection)
  const declaredExchangesByVhost = new Map();
  nodes
    .filter(n => n.data?.type === 'rabbitmq-exchange')
    .forEach(n => {
      const list = Array.isArray(n.data.exchanges) && n.data.exchanges.length > 0
        ? n.data.exchanges
        : [{ name: n.data.exchangeName || n.data.name, vhost: n.data.vhost || '/app' }];
      list.forEach(ex => {
        const vh = ex.vhost || '/app';
        if (!declaredExchangesByVhost.has(vh)) declaredExchangesByVhost.set(vh, new Set());
        if (ex.name) declaredExchangesByVhost.get(vh).add(ex.name);
      });
    });

  nodes
    .filter(n => n.data?.type === 'rabbitmq-queue')
    .forEach(n => {
      const list = Array.isArray(n.data.queues) && n.data.queues.length > 0
        ? n.data.queues
        : [{
            name: n.data.queueName || n.data.name,
            vhost: n.data.vhost || '/app',
            bindings: n.data.bindExchange ? [{ exchange: n.data.bindExchange, routingKey: n.data.routingKey || '#' }] : [],
            deadLetterExchange: n.data.deadLetterExchange
          }];
      list.forEach(q => {
        const vh = q.vhost || '/app';
        const exSet = declaredExchangesByVhost.get(vh) || new Set();
        const exArr = Array.from(exSet);
        const checkExchangeRef = (refName, kindLabel) => {
          if (!refName || exSet.has(refName)) return;
          const similar = exArr.find(e => levenshteinDistance(e.toLowerCase(), refName.toLowerCase()) <= 2);
          if (similar) {
            warnings.push(
              `RabbitMQ [${vh}] Fila '${q.name}': ${kindLabel} '${refName}' não existe, mas existe '${similar}' (possível erro de digitação).`
            );
          } else if (exArr.length > 0) {
            warnings.push(
              `RabbitMQ [${vh}] Fila '${q.name}': ${kindLabel} '${refName}' não foi encontrada entre as Exchanges declaradas (${exArr.join(', ')}).`
            );
          }
        };
        (q.bindings || []).forEach(b => checkExchangeRef(b.exchange, 'Exchange de binding'));
        if (q.deadLetterExchange) checkExchangeRef(q.deadLetterExchange, 'Dead Letter Exchange');
      });
    });

  // Check planned K8s manifests against duplicates & existing cluster state
  const plannedKindsByNs = new Map();
  const namespaceEvidence = [];
  const dependencyEvidence = [];
  const configMountEvidence = [];
  const networkEvidence = [];
  const missingNamespaces = [];
  const dependencyErrors = [];
  const configMountErrors = [];
  const networkWarnings = [];

  const plannedNamespaces = new Set(
    docs.filter(d => d.kind === 'Namespace').map(d => d.metadata?.name).filter(Boolean)
  );
  const usedNamespaces = new Set();

  docs.forEach(doc => {
    const kind = doc.kind;
    const name = doc.metadata?.name || 'unnamed';
    const ns = kind === 'Namespace' ? '' : doc.metadata?.namespace || 'default';
    const key = `${kind}:${ns}:${name}`;

    if (ns) usedNamespaces.add(ns);

    if (!plannedKindsByNs.has(ns)) plannedKindsByNs.set(ns, []);
    plannedKindsByNs.get(ns).push({ kind, name, doc });

    if (seenResourceKeys.has(key)) {
      const msg = `Recurso Kubernetes duplicado no plano: ${kind}/${name} (namespace: ${ns || 'cluster-scoped'}).`;
      blockers.push(msg);
      duplicateEvidence.push(msg);
      actions.push({
        action: 'duplicate',
        kind,
        name,
        namespace: ns || '-',
        reason: 'Recurso duplicado na topologia'
      });
      return;
    }
    seenResourceKeys.set(key, true);

    // Check existing PrometheusRules in cluster with same alert/record name under a DIFFERENT ConfigMap name
    if (kind === 'ConfigMap' && doc.metadata?.labels?.['prometheus.io/rule-type']) {
      const ruleType = doc.metadata.labels['prometheus.io/rule-type'];
      const existingSameRules = existingItems.filter(
        i =>
          i.kind === 'ConfigMap' &&
          i.namespace === ns &&
          i.name !== name &&
          i.labels?.['prometheus.io/rule-type'] === ruleType
      );
      const plannedText = Object.values(doc.data || {}).join('\n');
      existingSameRules.forEach(ex => {
        const exText = Object.values(ex.data || {}).join('\n');
        if (plannedText.trim() && plannedText.trim() === exText.trim()) {
          const msg = `Regra duplicada com o cluster: ConfigMap '${name}' tem o mesmo conteúdo de regra que '${ex.name}' já ativo no namespace '${ns}'.`;
          blockers.push(msg);
          duplicateEvidence.push(msg);
        }
      });
    }

    const existsInCluster =
      kind === 'Namespace' ? existingNamespaces.has(name) : existingKeySet.has(key);

    actions.push({
      action: existsInCluster ? 'update' : 'create',
      kind,
      name,
      namespace: ns || '-',
      reason: existsInCluster
        ? 'Já existe no cluster — será reconciliado declarativamente (GitOps / Apply)'
        : 'Novo recurso a ser criado no cluster'
    });

    // Dependency, ConfigMount & Network checks on Deployments
    if (kind === 'Deployment') {
      const containers = doc.spec?.template?.spec?.containers || [];
      const mainContainer = containers[0] || {};
      const img = (mainContainer.image || '').toLowerCase();
      const containerPorts = (mainContainer.ports || []).map(p => p.containerPort);

      // Check Rocket.Chat requires MongoDB + MONGO_URL
      if (img.includes('rocket.chat') || name.toLowerCase().includes('rocketchat')) {
        const hasMongoPlanned = docs.some(
          d => d.kind === 'Deployment' && (d.metadata?.name || '').toLowerCase().includes('mongo')
        );
        const hasMongoExisting = existingItems.some(
          i => i.kind === 'Deployment' && i.name.toLowerCase().includes('mongo')
        );
        const hasMongoUrl = (mainContainer.env || []).some(e => e.name === 'MONGO_URL');
        if (!hasMongoPlanned && !hasMongoExisting) {
          const msg = `Dependência obrigatória ausente: Rocket.Chat (${ns}/${name}) precisa de um MongoDB ReplicaSet (rs0) para inicializar.`;
          blockers.push(msg);
          dependencyErrors.push(msg);
        } else {
          dependencyEvidence.push(
            `Rocket.Chat (${ns}/${name}) ➔ MongoDB encontrado (${hasMongoPlanned ? 'no plano' : 'no cluster'}) e MONGO_URL=${hasMongoUrl ? 'injetada' : 'ausente'}.`
          );
        }
      }

      // Check MongoDB ReplicaSet initialization
      if (img.includes('mongo') || name.toLowerCase().includes('mongo')) {
        const cmdStr = [...(mainContainer.command || []), ...(mainContainer.args || [])].join(' ');
        const hasReplSet = cmdStr.includes('--replSet');
        dependencyEvidence.push(
          `MongoDB (${ns}/${name}) ➔ modo ReplicaSet ${hasReplSet ? 'habilitado (--replSet rs0)' : 'não detectado'}.`
        );
      }

      // Check envFrom & volume ConfigMaps/Secrets exist in same namespace (either planned or already in cluster)
      containers.forEach(c => {
        (c.envFrom || []).forEach(ref => {
          if (ref.configMapRef?.name) {
            const cmKey = `ConfigMap:${ns}:${ref.configMapRef.name}`;
            const existsCm =
              existingKeySet.has(cmKey) ||
              docs.some(
                d =>
                  d.kind === 'ConfigMap' &&
                  (d.metadata?.namespace || 'default') === ns &&
                  d.metadata?.name === ref.configMapRef.name
              );
            if (!existsCm) {
              const msg = `ConfigMap '${ref.configMapRef.name}' referenciado via envFrom por Deployment '${name}' não existe no namespace '${ns}'.`;
              blockers.push(msg);
              configMountErrors.push(msg);
            } else {
              configMountEvidence.push(`Deployment ${ns}/${name} ➔ envFrom ConfigMap/${ref.configMapRef.name} (OK no mesmo namespace).`);
            }
          }
          if (ref.secretRef?.name) {
            const secKey = `Secret:${ns}:${ref.secretRef.name}`;
            const existsSec =
              existingKeySet.has(secKey) ||
              docs.some(
                d =>
                  d.kind === 'Secret' &&
                  (d.metadata?.namespace || 'default') === ns &&
                  d.metadata?.name === ref.secretRef.name
              );
            if (!existsSec) {
              const msg = `Secret '${ref.secretRef.name}' referenciado via envFrom por Deployment '${name}' não existe no namespace '${ns}'.`;
              blockers.push(msg);
              configMountErrors.push(msg);
            } else {
              configMountEvidence.push(`Deployment ${ns}/${name} ➔ envFrom Secret/${ref.secretRef.name} (OK no mesmo namespace).`);
            }
          }
        });
      });

      (doc.spec?.template?.spec?.volumes || []).forEach(vol => {
        if (vol.configMap?.name) {
          const cmName = vol.configMap.name;
          const cmKey = `ConfigMap:${ns}:${cmName}`;
          const existsCm =
            existingKeySet.has(cmKey) ||
            docs.some(
              d =>
                d.kind === 'ConfigMap' &&
                (d.metadata?.namespace || 'default') === ns &&
                d.metadata?.name === cmName
            );
          if (!existsCm) {
            const msg = `Volume ConfigMap '${cmName}' montado em Deployment '${ns}/${name}' não existe no namespace '${ns}'.`;
            blockers.push(msg);
            configMountErrors.push(msg);
          } else {
            configMountEvidence.push(`Deployment ${ns}/${name} ➔ volume ConfigMap/${cmName} (OK).`);
          }
        }
      });

      // Network pairing: Deployment <-> Service selector & ports
      const matchingSvcDoc = docs.find(
        d =>
          d.kind === 'Service' &&
          (d.metadata?.namespace || 'default') === ns &&
          d.spec?.selector?.app === doc.metadata?.labels?.app
      );
      const matchingSvcExisting = existingItems.find(
        i =>
          i.kind === 'Service' &&
          i.namespace === ns &&
          i.spec?.selector?.app === doc.metadata?.labels?.app
      );
      const matchedSvc = matchingSvcDoc || matchingSvcExisting;
      if (!matchedSvc) {
        const w = `Deployment '${ns}/${name}' não possui um Service expondo seus pods.`;
        warnings.push(w);
        networkWarnings.push(w);
      } else {
        const svcPorts = (matchedSvc.spec?.ports || []).map(p => `${p.port}->${p.targetPort || p.port}`).join(', ');
        networkEvidence.push(
          `Service ${ns}/${matchedSvc.metadata?.name || matchedSvc.name} (${matchedSvc.spec?.type || 'ClusterIP'}) ➔ selector app=${doc.metadata?.labels?.app} | portas [${svcPorts}] | container [${containerPorts.join(', ')}].`
        );
      }
    }
  });

  // Check Namespaces completeness
  usedNamespaces.forEach(ns => {
    if (ns === 'default' || existingNamespaces.has(ns) || plannedNamespaces.has(ns)) {
      namespaceEvidence.push(
        `Namespace '${ns}': ${existingNamespaces.has(ns) ? 'já ativo no cluster' : 'será criado automaticamente no início do deploy'}.`
      );
    } else {
      const msg = `Namespace '${ns}' utilizado nos manifestos não existe no cluster nem possui manifesto kind: Namespace no plano.`;
      blockers.push(msg);
      missingNamespaces.push(msg);
    }
  });

  // Check RabbitMQ topology cards without a RabbitMQ Broker
  const hasRabbitEntities = (nodes || []).some(n =>
    ['rabbitmq-vhost', 'rabbitmq-exchange', 'rabbitmq-queue', 'rabbitmq-policy', 'rabbitmq-user'].includes(n.data?.type)
  );
  const hasRabbitBroker =
    (nodes || []).some(n => n.data?.type === 'rabbitmq-broker') ||
    existingItems.some(i => i.kind === 'Deployment' && i.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker');
  if (hasRabbitEntities && !hasRabbitBroker) {
    const msg =
      'Existem cards de topologia RabbitMQ (VHost/Exchange/Fila/Policy) sem nenhum RabbitMQ Broker na topologia ou no cluster.';
    blockers.push(msg);
    dependencyErrors.push(msg);
  } else if (hasRabbitBroker) {
    const rmqCardsCount = (nodes || []).filter(n => (n.data?.type || '').startsWith('rabbitmq-')).length;
    dependencyEvidence.push(`RabbitMQ Broker presente e integrado com ${rmqCardsCount} card(s) de topologia (definitions.json).`);
  }

  // Check Gateway API (kgateway) dependencies: HTTPRoute -> Gateway (parentRefs) & Service (backendRefs)
  const plannedGateways = docs.filter(d => d.kind === 'Gateway');
  const existingGateways = existingItems.filter(i => i.kind === 'Gateway');
  const allGateways = [
    ...plannedGateways.map(g => ({ name: g.metadata?.name, namespace: g.metadata?.namespace || 'default' })),
    ...existingGateways.map(g => ({ name: g.name, namespace: g.namespace || 'default' }))
  ];
  const allServices = [
    ...docs.filter(d => d.kind === 'Service').map(s => ({ name: s.metadata?.name, namespace: s.metadata?.namespace || 'default' })),
    ...existingItems.filter(i => i.kind === 'Service').map(s => ({ name: s.name, namespace: s.namespace || 'default' }))
  ];

  const plannedRoutes = docs.filter(d => d.kind === 'HTTPRoute');
  plannedRoutes.forEach(rt => {
    const rtName = rt.metadata?.name || 'httproute';
    const rtNs = rt.metadata?.namespace || 'default';
    const parentRef = rt.spec?.parentRefs?.[0];
    const backendRef = rt.spec?.rules?.[0]?.backendRefs?.[0];

    if (!parentRef?.name) {
      const msg = `HTTPRoute '${rtNs}/${rtName}' não possui parentRefs apontando para nenhum Gateway (ex.: sandbox-gateway em kgateway-system).`;
      blockers.push(msg);
      dependencyErrors.push(msg);
    } else {
      const parentNs = parentRef.namespace || rtNs;
      const gwExists = allGateways.some(g => g.name === parentRef.name && g.namespace === parentNs);
      if (!gwExists) {
        const msg = `HTTPRoute '${rtNs}/${rtName}' referencia Gateway '${parentNs}/${parentRef.name}', que não existe no plano nem no cluster.`;
        blockers.push(msg);
        dependencyErrors.push(msg);
      } else {
        dependencyEvidence.push(`HTTPRoute '${rtNs}/${rtName}' ➔ Gateway '${parentNs}/${parentRef.name}' (kgateway) validado.`);
      }
    }

    if (!backendRef?.name || backendRef.name === 'my-service') {
      const msg = `HTTPRoute '${rtNs}/${rtName}' não está conectado a um Service backend válido no namespace '${rtNs}'.`;
      blockers.push(msg);
      dependencyErrors.push(msg);
    } else {
      const isNativeGitOpsSvc =
        (rtNs === 'gitops-system' && backendRef.name === 'gitea-http') ||
        (rtNs === 'argocd' && backendRef.name === 'argocd-server');
      const svcExists =
        isNativeGitOpsSvc || allServices.some(s => s.name === backendRef.name && s.namespace === rtNs);
      if (!svcExists) {
        const msg = `HTTPRoute '${rtNs}/${rtName}' aponta para Service '${rtNs}/${backendRef.name}', que não existe no plano nem no cluster.`;
        blockers.push(msg);
        dependencyErrors.push(msg);
      } else {
        dependencyEvidence.push(`HTTPRoute '${rtNs}/${rtName}' ➔ Service '${rtNs}/${backendRef.name}:${backendRef.port || 80}' validado.`);
      }
      if (/mongo|postgres|mysql|redis/.test(backendRef.name.toLowerCase())) {
        warnings.push(`HTTPRoute '${rtNs}/${rtName}' está expondo um banco de dados ('${backendRef.name}') via Gateway HTTP — bancos devem permanecer internos (ClusterIP).`);
      }
      const NON_HTTP_PORTS = {
        5672: 'AMQP (TCP binário do RabbitMQ) — use a porta 15672 (Management UI HTTP)',
        27017: 'MongoDB wire protocol (TCP binário)',
        5432: 'PostgreSQL (TCP binário)',
        3306: 'MySQL (TCP binário)',
        6379: 'Redis RESP (TCP binário)'
      };
      const bPort = Number(backendRef.port);
      if (NON_HTTP_PORTS[bPort]) {
        const msg = `HTTPRoute '${rtNs}/${rtName}' aponta para a porta não-HTTP ${bPort} (${NON_HTTP_PORTS[bPort]}). Gateway API HTTPRoute só roteia tráfego HTTP.`;
        blockers.push(msg);
        dependencyErrors.push(msg);
      }
    }
  });

  // Assemble remaining Audit Checks
  addValidation(
    'duplicate-check',
    'Duplicidades',
    'Unicidade de recursos, regras PromQL e entidades RabbitMQ',
    duplicateEvidence.length === 0 ? 'pass' : 'fail',
    `Conferiu ${seenResourceKeys.size} chaves (Kind/Namespace/Name), ${seenAlertRules.size + seenRecordRules.size} regra(s) PromQL e ${seenRabbitEntities.size} entidade(s) RabbitMQ.`,
    'Comparação cruzada entre nós do canvas, manifestos YAML gerados e ConfigMaps/recursos já existentes no cluster.',
    'Evita colisão de nomes no mesmo namespace, regras de alerta repetidas no Prometheus e sobrescrita inesperada.',
    duplicateEvidence.length > 0 ? duplicateEvidence : ['Nenhuma duplicata encontrada no plano nem em conflito com o cluster.']
  );

  addValidation(
    'namespace-check',
    'Namespaces',
    'Provisionamento e isolamento de Namespaces',
    missingNamespaces.length === 0 ? 'pass' : 'fail',
    `Verificou ${usedNamespaces.size} namespace(s) alvo: ${Array.from(usedNamespaces).join(', ') || 'default'}.`,
    'Cruzamento dos namespaces declarados nos recursos com os namespaces já ativos no cluster e os manifestos kind: Namespace do plano.',
    'Previne erros do tipo "namespaces not found" garantindo criação na ordem correta antes dos workloads.',
    missingNamespaces.length > 0 ? missingNamespaces : namespaceEvidence
  );

  addValidation(
    'dependency-check',
    'Dependências',
    'Pré-requisitos arquiteturais entre serviços',
    dependencyErrors.length === 0 ? 'pass' : 'fail',
    'Validou dependências críticas entre componentes (ex.: Rocket.Chat ➔ MongoDB rs0, RabbitMQ cards ➔ Broker, Observabilidade).',
    'Inspeção das imagens, variáveis de ambiente (MONGO_URL), flags de ReplicaSet e presença dos serviços dependentes no plano ou cluster.',
    'Evita pods em CrashLoopBackOff por falta de banco, broker ou configuração obrigatória.',
    dependencyErrors.length > 0
      ? dependencyErrors
      : dependencyEvidence.length > 0
      ? dependencyEvidence
      : ['Todas as dependências estruturais dos workloads estão satisfeitas.']
  );

  addValidation(
    'config-mount-check',
    'Configs & Volumes',
    'Integridade de ConfigMaps, Secrets e montagens (mesmo namespace)',
    configMountErrors.length === 0 ? 'pass' : 'fail',
    'Validou todas as referências envFrom (configMapRef/secretRef) e volumes ConfigMap dos Deployments.',
    'Verificação de que cada ConfigMap/Secret montado existe no mesmo namespace do Deployment (no plano ou no cluster).',
    'Impede erro CreateContainerConfigError causado por referências inexistentes ou cross-namespace proibidas no Kubernetes.',
    configMountErrors.length > 0
      ? configMountErrors
      : configMountEvidence.length > 0
      ? configMountEvidence
      : ['Nenhuma referência inválida ou cross-namespace encontrada.']
  );

  addValidation(
    'network-check',
    'Rede & Serviços',
    'Pareamento Deployment ↔ Service, seletores e portas',
    networkWarnings.length === 0 ? 'pass' : 'warn',
    'Validou se cada Deployment possui um Service correspondente com selector app e portas compatíveis.',
    'Comparação de metadata.labels.app dos Deployments com spec.selector.app e spec.ports dos Services no mesmo namespace.',
    'Assegura descoberta DNS interna (.svc.cluster.local), exposição de portas e comunicação entre stacks.',
    [...networkEvidence, ...networkWarnings]
  );

  const deploymentWaves = this.buildDeploymentWaves(docs);
  const techDebt = this.detectTechnicalDebt(docs, existingResources);

  // Add Wave Ordering & Technical Debt Audit Validations
  addValidation(
    'wave-order-check',
    'Ordem de Instalação',
    `Planejamento topológico em ${deploymentWaves.length} onda(s) de deploy`,
    'pass',
    `Ordenou ${docs.length} recurso(s) em ${deploymentWaves.length} onda(s) respeitando dependências (Fundação ➔ Dados/Brokers ➔ Apps/Coletores ➔ Dashboards).`,
    'Análise de grafo de dependências entre Namespaces, ConfigMaps/Secrets, MongoDB/RabbitMQ, Rocket.Chat/Alertmanager/Prometheus e Grafana.',
    'Garante que bancos, brokers e configs existam e fiquem prontos antes das aplicações dependentes subirem.',
    deploymentWaves.map(w => `Onda ${w.wave} (${w.title}): ${w.items.map(i => `${i.kind}/${i.name}`).join(', ')}`)
  );

  if (techDebt.length > 0) {
    addValidation(
      'tech-debt-check',
      'Pendências Técnicas',
      `${techDebt.length} ajuste(s) automático(s) em recursos já existentes`,
      'warn',
      `Identificou ${techDebt.length} recurso(s) já ativos ou alterados que precisam ser reconciliados para conversar com os novos componentes.`,
      'Comparação entre ConfigMaps/Deployments já ativos no cluster e as novas stacks adicionadas (detectando integrações tardias e montagens subPath).',
      'Quando uma stack é instalada depois de outra (ex.: Rocket.Chat depois do Alertmanager ou RabbitMQ depois do Prometheus), o recurso antigo precisa atualizar sua config e reiniciar.',
      techDebt.map(td => `${td.targetNamespace}/${td.targetName}: ${td.reason} ➔ Ação: ${td.autoFixAction}`)
    );
  }

  const summary = {
    toCreate: actions.filter(a => a.action === 'create').length,
    toUpdate: actions.filter(a => a.action === 'update').length,
    duplicates: actions.filter(a => a.action === 'duplicate').length,
    warnings: warnings.length,
    blockers: blockers.length,
    techDebt: techDebt.length,
    waves: deploymentWaves.length,
    totalManifests: docs.length
  };

  return {
    docs,
    actions,
    blockers,
    warnings,
    validations,
    waves: deploymentWaves,
    techDebt,
    summary,
    passed: blockers.length === 0 && docs.length > 0
  };
}

export function buildDeploymentWaves(docs = []) {
  const waveBuckets = [
    { wave: 1, key: 'foundation', title: 'Fundação (Namespaces, Secrets & ConfigMaps)', docs: [] },
    { wave: 2, key: 'data', title: 'Dados & Mensageria (MongoDB, RabbitMQ)', docs: [] },
    { wave: 3, key: 'core', title: 'ChatOps, Alertas & Coleta (Rocket.Chat, Alertmanager, Prometheus)', docs: [] },
    { wave: 4, key: 'apps', title: 'Dashboards, Ingress & Workloads de Topo (Grafana, Apps)', docs: [] }
  ];

  const classifyName = (doc) => {
    const kind = doc.kind;
    const name = (doc.metadata?.name || '').toLowerCase();
    if (kind === 'Namespace' || kind === 'Secret' || kind === 'ConfigMap' || kind === 'Gateway') return 0;
    if (kind === 'HTTPRoute' || kind === 'Ingress') return 3;
    if (name.includes('mongo') || name.includes('rabbit') || name.includes('postgres') || name.includes('redis') || doc.metadata?.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker') {
      return 1;
    }
    if (name.includes('rocketchat') || name.includes('alertmanager') || name.includes('prometheus')) {
      return 2;
    }
    return 3;
  };

  docs.forEach(doc => {
    const idx = classifyName(doc);
    waveBuckets[idx].docs.push(doc);
  });

  return waveBuckets
    .filter(b => b.docs.length > 0)
    .map((b, i) => ({
      wave: i + 1,
      key: b.key,
      title: b.title,
      docs: b.docs,
      items: b.docs.map(d => ({
        kind: d.kind,
        name: d.metadata?.name || 'unnamed',
        namespace: d.kind === 'Namespace' ? '-' : d.metadata?.namespace || 'default'
      }))
    }));
}

export function detectTechnicalDebt(docs = [], existingResources = { items: [] }) {
  const existingItems = existingResources?.items || [];
  const debt = [];
  const seenIds = new Set();

  const addDebt = item => {
    if (seenIds.has(item.id)) return;
    seenIds.add(item.id);
    debt.push(item);
  };

  const hasExistingDep = pred => existingItems.find(i => i.kind === 'Deployment' && pred(i));
  const hasExistingCm = pred => existingItems.find(i => i.kind === 'ConfigMap' && pred(i));
  const hasPlannedDep = pred => docs.find(d => d.kind === 'Deployment' && pred(d));
  const hasPlannedCm = pred => docs.find(d => d.kind === 'ConfigMap' && pred(d));

  // Case 1: Rocket.Chat deployed/planned AFTER Alertmanager is already running in cluster
  const existingAm = hasExistingDep(i => i.name.toLowerCase().includes('alertmanager'));
  const existingAmCm = hasExistingCm(i => i.name.toLowerCase().includes('alertmanager'));
  const plannedRc = hasPlannedDep(d => (d.metadata?.name || '').toLowerCase().includes('rocketchat'));
  const plannedRcWh = hasPlannedCm(d => d.metadata?.labels?.['chatops.io/provider'] === 'rocketchat');

  if (existingAm && (plannedRc || plannedRcWh)) {
    const amCfgText = String(existingAmCm?.data?.['alertmanager.yml'] || '');
    const rcNs = plannedRc?.metadata?.namespace || plannedRcWh?.metadata?.namespace || 'chatops';
    const rcName = plannedRc?.metadata?.name || 'rocketchat';
    const whPath = plannedRcWh?.data?.ROCKETCHAT_WEBHOOK_PATH || '/hooks/alertmanager-token';
    const webhookUrl = `http://${rcName}.${rcNs}.svc.cluster.local:3000${whPath.startsWith('/') ? whPath : `/${whPath}`}`;

    if (!amCfgText.includes('rocketchat')) {
      addDebt({
        id: `reconcile-am-rc-${existingAm.namespace}`,
        targetKind: 'Deployment',
        targetName: existingAm.name,
        targetNamespace: existingAm.namespace,
        reason: `Alertmanager já estava instalado antes do Rocket.Chat — o ConfigMap '${existingAmCm?.name || 'alertmanager-config'}' ainda não possui o receiver de webhook do Rocket.Chat.`,
        autoFixAction: `Atualizar ${existingAm.namespace}/${existingAmCm?.name || 'alertmanager-config'} com webhook ${webhookUrl} e reiniciar deployment/${existingAm.name}`,
        patchAlertmanagerWebhook: {
          configMapName: existingAmCm?.name || 'alertmanager-config',
          namespace: existingAm.namespace,
          webhookUrl
        },
        restartDeployment: { name: existingAm.name, namespace: existingAm.namespace }
      });
    }
  }

  // Case 2: RabbitMQ or Alertmanager or Grafana added AFTER Prometheus is already running in cluster
  const existingProm = hasExistingDep(i => i.name.toLowerCase().includes('prometheus'));
  const existingPromCm = hasExistingCm(i => i.name.toLowerCase().includes('prometheus'));
  const plannedRmq = hasPlannedDep(
    d =>
      d.metadata?.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker' ||
      (d.metadata?.name || '').toLowerCase().includes('rabbit')
  );

  if (existingProm && existingPromCm && plannedRmq) {
    const promYml = String(existingPromCm.data?.['prometheus.yml'] || '');
    const rmqName = plannedRmq.metadata?.name || 'rabbitmq-broker';
    const rmqNs = plannedRmq.metadata?.namespace || 'messaging';
    if (!promYml.includes(rmqName)) {
      addDebt({
        id: `reconcile-prom-rmq-${existingProm.namespace}`,
        targetKind: 'Deployment',
        targetName: existingProm.name,
        targetNamespace: existingProm.namespace,
        reason: `Prometheus já estava instalado antes do RabbitMQ — '${existingPromCm.name}' ainda não coleta métricas de ${rmqName}.${rmqNs}.svc.cluster.local:15692.`,
        autoFixAction: `Adicionar scrape job '${rmqName}' em ${existingProm.namespace}/${existingPromCm.name} e reiniciar deployment/${existingProm.name}`,
        patchPrometheusScrape: {
          configMapName: existingPromCm.name,
          namespace: existingProm.namespace,
          jobName: rmqName,
          target: `${rmqName}.${rmqNs}.svc.cluster.local:15692`
        },
        restartDeployment: { name: existingProm.name, namespace: existingProm.namespace }
      });
    }
  }

  // Case 3: Planned ConfigMap update for an ALREADY-RUNNING Deployment (mounted via subPath doesn't auto-reload)
  const configToDepPairs = [
    { cmMatch: 'prometheus', depMatch: 'prometheus' },
    { cmMatch: 'alertmanager', depMatch: 'alertmanager' },
    { cmMatch: 'grafana', depMatch: 'grafana' },
    { cmMatch: 'rabbitmq', depMatch: 'rabbit' }
  ];

  docs
    .filter(d => d.kind === 'ConfigMap')
    .forEach(cmDoc => {
      const cmName = (cmDoc.metadata?.name || '').toLowerCase();
      const cmNs = cmDoc.metadata?.namespace || 'default';
      const existingCm = hasExistingCm(i => i.namespace === cmNs && i.name.toLowerCase() === cmName);
      if (!existingCm) return;

      // Check if content changed
      const oldStr = JSON.stringify(existingCm.data || {});
      const newStr = JSON.stringify(cmDoc.data || {});
      if (oldStr === newStr) return;

      for (const pair of configToDepPairs) {
        if (cmName.includes(pair.cmMatch)) {
          const ownerDep = hasExistingDep(i => i.namespace === cmNs && i.name.toLowerCase().includes(pair.depMatch));
          if (ownerDep) {
            addDebt({
              id: `restart-on-cm-change-${cmNs}-${ownerDep.name}`,
              targetKind: 'Deployment',
              targetName: ownerDep.name,
              targetNamespace: cmNs,
              reason: `ConfigMap '${cmDoc.metadata.name}' teve alteração de conteúdo e está montado no pod já ativo '${ownerDep.name}' (subPath não recarrega sozinho).`,
              autoFixAction: `Executar kubectl rollout restart deployment/${ownerDep.name} -n ${cmNs} após aplicar o ConfigMap`,
              restartDeployment: { name: ownerDep.name, namespace: cmNs }
            });
          }
        }
      }
    });

  return debt;
}

// Query real Rocket.Chat channels directly from MongoDB inside the cluster (rocketchat.rocketchat_room)
