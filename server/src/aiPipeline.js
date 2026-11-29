import { exec } from 'child_process';
import { promisify } from 'util';
import yaml from 'js-yaml';
import { ChatOllama } from '@langchain/ollama';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import { StringOutputParser } from '@langchain/core/output_parsers';
import { AuditService } from './auditService.js';

const execAsync = promisify(exec);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const normalizeChannelSlug = (raw = '') =>
  String(raw)
    .trim()
    .replace(/^#+/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

const levenshteinDistance = (a = '', b = '') => {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
};

const stripThinkTags = (text = '') =>
  String(text)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

const extractJsonBlock = (text = '') => {
  const cleaned = stripThinkTags(text);
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }
  return null;
};

export class AiPipelineService {
  constructor(clusterService, auditService = null) {
    this.clusterService = clusterService;
    this.auditService = auditService;
  }

  getConfig() {
    return {
      enabled: process.env.AI_ENABLED !== 'false',
      baseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
      model: process.env.OLLAMA_MODEL || 'qwen38-davidau-iq2m',
      temperature: Number(process.env.OLLAMA_TEMPERATURE ?? 0.1),
      numCtx: Number(process.env.OLLAMA_NUM_CTX ?? 8192),
      timeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS ?? 120000)
    };
  }

  async getStatus() {
    const cfg = this.getConfig();
    if (!cfg.enabled) {
      return { ...cfg, online: false, modelAvailable: false, availableModels: [], reason: 'AI_ENABLED=false' };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${cfg.baseUrl}/api/tags`, { signal: controller.signal });
      clearTimeout(timer);

      if (!res.ok) {
        return { ...cfg, online: false, modelAvailable: false, availableModels: [], reason: `HTTP ${res.status}` };
      }

      const data = await res.json();
      const models = (data.models || []).map(m => m.name);
      const modelAvailable = models.some(
        m => m === cfg.model || m === `${cfg.model}:latest` || m.startsWith(`${cfg.model}:`)
      );

      return {
        ...cfg,
        online: true,
        modelAvailable,
        availableModels: models
      };
    } catch (err) {
      return {
        ...cfg,
        online: false,
        modelAvailable: false,
        availableModels: [],
        reason: err.message
      };
    }
  }

  createLlm() {
    const cfg = this.getConfig();
    return new ChatOllama({
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      temperature: cfg.temperature,
      numCtx: cfg.numCtx
    });
  }

  async invokeLangChain(systemPrompt, userPrompt, log) {
    const cfg = this.getConfig();
    const status = await this.getStatus();
    if (!status.online) {
      log('warn', `Ollama offline em ${cfg.baseUrl} — seguindo com validação determinística do motor.`);
      return { skipped: true, raw: '', reason: 'Ollama offline' };
    }
    if (!status.modelAvailable) {
      log('warn', `Modelo '${cfg.model}' não encontrado no Ollama (disponíveis: ${status.availableModels.join(', ')}).`);
      return { skipped: true, raw: '', reason: 'Modelo não encontrado' };
    }

    const llm = this.createLlm();
    const chain = llm.pipe(new StringOutputParser());
    const messages = [new SystemMessage(systemPrompt), new HumanMessage(userPrompt)];

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout do agente Ollama (${cfg.timeoutMs}ms)`)), cfg.timeoutMs)
    );

    const raw = await Promise.race([chain.invoke(messages), timeoutPromise]);
    return { skipped: false, raw: stripThinkTags(raw) };
  }

  // Deterministic Terraform-like plan & pre-flight validation
  analyzePlan(manifestsYaml, existingResources, nodes = []) {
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
    const existingNamespaces = new Set(existingResources?.namespaces || ['default']);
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
      'Garante que o bundle YAML está bem formado antes de ser enviado ao kubectl apply.',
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
          ? 'Já existe no cluster — será reconciliado (kubectl apply)'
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

    // Assemble remaining Audit Checks
    addValidation(
      'duplicate-check',
      'Duplicidades',
      'Unicidade de recursos, regras PromQL e entidades RabbitMQ',
      blockers.length === duplicateBlockersBefore ? 'pass' : 'fail',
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

  buildDeploymentWaves(docs = []) {
    const waveBuckets = [
      { wave: 1, key: 'foundation', title: 'Fundação (Namespaces, Secrets & ConfigMaps)', docs: [] },
      { wave: 2, key: 'data', title: 'Dados & Mensageria (MongoDB, RabbitMQ)', docs: [] },
      { wave: 3, key: 'core', title: 'ChatOps, Alertas & Coleta (Rocket.Chat, Alertmanager, Prometheus)', docs: [] },
      { wave: 4, key: 'apps', title: 'Dashboards, Ingress & Workloads de Topo (Grafana, Apps)', docs: [] }
    ];

    const classifyName = (doc) => {
      const kind = doc.kind;
      const name = (doc.metadata?.name || '').toLowerCase();
      if (kind === 'Namespace' || kind === 'Secret' || kind === 'ConfigMap') return 0;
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

  detectTechnicalDebt(docs = [], existingResources = { items: [] }) {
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
  async getRocketChatChannels(clusterName, existingResources = { items: [] }) {
    const channelSet = new Set(['general']);
    const existingItems = existingResources?.items || [];

    // Include channel declared in existing rocketchat-webhook ConfigMaps
    existingItems
      .filter(i => i.kind === 'ConfigMap' && i.labels?.['chatops.io/provider'] === 'rocketchat')
      .forEach(cm => {
        const ch = normalizeChannelSlug(cm.data?.ROCKETCHAT_CHANNEL || '');
        if (ch) channelSet.add(ch);
      });

    const mongoDep = existingItems.find(
      i => i.kind === 'Deployment' && i.name.toLowerCase().includes('mongo')
    );

    let queriedMongo = false;
    if (clusterName && mongoDep) {
      try {
        const context = `kind-${clusterName}`;
        const { stdout } = await execAsync(
          `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- mongosh rocketchat --quiet --eval 'JSON.stringify(db.rocketchat_room.find({t:{$in:["c","p"]}}, {name:1, fname:1, _id:0}).toArray())'`,
          { timeout: 10000 }
        );
        const lines = stdout.trim().split('\n').filter(Boolean);
        const rooms = JSON.parse(lines[lines.length - 1] || '[]');
        rooms.forEach(r => {
          const slug = normalizeChannelSlug(r.name || r.fname || '');
          if (slug) channelSet.add(slug);
        });
        queriedMongo = true;
      } catch {
        // MongoDB may still be booting
      }
    }

    return {
      channels: Array.from(channelSet),
      queriedMongo,
      mongoNamespace: mongoDep?.namespace || 'chatops',
      mongoDeployment: mongoDep?.name || 'mongodb'
    };
  }

  // Analyze every Rocket.Chat channel requested by Prometheus alert rules: exact match vs TYPO vs MISSING
  analyzeRocketChatChannels(nodes = [], docs = [], existingChannels = []) {
    const existingList = existingChannels.map(normalizeChannelSlug).filter(Boolean);
    const existingSet = new Set(existingList);

    // Collect requested channels from visual nodes & compiled YAML rules
    const requestedMap = new Map();
    const recordRequest = (rawChannel, alertName, groupName, nodeId) => {
      const slug = normalizeChannelSlug(rawChannel);
      if (!slug) return;
      if (!requestedMap.has(slug)) {
        requestedMap.set(slug, {
          slug,
          display: `#${slug}`,
          raw: rawChannel,
          alerts: [],
          nodeIds: new Set()
        });
      }
      const entry = requestedMap.get(slug);
      entry.alerts.push(`${groupName}/${alertName}`);
      if (nodeId) entry.nodeIds.add(nodeId);
    };

    (nodes || [])
      .filter(n => n.data?.type === 'prometheusrule')
      .forEach(n => {
        const groups = Array.isArray(n.data.ruleGroups) && n.data.ruleGroups.length > 0
          ? n.data.ruleGroups
          : n.data.ruleName
          ? [{ name: n.data.ruleGroup || 'default', rules: [{ alert: n.data.ruleName, channel: n.data.channel }] }]
          : [];
        groups.forEach(g => {
          (g.rules || []).forEach(r => {
            if (r.channel) recordRequest(r.channel, r.alert || r.alertName || 'Alert', g.name || 'default', n.id);
          });
        });
      });

    // Also parse compiled PrometheusRule ConfigMaps when nodes weren't supplied
    if (requestedMap.size === 0) {
      (docs || [])
        .filter(d => d.kind === 'ConfigMap' && d.metadata?.labels?.['prometheus.io/rule-type'] === 'alerting')
        .forEach(cm => {
          Object.values(cm.data || {}).forEach(rawYml => {
            try {
              const parsed = yaml.load(String(rawYml));
              (parsed?.groups || []).forEach(g => {
                (g.rules || []).forEach(r => {
                  if (r.labels?.channel) {
                    recordRequest(r.labels.channel, r.alert || 'Alert', g.name || 'default', null);
                  }
                });
              });
            } catch {}
          });
        });
    }

    const findings = [];
    const typoFixes = [];
    const channelsToCreate = [];

    requestedMap.forEach(req => {
      if (existingSet.has(req.slug)) {
        findings.push({
          status: 'exists',
          requested: req.display,
          slug: req.slug,
          alerts: req.alerts,
          nodeIds: Array.from(req.nodeIds),
          message: `Canal '${req.display}' já existe no Rocket.Chat.`
        });
        return;
      }

      // Fuzzy Typo Detection via Levenshtein distance against all existing channels
      let bestMatch = null;
      let bestDist = Infinity;
      let bestSim = 0;

      existingList.forEach(ex => {
        const dist = levenshteinDistance(req.slug, ex);
        const maxLen = Math.max(req.slug.length, ex.length) || 1;
        const sim = 1 - dist / maxLen;
        if (dist < bestDist) {
          bestDist = dist;
          bestMatch = ex;
          bestSim = sim;
        }
      });

      if (bestMatch && (bestDist <= 2 || bestSim >= 0.78)) {
        const fix = {
          from: req.display,
          fromSlug: req.slug,
          to: `#${bestMatch}`,
          toSlug: bestMatch,
          distance: bestDist,
          similarityPct: Math.round(bestSim * 100),
          alerts: req.alerts,
          nodeIds: Array.from(req.nodeIds)
        };
        typoFixes.push(fix);
        findings.push({
          status: 'typo',
          requested: req.display,
          slug: req.slug,
          suggestedExisting: `#${bestMatch}`,
          suggestedSlug: bestMatch,
          distance: bestDist,
          similarityPct: fix.similarityPct,
          alerts: req.alerts,
          nodeIds: Array.from(req.nodeIds),
          resolution: 'REMAP_TO_EXISTING',
          message: `Possível erro de digitação: '${req.display}' não existe, mas '#${bestMatch}' já existe no Rocket.Chat (similaridade ${fix.similarityPct}%, distância=${bestDist}). A IA ajustará o roteamento para '#${bestMatch}'.`
        });
      } else {
        channelsToCreate.push({
          channel: req.display,
          slug: req.slug,
          alerts: req.alerts,
          nodeIds: Array.from(req.nodeIds)
        });
        findings.push({
          status: 'missing',
          requested: req.display,
          slug: req.slug,
          alerts: req.alerts,
          nodeIds: Array.from(req.nodeIds),
          resolution: 'AUTO_CREATE_CHANNEL_AND_WEBHOOK',
          message: `Canal '${req.display}' ainda não existe no Rocket.Chat — a IA criará o canal e seu Incoming Webhook automaticamente na implantação.`
        });
      }
    });

    return {
      existingChannels: existingList.map(c => `#${c}`),
      findings,
      typoFixes,
      channelsToCreate,
      hasIssues: typoFixes.length > 0 || channelsToCreate.length > 0
    };
  }

  // Rewrite typo channels directly inside planned ConfigMaps (PrometheusRule + Alertmanager) before applying
  applyChannelTypoRemapsToDocs(docs = [], typoFixes = []) {
    if (!typoFixes || typoFixes.length === 0) return docs;

    return docs.map(doc => {
      if (doc.kind !== 'ConfigMap' || !doc.data) return doc;
      const isAlertRule = doc.metadata?.labels?.['prometheus.io/rule-type'] === 'alerting';
      const isAmConfig = (doc.metadata?.name || '').toLowerCase().includes('alertmanager');
      if (!isAlertRule && !isAmConfig) return doc;

      const updatedData = {};
      Object.entries(doc.data).forEach(([k, v]) => {
        let text = String(v);
        typoFixes.forEach(fix => {
          text = text.split(fix.from).join(fix.to);
          text = text.split(`rocketchat-${fix.fromSlug}`).join(`rocketchat-${fix.toSlug}`);
          text = text.split(`rc-${fix.fromSlug}`).join(`rc-${fix.toSlug}`);
          text = text.split(`token-${fix.fromSlug}`).join(`token-${fix.toSlug}`);
        });
        updatedData[k] = text;
      });
      return { ...doc, data: updatedData };
    });
  }

  // Provision missing Rocket.Chat channels & Incoming Webhooks directly in Rocket.Chat's MongoDB
  async reconcileRocketChatChannels(clusterName, channelPlan, log) {
    if (!channelPlan) return;
    const context = `kind-${clusterName}`;
    const resources = await this.clusterService.getClusterResources(clusterName, 'all');
    const mongoDep = (resources.items || []).find(
      i => i.kind === 'Deployment' && i.name.toLowerCase().includes('mongo')
    );

    if (!mongoDep) {
      log('warn', '[Canais Rocket.Chat] MongoDB não encontrado no cluster para provisionamento automático de canais.');
      return;
    }

    // Provision both genuinely new channels AND ensure webhooks exist for every used channel (including typo-remapped existing ones)
    const allTargetSlugs = new Set([
      ...(channelPlan.channelsToCreate || []).map(c => c.slug),
      ...(channelPlan.typoFixes || []).map(f => f.toSlug),
      ...(channelPlan.findings || []).filter(f => f.status === 'exists').map(f => f.slug)
    ]);

    if (allTargetSlugs.size === 0) return;

    log(
      'info',
      `[Canais Rocket.Chat] Provisionando/validando ${allTargetSlugs.size} canal(is) e Incoming Webhook(s) no Rocket.Chat (MongoDB ${mongoDep.namespace}/${mongoDep.name})...`
    );

    for (const slug of allTargetSlugs) {
      try {
        const jsScript = `
          const slug = ${JSON.stringify(slug)};
          const now = new Date();
          const existingRoom = db.rocketchat_room.findOne({ name: slug });
          let roomAction = 'exists';
          if (!existingRoom) {
            db.rocketchat_room.insertOne({
              _id: 'sandbox-ch-' + slug,
              name: slug,
              fname: slug,
              t: 'c',
              msgs: 0,
              usersCount: 1,
              u: { _id: 'rocket.cat', username: 'rocket.cat' },
              ts: now,
              ro: false,
              default: false,
              sysMes: true,
              _updatedAt: now
            });
            roomAction = 'created';
          }
          const hookId = 'rc-' + slug;
          const hookToken = 'token-' + slug;
          const existingHook = db.rocketchat_integrations.findOne({ _id: hookId });
          let hookAction = 'exists';
          if (!existingHook) {
            db.rocketchat_integrations.insertOne({
              _id: hookId,
              type: 'webhook-incoming',
              name: 'Alertmanager (#' + slug + ')',
              enabled: true,
              username: 'rocket.cat',
              channel: ['#' + slug],
              alias: 'Alertmanager Bot',
              token: hookToken,
              scriptEnabled: false,
              _createdAt: now,
              _updatedAt: now
            });
            hookAction = 'created';
          }
          print('__JSON__:' + JSON.stringify({ slug, roomAction, hookAction, hookPath: '/hooks/' + hookId + '/' + hookToken }));
        `;

        const b64 = Buffer.from(jsScript, 'utf-8').toString('base64');
        const tmpFile = `/tmp/rc_prov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.js`;
        const { stdout } = await execAsync(
          `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- sh -c 'echo "${b64}" | base64 -d > ${tmpFile} && mongosh rocketchat --quiet --file ${tmpFile}; rc=$?; rm -f ${tmpFile}; exit $rc'`
        );
        const markerLine = stdout.split('\n').find(l => l.includes('__JSON__:'));
        const jsonStr = markerLine ? markerLine.slice(markerLine.indexOf('__JSON__:') + 9).trim() : '{}';
        const resObj = JSON.parse(jsonStr);
        log(
          'success',
          `  ✓ Canal '#${slug}' (${resObj.roomAction}) + Incoming Webhook '${resObj.hookPath}' (${resObj.hookAction}) prontos no Rocket.Chat.`
        );
      } catch (err) {
        log('error', `  ✗ Falha ao provisionar canal '#${slug}' no Rocket.Chat: ${err.message}`);
      }
    }
  }

  async reconcileTechnicalDebt(clusterName, techDebt = [], log) {
    const context = `kind-${clusterName}`;
    const restarted = new Set();

    for (const td of techDebt) {
      log('warn', `[Pendência Técnica] Resolvendo ajuste em ${td.targetNamespace}/${td.targetName}: ${td.autoFixAction}`);

      try {
        // Patch existing Alertmanager ConfigMap to include Rocket.Chat webhook
        if (td.patchAlertmanagerWebhook) {
          const { configMapName, namespace, webhookUrl } = td.patchAlertmanagerWebhook;
          const newAmYml = yaml.dump(
            {
              global: { resolve_timeout: '5m' },
              route: {
                group_by: ['alertname', 'severity'],
                group_wait: '15s',
                group_interval: '2m',
                repeat_interval: '1h',
                receiver: 'rocketchat-notifications'
              },
              receivers: [
                {
                  name: 'rocketchat-notifications',
                  webhook_configs: [{ url: webhookUrl, send_resolved: true }]
                }
              ]
            },
            { indent: 2 }
          );
          const cmManifest = yaml.dump(
            {
              apiVersion: 'v1',
              kind: 'ConfigMap',
              metadata: { name: configMapName, namespace },
              data: { 'alertmanager.yml': newAmYml }
            },
            { indent: 2 }
          );
          await this.clusterService.deployManifests(clusterName, cmManifest);
          log('success', `  ✓ ConfigMap ${namespace}/${configMapName} atualizado com webhook do Rocket.Chat.`);
        }

        // Patch existing Prometheus ConfigMap to add RabbitMQ scrape job
        if (td.patchPrometheusScrape) {
          const { configMapName, namespace, jobName, target } = td.patchPrometheusScrape;
          const { stdout } = await execAsync(
            `kubectl get configmap ${configMapName} -n ${namespace} --context ${context} -o json`
          );
          const cmObj = JSON.parse(stdout);
          const currentYml = yaml.load(cmObj.data?.['prometheus.yml'] || '') || {};
          currentYml.scrape_configs = currentYml.scrape_configs || [];
          if (!currentYml.scrape_configs.some(s => s.job_name === jobName)) {
            currentYml.scrape_configs.push({
              job_name: jobName,
              static_configs: [{ targets: [target] }]
            });
          }
          const updatedCm = yaml.dump(
            {
              apiVersion: 'v1',
              kind: 'ConfigMap',
              metadata: { name: configMapName, namespace },
              data: {
                ...(cmObj.data || {}),
                'prometheus.yml': yaml.dump(currentYml, { indent: 2 })
              }
            },
            { indent: 2 }
          );
          await this.clusterService.deployManifests(clusterName, updatedCm);
          log('success', `  ✓ ConfigMap ${namespace}/${configMapName} atualizado com target '${target}'.`);
        }

        // Restart Deployment so mounted ConfigMap changes take effect
        if (td.restartDeployment) {
          const rk = `${td.restartDeployment.namespace}/${td.restartDeployment.name}`;
          if (!restarted.has(rk)) {
            restarted.add(rk);
            await execAsync(
              `kubectl rollout restart deployment/${td.restartDeployment.name} -n ${td.restartDeployment.namespace} --context ${context}`
            );
            log('success', `  ✓ Rollout restart acionado em deployment/${td.restartDeployment.name} (${td.restartDeployment.namespace}).`);
          }
        }
      } catch (err) {
        log('error', `  ✗ Falha ao reconciliar pendência técnica (${td.id}): ${err.message}`);
      }
    }
  }

  // Real-time Card Advisor: computes integrations, technical debt, and recommendations per card (+ optional Ollama enrichment)
  async adviseTopology({ cluster, nodes = [], edges = [], triggerNodeId = null, useLlm = false }) {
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

    // Deployments without matching Service
    deployments.forEach(dep => {
      const depNs = dep.data?.namespace || 'default';
      const depName = (dep.data?.name || '').toLowerCase();
      const hasSvc = services.some(
        s => (s.data?.namespace || 'default') === depNs && ((s.data?.name || '').toLowerCase().includes(depName) || isConnected(dep.id, s.id))
      );
      if (!hasSvc) {
        addAdvice(dep.id, {
          kind: 'recommendation',
          severity: 'warn',
          title: 'Service não encontrado',
          detail: `O Deployment '${dep.data.name}' não possui um Service conectado para expor sua porta (${dep.data.port || 80}).`,
          source: 'motor'
        });
      }
    });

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

    // 2. Optional LangChain + Ollama Deep Integration & Adjustment Evaluation
    let aiSummary = null;
    if (useLlm && nodes.length > 0) {
      try {
        const systemPrompt =
          'Você é um arquiteto SRE Kubernetes embarcado no K8s Visual Sandbox. Analise os cards no canvas e os recursos já ativos no cluster. Retorne SOMENTE JSON válido em português no formato: {"summary": "resumo curto em 1-2 frases", "installOrder": ["ordem recomendada dos serviços"], "cardAdvisories": [{"nodeName": "nome exato do card", "kind": "integration"|"tech-debt"|"recommendation", "severity": "info"|"warn", "title": "título curto (max 45 chars)", "detail": "explicação técnica concisa de como integrar ou ajustar"}]}. Gere de 2 a 5 conselhos práticos focando em integrações entre os cards presentes e ajustes em recursos já existentes.';

        const payload = {
          cluster: targetCluster || 'sandbox',
          triggerNode: triggerNodeId ? nodes.find(n => n.id === triggerNodeId)?.data?.name : null,
          canvasNodes: nodes
            .filter(n => n.data?.type !== 'control-plane' && n.data?.type !== 'worker-nodes')
            .map(n => ({
              name: n.data?.name,
              type: n.data?.type,
              namespace: n.data?.namespace || 'default'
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
                addAdvice(matchedNode.id, {
                  kind: adv.kind || 'recommendation',
                  severity: adv.severity || 'info',
                  title: adv.title,
                  detail: adv.detail || '',
                  source: 'ollama'
                });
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

  // Real-time streaming Card Advisor with live stages, detailed O quê/Como/Por quê/Para quê logs, and live Ollama token stream
  async adviseTopologyStream({ cluster, nodes = [], edges = [], triggerNodeId = null, useLlm = true }, emit) {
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

    // STEP 3: Deterministic Motor Audit
    setStep('motor-audit', 'running', 'Calculando integrações possíveis e pendências técnicas...');
    log('info', '[Etapa 3/5 — Auditoria Determinística de Integrações & Pendências]');
    log('info', '   • O quê: Verificação de dependências obrigatórias (ex.: Rocket.Chat ➔ MongoDB), Services ausentes, scraping RabbitMQ ➔ Prometheus e webhooks Alertmanager ➔ Rocket.Chat.');
    log('info', '   • Como:  Cruzamento entre os cards do canvas e os ConfigMaps/Deployments já rodando no cluster.');
    log('info', '   • Para quê: Antecipar erros de ordem de instalação e marcar pendências técnicas antes do deploy.');

    const motorResult = await this.adviseTopology({
      cluster: targetCluster,
      nodes,
      edges,
      triggerNodeId,
      useLlm: false
    });
    const advisoriesByNode = { ...(motorResult.advisoriesByNode || {}) };

    const motorCount = Object.values(advisoriesByNode).reduce((acc, list) => acc + list.length, 0);
    Object.entries(advisoriesByNode).forEach(([nodeId, list]) => {
      const cardName = nodes.find(n => n.id === nodeId)?.data?.name || nodeId;
      list.forEach(adv => {
        const lvl = adv.severity === 'error' ? 'error' : adv.kind === 'tech-debt' || adv.severity === 'warn' ? 'warn' : 'info';
        log(lvl, `   ↳ [${cardName}] (${adv.kind.toUpperCase()}) ${adv.title}: ${adv.detail}`);
      });
    });

    emit({ type: 'advisories', advisoriesByNode });
    setStep('motor-audit', 'passed', `${motorCount} achado(s) do motor`);
    log('success', `   ✓ Conclusão Etapa 3: motor determinístico identificou ${motorCount} ponto(s) nos cards.`);

    // STEP 4: Live Streaming LangChain + Ollama Agent
    let aiSummary = null;
    if (useLlm && workloadNodes.length > 0) {
      setStep('ollama-agent', 'running', `Conectando ao Ollama (${cfg.model})...`);
      log('info', `[Etapa 4/5 — Agente Especialista IA (${cfg.model})]`);
      log('info', `   • O quê: Avaliação arquitetural de integrações cross-stack, ordem de deploy e melhorias por card.`);
      log('info', `   • Como:  Streaming via LangChain ChatOllama em ${cfg.baseUrl} (temp=${cfg.temperature}, ctx=${cfg.numCtx}).`);
      log('info', '   • Para quê: Enriquecer cada card com recomendações contextuais de SRE além das regras fixas.');

      const status = await this.getStatus();
      if (!status.online || !status.modelAvailable) {
        setStep('ollama-agent', 'skipped', 'Ollama indisponível — usando motor');
        log('warn', `   ⚠ Ollama indisponível (${status.reason || 'modelo não encontrado'}). Mantendo resultado do motor.`);
      } else {
        const startedAt = Date.now();
        try {
          const systemPrompt =
            'Você é um arquiteto SRE Kubernetes embarcado no K8s Visual Sandbox. Analise os cards no canvas e os recursos já ativos no cluster. Retorne SOMENTE JSON válido em português no formato: {"summary": "parecer arquitetural claro em 2 a 3 frases", "installOrder": ["ordem recomendada dos serviços"], "reasoning": ["passo 1 do que avaliou e por quê", "passo 2", "passo 3"], "cardAdvisories": [{"nodeName": "nome exato do card", "kind": "integration"|"tech-debt"|"recommendation", "severity": "info"|"warn", "title": "título curto", "detail": "explicação técnica detalhada de como integrar/ajustar e por quê"}]}. Gere de 2 a 5 itens em cardAdvisories.';

          const payload = {
            cluster: targetCluster || 'sandbox',
            triggerNode: triggerNodeId ? nodes.find(n => n.id === triggerNodeId)?.data?.name : null,
            canvasNodes: workloadNodes.map(n => ({
              name: n.data?.name,
              type: n.data?.type,
              namespace: n.data?.namespace || 'default'
            })),
            existingClusterDeployments: existingDeps.map(d => `${d.namespace}/${d.name}`),
            motorFindings: Object.entries(advisoriesByNode).map(([nid, list]) => ({
              card: nodes.find(n => n.id === nid)?.data?.name || nid,
              items: list.map(a => `${a.kind}: ${a.title}`)
            }))
          };

          const llm = this.createLlm();
          const messages = [new SystemMessage(systemPrompt), new HumanMessage(JSON.stringify(payload, null, 2))];

          log('ai', `   ⏳ Tentativa 1/1: enviando topologia (${workloadNodes.length} cards) para ${cfg.model} em streaming...`);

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
              const elapsedSec = ((now - startedAt) / 1000).toFixed(1);
              setStep('ollama-agent', 'running', `Gerando análise (${chunkCount} tokens • ${elapsedSec}s)...`);
              emit({
                type: 'ai_stream',
                tokens: chunkCount,
                elapsedSec: Number(elapsedSec),
                preview: fullRaw.slice(-420)
              });
            }
          }

          const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
          log('ai', `   ✓ Stream concluído pelo ${cfg.model}: ${chunkCount} tokens recebidos em ${totalSec}s.`);

          const parsed = extractJsonBlock(fullRaw);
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
                  advisoriesByNode[matchedNode.id].push({
                    kind: adv.kind || 'recommendation',
                    severity: adv.severity || 'info',
                    title: adv.title,
                    detail: adv.detail || '',
                    source: 'ollama'
                  });
                  addedCards++;
                  log('ai', `   ↳ [Card ${matchedNode.data.name}] ${adv.title} — ${adv.detail}`);
                }
              }
            });

            setStep('ollama-agent', 'passed', `${chunkCount} tokens em ${totalSec}s • +${addedCards} conselho(s)`);
          } else {
            aiSummary = {
              summary: stripThinkTags(fullRaw).slice(0, 600),
              installOrder: [],
              reasoning: []
            };
            log('warn', '   ⚠ Resposta da IA veio em texto livre (fora do JSON); exibindo resumo direto.');
            setStep('ollama-agent', 'passed', `Concluído em ${totalSec}s (texto livre)`);
          }
        } catch (err) {
          setStep('ollama-agent', 'failed', err.message);
          log('error', `   ✗ Erro ao consultar Ollama (${cfg.model}): ${err.message}`);
        }
      }
    } else {
      setStep('ollama-agent', 'skipped', 'Análise apenas determinística');
    }

    // STEP 5: Final Conclusions & In-Cluster Audit Persistence
    setStep('conclusions', 'running', 'Consolidando relatório e gravando auditoria no cluster...');
    const finalTotal = Object.values(advisoriesByNode).reduce((acc, list) => acc + list.length, 0);
    const affectedCards = Object.keys(advisoriesByNode).filter(k => (advisoriesByNode[k] || []).length > 0).length;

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
          aiDecisions: { advisorSummary: aiSummary },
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
      aiSummary,
      audit: auditMeta,
      model: cfg.model,
      updatedAt: new Date().toISOString()
    });
  }

  async runWithRetry(label, fn, { maxAttempts = 6, delayMs = 4000, backoffStepMs = 2000, log }) {
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const result = await fn(attempt);
        if (attempt > 1) {
          log('success', `  ✓ [${label}] Passou na tentativa ${attempt}/${maxAttempts}!`);
        }
        return result;
      } catch (err) {
        lastError = err;
        const shortErr = String(err.message || err).split('\n').slice(0, 2).join(' ').slice(0, 160);
        if (attempt < maxAttempts) {
          const waitMs = delayMs + (attempt - 1) * backoffStepMs;
          log(
            'warn',
            `  ⏳ [${label}] Tentativa ${attempt}/${maxAttempts} ainda não pronta (${shortErr}) — aguardando ${Math.round(waitMs / 1000)}s para tentar novamente...`
          );
          await sleep(waitMs);
        } else {
          log('error', `  ✗ [${label}] Falhou após ${maxAttempts} tentativas: ${shortErr}`);
        }
      }
    }
    throw lastError;
  }

  // Run live integration tests against all deployed stacks in the cluster (with retry & backoff for cold starts)
  async runIntegrationTests(clusterName, log, { nodes = [], edges = [] } = {}) {
    const context = `kind-${clusterName}`;
    const checks = [];

    const resources = await this.clusterService.getClusterResources(clusterName, 'all');
    const deployments = (resources.items || []).filter(i => i.kind === 'Deployment');

    const findDep = predicate => deployments.find(predicate);

    const promDep = findDep(d => d.name.toLowerCase().includes('prometheus'));
    const amDep = findDep(d => d.name.toLowerCase().includes('alertmanager'));
    const grafDep = findDep(d => d.name.toLowerCase().includes('grafana'));
    const mongoDep = findDep(d => d.name.toLowerCase().includes('mongo'));
    const rcDep = findDep(d => d.name.toLowerCase().includes('rocketchat'));
    const rmqDep = findDep(
      d =>
        d.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker' ||
        d.name.toLowerCase().includes('rabbit')
    );

    if (deployments.length === 0) {
      checks.push({
        id: 'cluster-empty',
        component: 'Cluster',
        name: 'Workloads implantados',
        passed: false,
        details: 'Nenhum Deployment encontrado no cluster para validar.'
      });
      return checks;
    }

    // 1. MongoDB ReplicaSet Test FIRST (Rocket.Chat depends on MongoDB PRIMARY)
    if (mongoDep) {
      log('info', `Testando MongoDB ReplicaSet (${mongoDep.namespace}/${mongoDep.name})...`);
      try {
        const rsInfo = await this.runWithRetry(
          'MongoDB ReplicaSet',
          async () => {
            const { stdout } = await execAsync(
              `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- mongosh --quiet --eval 'JSON.stringify({set: rs.status().set, state: rs.status().myState, stateStr: rs.status().members[0].stateStr})'`
            );
            const parsed = JSON.parse(stdout.trim());
            if (parsed.state !== 1 && parsed.stateStr !== 'PRIMARY') {
              throw new Error(`ReplicaSet ainda em estado ${parsed.stateStr} (aguardando PRIMARY)`);
            }
            return parsed;
          },
          { maxAttempts: 8, delayMs: 4000, backoffStepMs: 2000, log }
        );

        checks.push({
          id: 'mongodb-rs',
          component: 'MongoDB',
          name: 'ReplicaSet (rs0) PRIMARY',
          passed: true,
          details: `ReplicaSet '${rsInfo.set}' em estado ${rsInfo.stateStr} (state=${rsInfo.state}).`
        });
        log('success', `MongoDB OK: ReplicaSet ${rsInfo.set} = ${rsInfo.stateStr}.`);
      } catch (err) {
        checks.push({
          id: 'mongodb-rs',
          component: 'MongoDB',
          name: 'ReplicaSet MongoDB',
          passed: false,
          details: err.message
        });
      }
    }

    // 2. Rocket.Chat Test (cold start + DB migrations can take 30-90s on a fresh cluster)
    if (rcDep) {
      log('info', `Testando Rocket.Chat (${rcDep.namespace}/${rcDep.name})...`);
      try {
        const rcInfo = await this.runWithRetry(
          'Rocket.Chat HTTP',
          async () => {
            const { stdout } = await execAsync(
              `kubectl exec deployment/${rcDep.name} -n ${rcDep.namespace} --context ${context} -- node -e "require('http').get('http://127.0.0.1:3000/api/info', r => { let d=''; r.on('data', c => d+=c); r.on('end', () => console.log(d)); }).on('error', e => { console.error(e); process.exit(1); })"`
            );
            const parsed = JSON.parse(stdout.trim());
            if (!parsed.success) {
              throw new Error('Rocket.Chat ainda inicializando (success != true)');
            }
            return parsed;
          },
          { maxAttempts: 12, delayMs: 5000, backoffStepMs: 3000, log }
        );

        checks.push({
          id: 'rocketchat-health',
          component: 'Rocket.Chat',
          name: 'Servidor ChatOps HTTP',
          passed: true,
          details: `Rocket.Chat v${rcInfo.version} online e conectado ao MongoDB.`
        });
        log('success', `Rocket.Chat OK: v${rcInfo.version}.`);
      } catch (err) {
        checks.push({
          id: 'rocketchat-health',
          component: 'Rocket.Chat',
          name: 'Servidor ChatOps HTTP',
          passed: false,
          details: err.message
        });
      }
    }

    // 3. RabbitMQ Topology + Live Publish & Consume Message Test (before Prometheus scrapes :15692)
    if (rmqDep) {
      log('info', `Testando RabbitMQ (${rmqDep.namespace}/${rmqDep.name}): topologia + envio e leitura real de mensagem...`);
      try {
        let vhost = '/orders';
        let exchange = 'orders.events';
        let queue = 'orders.created';
        let routingKey = 'orders.created.ai-test';
        let adminUser = 'admin';
        let adminPass = 'admin123';

        const defCm = (resources.items || []).find(
          i => i.kind === 'ConfigMap' && i.namespace === rmqDep.namespace && i.labels?.['rabbitmq.io/definitions'] === 'true'
        );
        if (defCm?.data?.['definitions.json']) {
          try {
            const defs = JSON.parse(defCm.data['definitions.json']);
            if (defs.bindings?.length > 0) {
              const b = defs.bindings[0];
              vhost = b.vhost || '/';
              exchange = b.source || '';
              queue = b.destination || '';
              routingKey = (b.routing_key || 'test').replace(/#/g, 'ai-test').replace(/\*/g, 'test');
            } else if (defs.queues?.length > 0) {
              vhost = defs.queues[0].vhost || '/';
              queue = defs.queues[0].name;
              exchange = '';
              routingKey = queue;
            }
          } catch {}
        }

        const encodedVhost = encodeURIComponent(vhost);
        const encodedExchange = encodeURIComponent(exchange || 'amq.default');
        const encodedQueue = encodeURIComponent(queue);

        const rmqResult = await this.runWithRetry(
          'RabbitMQ E2E',
          async () => {
            const testPayload = `ai-pipeline-check-${Date.now()}`;
            const cmd = `kubectl exec deployment/${rmqDep.name} -n ${rmqDep.namespace} --context ${context} -- sh -c 'AUTH="Basic $(printf "${adminUser}:${adminPass}" | base64)" && wget -qO- --header="Content-Type: application/json" --header="Authorization: $AUTH" --post-data="{\\"properties\\":{},\\"routing_key\\":\\"${routingKey}\\",\\"payload\\":\\"${testPayload}\\",\\"payload_encoding\\":\\"string\\"}" "http://127.0.0.1:15672/api/exchanges/${encodedVhost}/${encodedExchange}/publish" && echo "___SPLIT___" && wget -qO- --header="Content-Type: application/json" --header="Authorization: $AUTH" --post-data="{\\"count\\":5,\\"ackmode\\":\\"ack_requeue_false\\",\\"encoding\\":\\"auto\\"}" "http://127.0.0.1:15672/api/queues/${encodedVhost}/${encodedQueue}/get"'`;
            const { stdout } = await execAsync(cmd);
            const [pubRaw, getRaw] = stdout.split('___SPLIT___');
            const pubRes = JSON.parse(pubRaw || '{}');
            const msgs = JSON.parse(getRaw || '[]');
            const foundMsg = msgs.some(m => m.payload === testPayload);
            if (!pubRes.routed || !foundMsg) {
              throw new Error(`routed=${pubRes.routed}, recebida=${foundMsg}`);
            }
            return { testPayload, pubRes, foundMsg };
          },
          { maxAttempts: 8, delayMs: 4000, backoffStepMs: 2000, log }
        );

        checks.push({
          id: 'rabbitmq-e2e',
          component: 'RabbitMQ',
          name: `Teste E2E de Mensagem (${exchange || 'default'} ➔ ${queue})`,
          passed: true,
          details: `Mensagem '${rmqResult.testPayload}' roteada com sucesso (vhost '${vhost}', routing_key '${routingKey}') e consumida da fila '${queue}'.`
        });

        const metricCount = await this.runWithRetry(
          'RabbitMQ Métricas',
          async () => {
            const { stdout: metricsOut } = await execAsync(
              `kubectl exec deployment/${rmqDep.name} -n ${rmqDep.namespace} --context ${context} -- sh -c 'wget -qO- http://127.0.0.1:15692/metrics | grep -c "^rabbitmq_"'`
            );
            const cnt = parseInt(metricsOut.trim(), 10) || 0;
            if (cnt <= 0) throw new Error('Nenhuma métrica rabbitmq_* disponível ainda');
            return cnt;
          },
          { maxAttempts: 5, delayMs: 3000, backoffStepMs: 2000, log }
        );

        checks.push({
          id: 'rabbitmq-metrics',
          component: 'RabbitMQ ➔ Prometheus',
          name: 'Endpoint de Métricas (:15692/metrics)',
          passed: metricCount > 0,
          details: `${metricCount} métricas rabbitmq_* expostas para scraping pelo Prometheus.`
        });

        log('success', `RabbitMQ E2E OK: mensagem roteada e lida da fila '${queue}' (${metricCount} métricas expostas).`);
      } catch (err) {
        checks.push({
          id: 'rabbitmq-e2e',
          component: 'RabbitMQ',
          name: 'Teste E2E RabbitMQ',
          passed: false,
          details: err.message
        });
      }
    }

    // 4. Alertmanager Tests (+ Rocket.Chat connectivity if present)
    if (amDep) {
      log('info', `Testando Alertmanager (${amDep.namespace}/${amDep.name})...`);
      try {
        const amResult = await this.runWithRetry(
          'Alertmanager API',
          async () => {
            const rcProbe = rcDep
              ? ` && echo "___SPLIT___" && wget -qO- http://${rcDep.name}.${rcDep.namespace}.svc.cluster.local:3000/api/info`
              : '';
            const { stdout } = await execAsync(
              `kubectl exec deployment/${amDep.name} -n ${amDep.namespace} --context ${context} -- sh -c 'wget -qO- http://127.0.0.1:9093/api/v2/status${rcProbe}'`
            );
            const parts = stdout.split('___SPLIT___');
            const statusData = JSON.parse(parts[0] || '{}');
            if (statusData?.cluster?.status !== 'ready') {
              throw new Error(`Alertmanager ainda não ready (${statusData?.cluster?.status})`);
            }
            const rcInfo = rcDep ? JSON.parse(parts[1] || '{}') : null;
            if (rcDep && !rcInfo?.success) {
              throw new Error('Rocket.Chat ainda não respondeu ao Alertmanager');
            }
            return { statusData, rcInfo };
          },
          { maxAttempts: 6, delayMs: 3000, backoffStepMs: 2000, log }
        );

        const hasRcReceiver = String(amResult.statusData?.config?.original || '').includes('rocketchat');
        checks.push({
          id: 'alertmanager-health',
          component: 'Alertmanager',
          name: 'Status & Configuração de Rotas',
          passed: true,
          details: `Alertmanager ready${hasRcReceiver ? ' com receiver Rocket.Chat configurado' : ''}.`
        });

        if (rcDep && amResult.rcInfo) {
          checks.push({
            id: 'am-rocketchat-link',
            component: 'Alertmanager ➔ Rocket.Chat',
            name: 'Conectividade HTTP Alertmanager -> Rocket.Chat',
            passed: Boolean(amResult.rcInfo.success),
            details: `Alertmanager alcançou Rocket.Chat v${amResult.rcInfo.version} em ${rcDep.name}.${rcDep.namespace}.svc.cluster.local:3000.`
          });
        }
        log('success', 'Alertmanager validado com sucesso.');
      } catch (err) {
        checks.push({
          id: 'alertmanager-health',
          component: 'Alertmanager',
          name: 'API Alertmanager / Rocket.Chat',
          passed: false,
          details: err.message
        });
      }
    }

    // 5. Prometheus Tests (wait until first scrape cycle marks all targets UP)
    if (promDep) {
      log('info', `Testando Prometheus (${promDep.namespace}/${promDep.name}): targets, regras e métricas...`);
      try {
        const promData = await this.runWithRetry(
          'Prometheus Targets & Métricas',
          async () => {
            const { stdout } = await execAsync(
              `kubectl exec deployment/${promDep.name} -n ${promDep.namespace} --context ${context} -- sh -c 'wget -qO- http://127.0.0.1:9090/api/v1/targets && echo "___SPLIT___" && wget -qO- http://127.0.0.1:9090/api/v1/rules && echo "___SPLIT___" && wget -qO- http://127.0.0.1:9090/api/v1/alertmanagers && echo "___SPLIT___" && wget -qO- "http://127.0.0.1:9090/api/v1/query?query=up"'`
            );
            const [targetsRaw, rulesRaw, amRaw, upRaw] = stdout.split('___SPLIT___');
            const targets = JSON.parse(targetsRaw || '{}')?.data?.activeTargets || [];
            const upTargets = targets.filter(t => t.health === 'up');
            const downTargets = targets.filter(t => t.health !== 'up');
            if (targets.length === 0 || downTargets.length > 0) {
              throw new Error(
                `Aguardando scrape dos targets (${upTargets.length}/${targets.length} UP; pendentes: ${downTargets.map(t => `${t.labels?.job}=${t.health}`).join(', ')})`
              );
            }
            return {
              targets,
              upTargets,
              ruleGroups: JSON.parse(rulesRaw || '{}')?.data?.groups || [],
              activeAms: JSON.parse(amRaw || '{}')?.data?.activeAlertmanagers || [],
              upSeries: JSON.parse(upRaw || '{}')?.data?.result || []
            };
          },
          { maxAttempts: 7, delayMs: 4000, backoffStepMs: 3000, log }
        );

        checks.push({
          id: 'prom-targets',
          component: 'Prometheus',
          name: 'Scrape Targets & Métricas',
          passed: true,
          details: `${promData.upTargets.length}/${promData.targets.length} targets UP (${promData.upTargets.map(t => t.labels?.job).join(', ')})`
        });

        const allRules = promData.ruleGroups.flatMap(g => g.rules || []);
        const unhealthyRules = allRules.filter(r => r.health !== 'ok');
        checks.push({
          id: 'prom-rules',
          component: 'Prometheus',
          name: 'Regras de Alerta & Recording Rules',
          passed: unhealthyRules.length === 0,
          details:
            allRules.length > 0
              ? `${allRules.length} regra(s) avaliadas (health: ok): ${allRules.map(r => r.name).join(', ')}`
              : 'Nenhuma regra configurada (sem erros).'
        });

        if (amDep) {
          checks.push({
            id: 'prom-am-link',
            component: 'Prometheus ➔ Alertmanager',
            name: 'Integração Prometheus -> Alertmanager',
            passed: promData.activeAms.length > 0,
            details:
              promData.activeAms.length > 0
                ? `Conectado a ${promData.activeAms.map(a => a.url).join(', ')}`
                : 'Alertmanager ativo não detectado na configuração do Prometheus.'
          });
        }

        log('success', `Prometheus OK: ${promData.upTargets.length}/${promData.targets.length} targets UP, ${promData.upSeries.length} séries 'up' ativas.`);
      } catch (err) {
        checks.push({
          id: 'prom-health',
          component: 'Prometheus',
          name: 'API Prometheus',
          passed: false,
          details: err.message
        });
      }
    }

    // 6. Grafana Tests (Health + Datasource + Live Proxy Query to Prometheus)
    if (grafDep) {
      log('info', `Testando Grafana (${grafDep.namespace}/${grafDep.name}): saúde e consulta ao Prometheus...`);
      try {
        const grafData = await this.runWithRetry(
          'Grafana & Datasource',
          async () => {
            const { stdout } = await execAsync(
              `kubectl exec deployment/${grafDep.name} -n ${grafDep.namespace} --context ${context} -- sh -c 'AUTH="Basic $(printf "admin:admin" | base64)" && wget -qO- http://127.0.0.1:3000/api/health && echo "___SPLIT___" && wget -qO- --header="Authorization: $AUTH" http://127.0.0.1:3000/api/datasources && echo "___SPLIT___" && wget -qO- --header="Authorization: $AUTH" "http://127.0.0.1:3000/api/datasources/proxy/1/api/v1/query?query=up" 2>/dev/null || echo "{}"'`
            );
            const [healthRaw, dsRaw, proxyRaw] = stdout.split('___SPLIT___');
            const health = JSON.parse(healthRaw || '{}');
            const datasources = JSON.parse(dsRaw || '[]');
            const proxyRes = JSON.parse(proxyRaw || '{}');
            if (health.database !== 'ok') {
              throw new Error(`Grafana DB ainda não ok (${health.database})`);
            }
            const hasPromDs = datasources.some(d => d.type === 'prometheus');
            if (promDep && (!hasPromDs || proxyRes?.status !== 'success')) {
              throw new Error('Datasource Prometheus ou proxy ainda inicializando no Grafana');
            }
            return { health, datasources, hasPromDs, proxyRes };
          },
          { maxAttempts: 6, delayMs: 3000, backoffStepMs: 2000, log }
        );

        checks.push({
          id: 'grafana-health',
          component: 'Grafana',
          name: 'Saúde & Datasource Prometheus',
          passed: true,
          details: grafData.hasPromDs
            ? `Grafana ${grafData.health.version} (DB ok), Datasource Prometheus ativo e proxy PromQL retornou ${(grafData.proxyRes?.data?.result || []).length} séries.`
            : `Grafana ${grafData.health.version} online (sem datasource Prometheus configurado).`
        });
        log('success', `Grafana OK: versão ${grafData.health.version}, datasources=${grafData.datasources.length}.`);
      } catch (err) {
        checks.push({
          id: 'grafana-health',
          component: 'Grafana',
          name: 'API Grafana',
          passed: false,
          details: err.message
        });
      }
    }

    // 7. Rocket.Chat Alert Channels Verification (verify every alert channel + webhook exists in MongoDB)
    if (mongoDep && rcDep) {
      const alertCms = (resources.items || []).filter(
        i => i.kind === 'ConfigMap' && i.labels?.['prometheus.io/rule-type'] === 'alerting'
      );
      const requiredSlugs = new Set();
      alertCms.forEach(cm => {
        Object.values(cm.data || {}).forEach(rawYml => {
          try {
            const parsed = yaml.load(String(rawYml));
            (parsed?.groups || []).forEach(g => {
              (g.rules || []).forEach(r => {
                if (r.labels?.channel) {
                  const slug = normalizeChannelSlug(r.labels.channel);
                  if (slug) requiredSlugs.add(slug);
                }
              });
            });
          } catch {}
        });
      });

      if (requiredSlugs.size > 0) {
        log('info', `Validando canais de alerta no Rocket.Chat (${Array.from(requiredSlugs).map(s => `#${s}`).join(', ')})...`);
        try {
          const slugsArr = Array.from(requiredSlugs);
          const checkScript = `
            const slugs = ${JSON.stringify(slugsArr)};
            const missingRooms = [];
            const missingHooks = [];
            slugs.forEach(s => {
              if (!db.rocketchat_room.findOne({ name: s })) missingRooms.push('#' + s);
              if (!db.rocketchat_integrations.findOne({ _id: 'rc-' + s, enabled: true })) missingHooks.push('#' + s);
            });
            print('__JSON__:' + JSON.stringify({ total: slugs.length, missingRooms, missingHooks }));
          `;
          const b64 = Buffer.from(checkScript, 'utf-8').toString('base64');
          const tmpFile = `/tmp/rc_chk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.js`;
          const { stdout } = await execAsync(
            `kubectl exec deployment/${mongoDep.name} -n ${mongoDep.namespace} --context ${context} -- sh -c 'echo "${b64}" | base64 -d > ${tmpFile} && mongosh rocketchat --quiet --file ${tmpFile}; rc=$?; rm -f ${tmpFile}; exit $rc'`
          );
          const markerLine = stdout.split('\n').find(l => l.includes('__JSON__:'));
          const jsonStr = markerLine ? markerLine.slice(markerLine.indexOf('__JSON__:') + 9).trim() : '{}';
          const chRes = JSON.parse(jsonStr);
          const ok = (chRes.missingRooms || []).length === 0 && (chRes.missingHooks || []).length === 0;
          checks.push({
            id: 'rocketchat-alert-channels',
            component: 'Rocket.Chat ➔ Canais de Alerta',
            name: 'Canais & Incoming Webhooks dos Alertas',
            passed: ok,
            details: ok
              ? `Todos os ${chRes.total} canal(is) e webhooks ativos no Rocket.Chat (${slugsArr.map(s => `#${s}`).join(', ')}).`
              : `Canais ausentes: ${(chRes.missingRooms || []).join(', ') || 'nenhum'} | Webhooks ausentes: ${(chRes.missingHooks || []).join(', ') || 'nenhum'}.`
          });
          if (ok) log('success', `Canais Rocket.Chat OK: ${slugsArr.map(s => `#${s}`).join(', ')}.`);
        } catch (err) {
          checks.push({
            id: 'rocketchat-alert-channels',
            component: 'Rocket.Chat ➔ Canais de Alerta',
            name: 'Canais & Incoming Webhooks dos Alertas',
            passed: false,
            details: err.message
          });
        }
      }
    }

    // 8. Visual Graph <-> Real Cluster Parity Check (ensure every live cluster link & RabbitMQ entity is reflected in the canvas)
    if (Array.isArray(nodes) && nodes.length > 0) {
      log('info', 'Validando paridade entre o grafo visual do canvas e as integrações reais do cluster...');
      const findNode = pred => nodes.find(n => pred(n.data || {}));
      const hasEdgeBetween = (idA, idB) =>
        Boolean(
          idA &&
            idB &&
            (edges || []).some(
              e => (e.source === idA && e.target === idB) || (e.source === idB && e.target === idA)
            )
        );

      const missingVisualLinks = [];
      const verifiedVisualLinks = [];

      const promNode = findNode(d => d.type === 'deployment' && (d.name || '').toLowerCase().includes('prometheus'));
      const grafNode = findNode(d => d.type === 'deployment' && (d.name || '').toLowerCase().includes('grafana'));
      const amNode = findNode(d => d.type === 'deployment' && (d.name || '').toLowerCase().includes('alertmanager'));
      const rcNode = findNode(d => d.type === 'deployment' && (d.appKind === 'rocketchat' || (d.name || '').toLowerCase().includes('rocketchat')));
      const mongoNode = findNode(d => d.type === 'deployment' && (d.appKind === 'mongodb' || (d.name || '').toLowerCase().includes('mongo')));
      const rcWhNode = findNode(d => d.type === 'rocketchat-webhook');
      const rmqNode = findNode(d => d.type === 'rabbitmq-broker');

      // Check real prometheus.yml targets in cluster
      const promCm = (resources.items || []).find(
        i => i.kind === 'ConfigMap' && (i.name || '').toLowerCase().includes('prometheus') && i.data?.['prometheus.yml']
      );
      if (promCm && promNode) {
        const rawProm = String(promCm.data['prometheus.yml']);
        if (rawProm.includes(':15692') && rmqDep && rmqNode) {
          if (hasEdgeBetween(promNode.id, rmqNode.id)) {
            verifiedVisualLinks.push('Prometheus ↔ RabbitMQ (:15692)');
          } else {
            missingVisualLinks.push('Ligação visual ausente: Prometheus ➔ RabbitMQ Broker (scrape :15692 ativo no cluster)');
          }
        }
        if (amDep && amNode) {
          if (hasEdgeBetween(promNode.id, amNode.id)) {
            verifiedVisualLinks.push('Prometheus ↔ Alertmanager (:9093)');
          } else {
            missingVisualLinks.push('Ligação visual ausente: Prometheus ➔ Alertmanager (:9093)');
          }
        }
      }

      if (grafDep && promDep && grafNode && promNode) {
        if (hasEdgeBetween(grafNode.id, promNode.id)) {
          verifiedVisualLinks.push('Grafana ↔ Prometheus (PromQL)');
        } else {
          missingVisualLinks.push('Ligação visual ausente: Grafana ➔ Prometheus (datasource ativo)');
        }
      }

      if (rcDep && mongoDep && rcNode && mongoNode) {
        if (hasEdgeBetween(rcNode.id, mongoNode.id)) {
          verifiedVisualLinks.push('Rocket.Chat ↔ MongoDB (rs0)');
        } else {
          missingVisualLinks.push('Ligação visual ausente: Rocket.Chat ➔ MongoDB (MONGO_URL)');
        }
      }

      if (amDep && rcDep && amNode && rcNode) {
        const amLinked = hasEdgeBetween(amNode.id, rcNode.id) || (rcWhNode && hasEdgeBetween(amNode.id, rcWhNode.id) && hasEdgeBetween(rcWhNode.id, rcNode.id));
        if (amLinked) {
          verifiedVisualLinks.push('Alertmanager ↔ Rocket.Chat (webhooks)');
        } else {
          missingVisualLinks.push('Ligação visual ausente: Alertmanager ➔ Rocket.Chat / Webhook');
        }
      }

      // Check RabbitMQ definitions parity (vhosts, users, exchanges, queues, policies cards present)
      const rmqDefsCm = (resources.items || []).find(
        i => i.kind === 'ConfigMap' && i.labels?.['rabbitmq.io/definitions'] === 'true' && i.data?.['definitions.json']
      );
      if (rmqDefsCm) {
        try {
          const defs = JSON.parse(rmqDefsCm.data['definitions.json']);
          const hasExtraUsers = (defs.users || []).some(u => u.name && u.name !== 'admin' && u.name !== 'guest');
          if (hasExtraUsers && !findNode(d => d.type === 'rabbitmq-user')) {
            missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-users (usuários existem no cluster)');
          } else if (hasExtraUsers) {
            verifiedVisualLinks.push('RabbitMQ Users sincronizado');
          }
          if ((defs.vhosts || []).some(v => v.name !== '/') && !findNode(d => d.type === 'rabbitmq-vhost')) {
            missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-vhosts');
          }
          if ((defs.exchanges || []).length > 0 && !findNode(d => d.type === 'rabbitmq-exchange')) {
            missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-exchanges');
          }
          if ((defs.queues || []).length > 0 && !findNode(d => d.type === 'rabbitmq-queue')) {
            missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-queues');
          }
          if ((defs.policies || []).length > 0 && !findNode(d => d.type === 'rabbitmq-policy')) {
            missingVisualLinks.push('Card ausente no grafo visual: rabbitmq-policies');
          }
        } catch {}
      }

      if (verifiedVisualLinks.length > 0 || missingVisualLinks.length > 0) {
        const parityOk = missingVisualLinks.length === 0;
        checks.push({
          id: 'graph-cluster-parity',
          component: 'Grafo Visual ↔ Cluster Real',
          name: 'Paridade de Topologia e Ligações',
          passed: parityOk,
          details: parityOk
            ? `${verifiedVisualLinks.length} ligação(ões) reais refletidas no grafo: ${verifiedVisualLinks.join(' | ')}.`
            : `Divergências encontradas: ${missingVisualLinks.join('; ')}. Clique em 'Auto-Conectar' ou 'Sincronizar'.`
        });
        if (parityOk) {
          log('success', `Paridade Grafo ↔ Cluster OK: ${verifiedVisualLinks.join(', ')}.`);
        } else {
          log('warn', `Divergência Grafo ↔ Cluster: ${missingVisualLinks.join(' | ')}`);
        }
      }
    }

    return checks;
  }

  // Full orchestrated pipeline with real-time event emission & automatic in-cluster audit logging
  async runPipeline({ cluster, manifestsYaml, nodes = [], edges = [], mode = 'full' }, emit) {
    const targetCluster = cluster || this.clusterService.activeCluster;
    const cfg = this.getConfig();
    const startedAt = new Date().toISOString();
    const capturedLogs = [];
    const appliedLines = [];
    let beforeSnapshot = null;
    let planReviewData = null;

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

    const persistAudit = async (finalStatus, extra = {}) => {
      if (!this.auditService || !targetCluster) return null;
      try {
        let afterSnapshot = beforeSnapshot;
        if (mode === 'full' || mode === 'verify') {
          const postRes = await this.clusterService.getClusterResources(targetCluster, 'all');
          afterSnapshot = AuditService.snapshot(postRes);
        }
        const meta = await this.auditService.recordAudit(targetCluster, {
          type: mode,
          status: finalStatus,
          model: cfg.model,
          startedAt,
          finishedAt: new Date().toISOString(),
          beforeState: beforeSnapshot,
          afterState: afterSnapshot,
          changes: {
            actions: extra.planResult?.actions || [],
            waves: (extra.planResult?.waves || []).map(w => ({ wave: w.wave, key: w.key, title: w.title, items: w.items })),
            techDebt: extra.planResult?.techDebt || [],
            channelPlan: extra.planResult?.channelPlan
              ? {
                  existingChannels: extra.planResult.channelPlan.existingChannels || [],
                  typoFixes: extra.planResult.channelPlan.typoFixes || [],
                  channelsToCreate: extra.planResult.channelPlan.channelsToCreate || []
                }
              : null,
            appliedLines
          },
          validations: extra.planResult?.validations || [],
          tests: extra.tests || [],
          rollouts: extra.rollouts || [],
          aiDecisions: {
            planReview: planReviewData,
            finalVerdict: extra.verdict || null
          },
          logs: capturedLogs
        });
        log(
          'info',
          `📦 Auditoria registrada no cluster: ConfigMap ${meta.namespace}/${meta.configMapName} (${meta.inCluster ? 'no cluster + espelho JSON' : 'espelho JSON local'}).`
        );
        return meta;
      } catch (err) {
        log('warn', `Aviso ao gravar auditoria no cluster: ${err.message}`);
        return null;
      }
    };

    const setJob = (id, status, summary = '', extra = {}) => {
      emit({
        type: 'job',
        id,
        status,
        summary,
        timestamp: new Date().toISOString(),
        ...extra
      });
    };

    const jobsInit =
      mode === 'plan'
        ? [
            { id: 'cluster-discovery', name: '1. Inspeção do Cluster', status: 'pending' },
            { id: 'ai-plan', name: '2. Terraform Plan & Análise IA', status: 'pending' }
          ]
        : mode === 'verify'
        ? [
            { id: 'cluster-discovery', name: '1. Inspeção do Cluster', status: 'pending' },
            { id: 'rollout-check', name: '2. Saúde dos Pods & Rollout', status: 'pending' },
            { id: 'integration-tests', name: '3. Testes E2E & Métricas', status: 'pending' },
            { id: 'ai-verdict', name: '4. Parecer Final da IA', status: 'pending' }
          ]
        : [
            { id: 'cluster-discovery', name: '1. Inspeção do Cluster', status: 'pending' },
            { id: 'ai-plan', name: '2. Terraform Plan & Análise IA', status: 'pending' },
            { id: 'apply-manifests', name: '3. Implantação (kubectl apply)', status: 'pending' },
            { id: 'rollout-check', name: '4. Saúde dos Pods & Rollout', status: 'pending' },
            { id: 'integration-tests', name: '5. Testes E2E & Métricas', status: 'pending' },
            { id: 'ai-verdict', name: '6. Parecer Final da IA', status: 'pending' }
          ];

    emit({ type: 'init', mode, cluster: targetCluster, model: cfg.model, jobs: jobsInit });

    if (!targetCluster) {
      log('error', 'Nenhum cluster ativo selecionado. Crie ou selecione um cluster Kind antes de executar a pipeline.');
      emit({ type: 'done', status: 'FAILED', reason: 'Nenhum cluster ativo selecionado.' });
      return;
    }

    log('info', `Iniciando pipeline '${mode.toUpperCase()}' no cluster '${targetCluster}' (Agente LangChain/Ollama: ${cfg.model}).`);

    // =========================================================================
    // JOB 1: CLUSTER DISCOVERY
    // =========================================================================
    setJob('cluster-discovery', 'running', 'Consultando recursos existentes no cluster...');
    log('info', `[Job: cluster-discovery] Lendo namespaces, nós e recursos atuais de kind-${targetCluster}...`);

    const existingResources = await this.clusterService.getClusterResources(targetCluster, 'all');
    if (existingResources.error) {
      setJob('cluster-discovery', 'failed', existingResources.error);
      log('error', `Erro ao consultar cluster: ${existingResources.error}`);
      emit({ type: 'done', status: 'FAILED', reason: existingResources.error });
      return;
    }

    const existingCount = (existingResources.items || []).length;
    const nodeCount = (existingResources.nodes || []).length;
    beforeSnapshot = AuditService.snapshot(existingResources);
    setJob(
      'cluster-discovery',
      'passed',
      `${nodeCount} nó(s), ${(existingResources.namespaces || []).length} namespace(s), ${existingCount} recurso(s) ativos`
    );
    log(
      'success',
      `Cluster '${targetCluster}' inspecionado: ${nodeCount} nó(s), ${existingCount} recurso(s) já existentes.`
    );

    // =========================================================================
    // JOB 2: TERRAFORM-STYLE PLAN + LANGCHAIN AI ANALYSIS
    // =========================================================================
    let planResult = null;
    if (mode === 'plan' || mode === 'full') {
      setJob('ai-plan', 'running', 'Executando diff de recursos e consultando agente especialista IA...');
      log('info', '[Job: ai-plan] Analisando duplicatas, dependências e gerando Terraform-style Plan...');

      planResult = this.analyzePlan(manifestsYaml, existingResources, nodes);

      // Rocket.Chat Alert Channels & Typo Validation (against real channels in cluster MongoDB)
      const rcChannelsInfo = await this.getRocketChatChannels(targetCluster, existingResources);
      const channelPlan = this.analyzeRocketChatChannels(nodes, planResult.docs, rcChannelsInfo.channels);
      planResult.channelPlan = channelPlan;

      if (channelPlan.findings.length > 0) {
        const chEvidence = channelPlan.findings.map(f => {
          if (f.status === 'typo') {
            return `⚠ TYPO: '${f.requested}' ➔ '${f.suggestedExisting}' (similaridade ${f.similarityPct}%, distância=${f.distance}) [Alertas: ${f.alerts.join(', ')}] — será remapeado automaticamente para '${f.suggestedExisting}'`;
          }
          if (f.status === 'missing') {
            return `🔧 NOVO CANAL: '${f.requested}' [Alertas: ${f.alerts.join(', ')}] — será criado no Rocket.Chat + Incoming Webhook automaticamente`;
          }
          return `✓ EXISTE: '${f.requested}' [Alertas: ${f.alerts.join(', ')}]`;
        });

        planResult.validations.push({
          id: 'rocketchat-channel-check',
          category: 'Canais Rocket.Chat',
          title: `Validação e detecção de typos nos canais de alerta (${channelPlan.findings.length} canal(is))`,
          status: channelPlan.typoFixes.length > 0 || channelPlan.channelsToCreate.length > 0 ? 'warn' : 'pass',
          what: `Validou ${channelPlan.findings.length} canal(is) definidos nas regras de alerta contra os ${channelPlan.existingChannels.length} canal(is) existentes no Rocket.Chat (${channelPlan.existingChannels.join(', ')}).`,
          how: `Consulta ao banco real do Rocket.Chat (MongoDB rocketchat_room) + distância de Levenshtein para detectar erros de digitação (ex.: '#alertas-criticos' vs '#alerta-criticos').`,
          why: 'Evita alertas perdidos por canal inexistente ou criação acidental de canais duplicados por erro de digitação.',
          evidence: chEvidence
        });

        channelPlan.typoFixes.forEach(fix => {
          planResult.techDebt.push({
            id: `channel-typo-${fix.fromSlug}`,
            targetKind: 'PrometheusRule / Alertmanager',
            targetName: `${fix.from} ➔ ${fix.to}`,
            targetNamespace: 'monitoring',
            reason: `Erro de digitação detectado no canal '${fix.from}' (já existe '${fix.to}' no Rocket.Chat com ${fix.similarityPct}% de similaridade).`,
            autoFixAction: `Remapear alertas [${fix.alerts.join(', ')}] e rota do Alertmanager para '${fix.to}' + garantir webhook ativo`
          });
        });

        channelPlan.channelsToCreate.forEach(ch => {
          planResult.techDebt.push({
            id: `channel-create-${ch.slug}`,
            targetKind: 'Rocket.Chat Channel',
            targetName: ch.channel,
            targetNamespace: 'chatops',
            reason: `Canal '${ch.channel}' solicitado pelos alertas [${ch.alerts.join(', ')}] ainda não existe no Rocket.Chat.`,
            autoFixAction: `Criar canal '${ch.channel}' + Incoming Webhook '/hooks/rc-${ch.slug}/token-${ch.slug}' no Rocket.Chat e configurar rota no Alertmanager`
          });
        });

        planResult.summary.techDebt = planResult.techDebt.length;
      }

      // Stream detailed audit checks (O quê / Como / Por quê / Evidências) in real time
      (planResult.validations || []).forEach((v, idx) => {
        const badge = v.status === 'pass' ? '✓ OK' : v.status === 'warn' ? '⚠ AVISO' : '✗ FALHOU';
        const lvl = v.status === 'pass' ? 'success' : v.status === 'warn' ? 'warn' : 'error';
        log(lvl, `[Validação ${idx + 1}/${planResult.validations.length} — ${v.category}] ${v.title} (${badge})`);
        log('info', `   • O quê: ${v.what}`);
        log('info', `   • Como:  ${v.how}`);
        log('info', `   • Por quê: ${v.why}`);
        (v.evidence || []).forEach(ev => log('info', `   • Evidência: ${ev}`));
      });

      // Stream Terraform-style resource-by-resource diff
      log(
        'info',
        `[Terraform Diff] Resumo: +${planResult.summary.toCreate} criar, ~${planResult.summary.toUpdate} atualizar, ${planResult.summary.duplicates} duplicata(s), ${planResult.summary.blockers} bloqueio(s), ${planResult.summary.warnings} aviso(s):`
      );
      planResult.actions.forEach(a => {
        const sym = a.action === 'create' ? '+' : a.action === 'update' ? '~' : '!';
        const lvl = a.action === 'duplicate' ? 'error' : 'info';
        const target = a.namespace !== '-' ? `${a.namespace}/${a.name}` : a.name;
        log(lvl, `   ${sym} ${a.kind} ${target} — ${a.reason}`);
      });

      planResult.blockers.forEach(b => log('error', `[BLOQUEIO] ${b}`));
      planResult.warnings.forEach(w => log('warn', `[AVISO] ${w}`));

      // Invoke LangChain + Ollama Specialist Agent with full architectural context
      let aiPlanReview = null;
      try {
        log('info', `[LangChain] Consultando agente local Ollama (${cfg.model}) para auditoria arquitetural detalhada...`);
        const systemPrompt =
          'Você é um engenheiro SRE/Kubernetes especialista embarcado no K8s Visual Sandbox. Receba o plano detalhado estilo Terraform abaixo e responda SOMENTE em JSON válido em português com as chaves: {"verdict": "APPROVE" ou "BLOCK", "summary": "resumo técnico objetivo", "validatedItems": [{"item": "nome do ponto validado", "how": "como foi validado na spec", "why": "por que isso importa para estabilidade", "status": "ok" ou "warn" ou "fail"}], "risks": ["risco técnico específico"], "recommendations": ["melhoria acionável"]}. Inclua de 3 a 5 itens em validatedItems explicando claramente O QUÊ, COMO e POR QUÊ você validou. Se houver blockers no plano, o verdict DEVE ser "BLOCK".';

        const compactPlan = {
          cluster: targetCluster,
          existingResourcesCount: existingCount,
          existingDeployments: (existingResources.items || [])
            .filter(i => i.kind === 'Deployment')
            .map(i => `${i.namespace}/${i.name}`),
          plannedActions: planResult.actions.map(a => `${a.action.toUpperCase()} ${a.kind} ${a.namespace}/${a.name}`),
          rocketChatChannels: planResult.channelPlan
            ? {
                existingInCluster: planResult.channelPlan.existingChannels,
                typoFixes: (planResult.channelPlan.typoFixes || []).map(f => `${f.from} -> ${f.to} (${f.similarityPct}%, alertas: ${f.alerts.join(', ')})`),
                channelsToAutoCreate: (planResult.channelPlan.channelsToCreate || []).map(c => `${c.channel} (alertas: ${c.alerts.join(', ')})`)
              }
            : null,
          deterministicAudit: (planResult.validations || []).map(v => ({
            category: v.category,
            status: v.status,
            what: v.what,
            evidence: v.evidence
          })),
          blockers: planResult.blockers,
          warnings: planResult.warnings
        };

        const aiResp = await this.invokeLangChain(systemPrompt, JSON.stringify(compactPlan, null, 2), log);
        if (!aiResp.skipped) {
          const parsed = extractJsonBlock(aiResp.raw);
          aiPlanReview = parsed || {
            verdict: planResult.blockers.length > 0 ? 'BLOCK' : 'APPROVE',
            summary: aiResp.raw.slice(0, 400),
            validatedItems: [],
            risks: [],
            recommendations: []
          };
          log('ai', `[Agente ${cfg.model}] Veredito do Plan: ${aiPlanReview.verdict} — ${aiPlanReview.summary}`);
          (aiPlanReview.validatedItems || []).forEach(vi => {
            log('ai', `  ✓ [IA Validou] ${vi.item} (${String(vi.status || 'ok').toUpperCase()})`);
            if (vi.how) log('ai', `     ↳ Como: ${vi.how}`);
            if (vi.why) log('ai', `     ↳ Por quê: ${vi.why}`);
          });
          (aiPlanReview.risks || []).forEach(rk => log('warn', `  ⚠ Risco IA: ${rk}`));
          (aiPlanReview.recommendations || []).forEach(r => log('ai', `  • Sugestão IA: ${r}`));
        }
      } catch (err) {
        log('warn', `[LangChain] Não foi possível obter revisão do Ollama (${err.message}). Seguindo com validação determinística.`);
      }

      const planPassed = planResult.passed && (!aiPlanReview || aiPlanReview.verdict !== 'BLOCK' || planResult.blockers.length === 0 ? planResult.passed : false);
      // Respect AI BLOCK if AI flagged an explicit risk when user asked for plan gating
      const finalPlanPassed = planResult.passed && (aiPlanReview?.verdict !== 'BLOCK');

      const fullPlanPayload = {
        ...planResult,
        passed: finalPlanPassed,
        aiReview: aiPlanReview
      };
      planReviewData = aiPlanReview;

      emit({ type: 'plan', plan: fullPlanPayload });

      if (!finalPlanPassed) {
        setJob(
          'ai-plan',
          'failed',
          `Plan bloqueado (${planResult.summary.blockers} bloqueio(s) / veredito ${aiPlanReview?.verdict || 'BLOCK'})`
        );
        log('error', 'Pipeline interrompida na etapa de Plan. Corrija os bloqueios antes de implantar.');
        if (mode === 'full') {
          setJob('apply-manifests', 'skipped', 'Pulada porque o Plan falhou');
          setJob('rollout-check', 'skipped', 'Pulada porque o Plan falhou');
          setJob('integration-tests', 'skipped', 'Pulada porque o Plan falhou');
          setJob('ai-verdict', 'failed', 'Bloqueado na fase de planejamento');
        }
        const auditMeta = await persistAudit('FAILED', { planResult, verdict: 'Plan bloqueado pela validação.' });
        emit({ type: 'done', status: 'FAILED', reason: 'Plan bloqueado pela validação.', audit: auditMeta });
        return;
      }

      setJob(
        'ai-plan',
        'passed',
        `Plan aprovado (+${planResult.summary.toCreate} criar, ~${planResult.summary.toUpdate} atualizar)`
      );
      log('success', 'Plan aprovado! Todas as validações de duplicidade e dependências passaram.');

      if (mode === 'plan') {
        const auditMeta = await persistAudit('PLAN_READY', { planResult });
        emit({ type: 'done', status: 'PLAN_READY', plan: fullPlanPayload, audit: auditMeta });
        return;
      }
    }

    // =========================================================================
    // JOB 3: WAVE-ORDERED APPLY MANIFESTS + TECHNICAL DEBT RECONCILIATION
    // =========================================================================
    if (mode === 'full') {
      const waves = planResult?.waves || [];
      const techDebt = planResult?.techDebt || [];
      setJob(
        'apply-manifests',
        'running',
        `Implantando em ${waves.length || 1} onda(s) por dependência...`
      );
      log(
        'info',
        `[Job: apply-manifests] Executando implantação ordenada em ${waves.length} onda(s) no cluster kind-${targetCluster}...`
      );
      try {
        let totalAppliedLines = 0;

        if (waves.length > 0) {
          const typoFixes = planResult?.channelPlan?.typoFixes || [];
          if (typoFixes.length > 0) {
            typoFixes.forEach(fix => {
              log(
                'warn',
                `  🔧 [Correção Automática de Typo] Remapeando '${fix.from}' ➔ '${fix.to}' nos manifestos de PrometheusRule e Alertmanager antes de aplicar!`
              );
            });
            emit({ type: 'channel_fixes', fixes: typoFixes });
          }

          for (const wave of waves) {
            log('info', `  ▶ Onda ${wave.wave}/${waves.length}: ${wave.title}`);
            const patchedWaveDocs = this.applyChannelTypoRemapsToDocs(wave.docs, typoFixes);
            const waveYaml = patchedWaveDocs.map(d => yaml.dump(d, { indent: 2 })).join('---\n');
            const applyRes = await this.clusterService.deployManifests(targetCluster, waveYaml);
            (applyRes.details || []).forEach(line => {
              totalAppliedLines++;
              appliedLines.push(line);
              log('info', `     kubectl ➔ ${line}`);
            });

            // Wait for Data/Broker wave deployments (e.g., MongoDB, RabbitMQ) before starting dependent waves!
            if (wave.key === 'data') {
              const dataDeps = wave.docs.filter(d => d.kind === 'Deployment');
              for (const dep of dataDeps) {
                const depName = dep.metadata.name;
                const depNs = dep.metadata.namespace || 'default';
                log('info', `     ⏳ Aguardando dependência base ${depNs}/${depName} ficar pronta antes da próxima onda...`);
                await execAsync(
                  `kubectl rollout status deployment/${depName} -n ${depNs} --context kind-${targetCluster} --timeout=180s`
                );
                if (depName.toLowerCase().includes('mongo')) {
                  await this.runWithRetry(
                    'MongoDB rs0 pré-Rocket.Chat',
                    async () => {
                      const { stdout } = await execAsync(
                        `kubectl exec deployment/${depName} -n ${depNs} --context kind-${targetCluster} -- mongosh --quiet --eval 'rs.status().myState'`
                      );
                      if (stdout.trim() !== '1') {
                        throw new Error(`MongoDB rs0 ainda elegendo PRIMARY (state=${stdout.trim()})`);
                      }
                    },
                    { maxAttempts: 8, delayMs: 3000, backoffStepMs: 2000, log }
                  );
                }
                log('success', `     ✓ Base ${depNs}/${depName} pronta — liberando próxima onda!`);
              }
            }
          }
        } else {
          const applyRes = await this.clusterService.deployManifests(targetCluster, manifestsYaml);
          (applyRes.details || []).forEach(line => {
            totalAppliedLines++;
            log('info', `  kubectl ➔ ${line}`);
          });
        }

        // Provision missing Rocket.Chat channels & Incoming Webhooks directly in MongoDB/Rocket.Chat!
        if (planResult?.channelPlan?.findings?.length > 0) {
          await this.reconcileRocketChatChannels(targetCluster, planResult.channelPlan, log);
        }

        // Reconcile existing resources flagged as technical debt (e.g. updating Alertmanager/Prometheus configs + restart)
        if (techDebt.length > 0) {
          log('warn', `[Reconciliação] Resolvendo ${techDebt.length} pendência(s) técnica(s) em recursos já existentes...`);
          await this.reconcileTechnicalDebt(targetCluster, techDebt, log);
        }

        setJob(
          'apply-manifests',
          'passed',
          `${totalAppliedLines} recurso(s) em ${waves.length || 1} onda(s)${techDebt.length > 0 ? ` + ${techDebt.length} ajuste(s)` : ''}`
        );
        log('success', 'Implantação ordenada e reconciliações concluídas com sucesso.');
      } catch (err) {
        setJob('apply-manifests', 'failed', err.message);
        log('error', `Erro no kubectl apply: ${err.message}`);
        setJob('rollout-check', 'skipped', 'Apply falhou');
        setJob('integration-tests', 'skipped', 'Apply falhou');
        setJob('ai-verdict', 'failed', 'Falha na implantação');
        emit({ type: 'done', status: 'FAILED', reason: err.message });
        return;
      }
    }

    // =========================================================================
    // JOB 4: ROLLOUT CHECK
    // =========================================================================
    setJob('rollout-check', 'running', 'Aguardando todos os Deployments ficarem Ready...');
    log('info', '[Job: rollout-check] Verificando rollout e saúde dos Deployments...');

    const postApplyResources = await this.clusterService.getClusterResources(targetCluster, 'all');
    const deploymentsToCheck =
      mode === 'full' && planResult?.docs
        ? planResult.docs
            .filter(d => d.kind === 'Deployment')
            .map(d => ({ name: d.metadata.name, namespace: d.metadata.namespace || 'default' }))
        : (postApplyResources.items || [])
            .filter(i => i.kind === 'Deployment')
            .map(i => ({ name: i.name, namespace: i.namespace || 'default' }));

    const rolloutResults = [];
    let allRolloutsOk = true;

    for (const dep of deploymentsToCheck) {
      log('info', `  Aguardando rollout de ${dep.namespace}/${dep.name}...`);
      try {
        await execAsync(
          `kubectl rollout status deployment/${dep.name} -n ${dep.namespace} --context kind-${targetCluster} --timeout=180s`
        );
        rolloutResults.push({ ...dep, passed: true, details: '1/1 Running (rollout concluído)' });
        log('success', `  ✓ ${dep.namespace}/${dep.name} pronto (Running).`);
      } catch (err) {
        allRolloutsOk = false;
        let podError = err.message;
        try {
          const { stdout: descOut } = await execAsync(
            `kubectl describe pod -l app=${dep.name} -n ${dep.namespace} --context kind-${targetCluster} | tail -n 12`
          );
          podError = descOut.trim();
        } catch {}
        rolloutResults.push({ ...dep, passed: false, details: podError });
        log('error', `  ✗ ${dep.namespace}/${dep.name} falhou no rollout: ${podError.slice(0, 220)}`);
      }
    }

    if (allRolloutsOk) {
      setJob('rollout-check', 'passed', `${rolloutResults.length}/${rolloutResults.length} Deployments saudáveis`);
    } else {
      const okCount = rolloutResults.filter(r => r.passed).length;
      setJob('rollout-check', 'failed', `${okCount}/${rolloutResults.length} Deployments prontos`);
    }

    // =========================================================================
    // JOB 5: REAL INTEGRATION & E2E TESTS
    // =========================================================================
    setJob('integration-tests', 'running', 'Executando testes funcionais, métricas e mensageria...');
    log('info', '[Job: integration-tests] Iniciando bateria de testes reais dentro do cluster...');

    const testChecks = await this.runIntegrationTests(targetCluster, log, { nodes, edges });
    const passedChecks = testChecks.filter(c => c.passed).length;
    const allTestsPassed = testChecks.length > 0 && passedChecks === testChecks.length;

    emit({ type: 'tests', checks: testChecks, rollouts: rolloutResults });

    if (allTestsPassed) {
      setJob('integration-tests', 'passed', `${passedChecks}/${testChecks.length} testes passaram`);
      log('success', `Todos os ${testChecks.length} testes de integração passaram!`);
    } else {
      setJob('integration-tests', 'failed', `${passedChecks}/${testChecks.length} testes passaram`);
      testChecks
        .filter(c => !c.passed)
        .forEach(c => log('error', `  ✗ [${c.component}] ${c.name}: ${c.details}`));
    }

    // =========================================================================
    // JOB 6: AI SPECIALIST FINAL VERDICT (HARD GATED ON TESTS!)
    // =========================================================================
    setJob('ai-verdict', 'running', `Consultando agente ${cfg.model} para parecer final SRE...`);
    const pipelinePassed = allRolloutsOk && allTestsPassed;

    let finalVerdictText = pipelinePassed
      ? `Implantação e validação concluídas com sucesso no cluster '${targetCluster}': ${rolloutResults.length} deployments saudáveis e ${passedChecks}/${testChecks.length} testes de integração aprovados.`
      : `A pipeline FALHOU nos testes de validação (${passedChecks}/${testChecks.length} testes passaram). Revise os itens com erro antes de considerar o ambiente pronto.`;

    try {
      log('info', `[LangChain] Solicitando parecer final ao modelo ${cfg.model}...`);
      const systemPrompt =
        'Você é um engenheiro SRE especialista em Kubernetes, Observabilidade, ChatOps e RabbitMQ. Resuma em português (3 a 5 linhas objetivas) o resultado final da pipeline com base nos rollouts e testes reais abaixo. Se pipelinePassed for false, explique claramente o que falhou e o próximo passo corretivo. Nunca diga que foi concluído com sucesso se pipelinePassed for false.';

      const verdictInput = JSON.stringify(
        {
          cluster: targetCluster,
          pipelinePassed,
          rollouts: rolloutResults,
          integrationTests: testChecks
        },
        null,
        2
      );

      const aiResp = await this.invokeLangChain(systemPrompt, verdictInput, log);
      if (!aiResp.skipped && aiResp.raw) {
        finalVerdictText = aiResp.raw;
        log('ai', `[Parecer Final ${cfg.model}] ${finalVerdictText}`);
      }
    } catch (err) {
      log('warn', `[LangChain] Falha ao gerar resumo textual com Ollama (${err.message}); usando parecer determinístico.`);
    }

    if (pipelinePassed) {
      setJob('ai-verdict', 'passed', 'Aprovado após 100% dos testes');
      log('success', '✅ PIPELINE CONCLUÍDA COM SUCESSO — todos os testes passaram!');
      const auditMeta = await persistAudit('PASSED', {
        planResult,
        tests: testChecks,
        rollouts: rolloutResults,
        verdict: finalVerdictText
      });
      emit({
        type: 'done',
        status: 'PASSED',
        verdict: finalVerdictText,
        checks: testChecks,
        rollouts: rolloutResults,
        audit: auditMeta
      });
    } else {
      setJob('ai-verdict', 'failed', 'Reprovado — nem todos os testes passaram');
      log('error', '❌ PIPELINE REPROVADA — a IA só conclui após 100% dos testes passarem.');
      const auditMeta = await persistAudit('FAILED', {
        planResult,
        tests: testChecks,
        rollouts: rolloutResults,
        verdict: finalVerdictText
      });
      emit({
        type: 'done',
        status: 'FAILED',
        verdict: finalVerdictText,
        checks: testChecks,
        rollouts: rolloutResults,
        audit: auditMeta
      });
    }
  }
}
