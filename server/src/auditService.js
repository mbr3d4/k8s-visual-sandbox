import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import yaml from 'js-yaml';

const execAsync = promisify(exec);

export const AUDIT_NAMESPACE = 'sandbox-audit';

const sanitizeLabel = (raw = '') =>
  String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .slice(0, 63) || 'unknown';

const formatIdTimestamp = (date = new Date()) => {
  const pad = n => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join('');
};

const summarizeClusterSnapshot = (resources = {}) => ({
  capturedAt: new Date().toISOString(),
  nodeCount: (resources.nodes || []).length,
  nodes: (resources.nodes || []).map(n => ({
    name: n.name,
    status: n.status,
    roles: n.roles || []
  })),
  namespaces: resources.namespaces || [],
  resourceCount: (resources.items || []).length,
  resources: (resources.items || []).map(i => ({
    kind: i.kind,
    namespace: i.namespace || 'default',
    name: i.name,
    status: i.status || 'Active',
    ...(i.kind === 'Deployment'
      ? {
          replicas: i.spec?.replicas ?? 1,
          image: i.spec?.template?.spec?.containers?.[0]?.image || ''
        }
      : {})
  }))
});

const buildHumanSummary = record => {
  const lines = [
    '========================================================================',
    `AUDITORIA K8S VISUAL SANDBOX — ${record.id}`,
    '========================================================================',
    `Cluster:     ${record.cluster}`,
    `Tipo:        ${String(record.type || '').toUpperCase()}`,
    `Status:      ${record.status}`,
    `Modelo IA:   ${record.model || '-'}`,
    `Início:      ${record.startedAt}`,
    `Fim:         ${record.finishedAt}`,
    `Duração:     ${record.durationMs} ms`,
    '',
    '--- ESTADO ANTES ---',
    `Nós: ${record.beforeState?.nodeCount ?? 0} | Namespaces: ${(record.beforeState?.namespaces || []).join(', ') || '-'} | Recursos: ${record.beforeState?.resourceCount ?? 0}`,
    ...(record.beforeState?.resources || []).map(
      r => `  • ${r.kind} ${r.namespace}/${r.name} (${r.status})`
    ),
    '',
    '--- O QUE FOI ALTERADO / PLANEJADO ---',
    ...(record.changes?.actions || []).map(
      a => `  ${a.action === 'create' ? '+' : a.action === 'update' ? '~' : '!'} ${a.kind} ${a.namespace}/${a.name} — ${a.reason}`
    ),
    ...(record.changes?.waves || []).map(
      w => `  [Onda ${w.wave} - ${w.title}]: ${(w.items || []).map(i => `${i.kind}/${i.name}`).join(', ')}`
    ),
    ...(record.changes?.techDebt || []).map(
      td => `  [Pendência Técnica] ${td.targetNamespace}/${td.targetName}: ${td.reason} ➔ ${td.autoFixAction}`
    ),
    '',
    '--- ESTADO DEPOIS ---',
    `Nós: ${record.afterState?.nodeCount ?? 0} | Namespaces: ${(record.afterState?.namespaces || []).join(', ') || '-'} | Recursos: ${record.afterState?.resourceCount ?? 0}`,
    ...(record.afterState?.resources || []).map(
      r => `  • ${r.kind} ${r.namespace}/${r.name} (${r.status})`
    ),
    '',
    '--- DECISÕES DA IA ---',
    ...(record.aiDecisions?.planReview
      ? [
          `Plan Veredito: ${record.aiDecisions.planReview.verdict}`,
          `Resumo Plan:   ${record.aiDecisions.planReview.summary}`
        ]
      : []),
    ...(record.aiDecisions?.advisorSummary
      ? [
          `Parecer Advisor: ${record.aiDecisions.advisorSummary.summary}`,
          `Ordem IA:        ${(record.aiDecisions.advisorSummary.installOrder || []).join(' -> ')}`
        ]
      : []),
    ...(record.aiDecisions?.finalVerdict
      ? [`Parecer Final: ${record.aiDecisions.finalVerdict}`]
      : []),
    ...(record.gitops
      ? [
          '',
          '--- GITOPS (GITEA + ARGOCD + KUSTOMIZE) ---',
          `Commit SHA:  ${record.gitops.commitSha || '-'}`,
          `ArgoCD Sync: ${record.gitops.syncStatus || '-'} / ${record.gitops.healthStatus || '-'}`,
          `Arquivos:    ${(record.gitops.files || []).join(', ') || '-'}`,
          ...(record.rollback ? [`Rollback:    revert ${record.rollback.revertCommitSha}`] : [])
        ]
      : []),
    '',
    '--- TELEMETRIA & AUDITORIA LLMOPS ---',
    ...(record.llmTelemetry
      ? [
          `Modelo:            ${record.llmTelemetry.model || '-'} (${record.llmTelemetry.baseUrl || '-'})`,
          `Invocado:          ${record.llmTelemetry.invoked ? 'SIM' : 'NÃO'}`,
          `Respondeu:         ${record.llmTelemetry.responded ? 'SIM' : 'NÃO'}`,
          `JSON Válido:       ${record.llmTelemetry.validJson ? 'SIM' : 'NÃO'}`,
          `Timeout:           ${record.llmTelemetry.timedOut ? 'SIM' : 'NÃO'}`,
          `Fallback Acionado: ${record.llmTelemetry.fallbackTriggered ? `SIM (${record.llmTelemetry.fallbackReason || 'motivo não informado'})` : 'NÃO'}`,
          `Latência Total:    ${record.llmTelemetry.totalLatencyMs ?? 0} ms`,
          `Tokens Estimados:  ~${record.llmTelemetry.totalEstimatedInputTokens ?? 0} in / ~${record.llmTelemetry.totalEstimatedOutputTokens ?? 0} out`,
          ...(record.llmTelemetry.suggestionOrigin
            ? [
                `Origem Sugestões:  IA=${record.llmTelemetry.suggestionOrigin.ollama ?? 0} | Determinístico=${record.llmTelemetry.suggestionOrigin.deterministic ?? 0} | Guardrails=${record.llmTelemetry.suggestionOrigin.hardGuardrails ?? 0} | Conexões IA=${record.llmTelemetry.suggestionOrigin.recommendedEdgesByAi ?? 0}`
              ]
            : []),
          ...(record.llmTelemetry.interactions || []).flatMap((ix, idx) => [
            `  [${idx + 1}] stage=${ix.stage} | invoked=${ix.invoked} | responded=${ix.responded} | validJson=${ix.validJson} | timedOut=${ix.timedOut} | fallback=${ix.fallbackTriggered} | latency=${ix.latencyMs}ms | estTokens=~${ix.estimatedInputTokens}in/${ix.estimatedOutputTokens}out${ix.fallbackReason ? ` | reason=${ix.fallbackReason}` : ''}`,
            ...(ix.rawStreamOutput
              ? [`      --- STREAM BRUTO (${ix.rawStreamOutput.length} chars) ---`, ix.rawStreamOutput.slice(0, 4000)]
              : [])
          ])
        ]
      : ['(Sem telemetria LLMOps registrada neste evento)']),
    '',
    '--- TESTES DE INTEGRAÇÃO ---',
    ...(record.tests || []).map(
      t => `  [${t.passed ? 'PASS' : 'FAIL'}] ${t.component} - ${t.name}: ${t.details}`
    ),
    '',
    '--- LOGS COMPLETOS ---',
    ...(record.logs || []).map(
      l => `[${l.timestamp}] [${String(l.level || 'info').toUpperCase()}] ${l.message}`
    )
  ];
  return lines.join('\n');
};

export class AuditService {
  constructor(clusterService) {
    this.clusterService = clusterService;
    this.auditBaseDir = path.resolve('./data/audit');
    this.init();
  }

  async init() {
    try {
      await fs.mkdir(this.auditBaseDir, { recursive: true });
    } catch (err) {
      console.error('Failed to create local audit dir:', err);
    }
  }

  static snapshot(resources) {
    return summarizeClusterSnapshot(resources);
  }

  async recordAudit(clusterName, payload) {
    const targetCluster = clusterName || this.clusterService.activeCluster || 'standalone';
    const now = new Date();
    const shortId = Math.random().toString(36).slice(2, 6);
    const typeSlug = sanitizeLabel(payload.type || 'event');
    const id = `audit-${formatIdTimestamp(now)}-${typeSlug}-${shortId}`;

    const record = {
      id,
      cluster: targetCluster,
      type: payload.type || 'event',
      status: payload.status || 'COMPLETED',
      model: payload.model || process.env.OLLAMA_MODEL || 'qwen38-davidau-iq2m',
      startedAt: payload.startedAt || now.toISOString(),
      finishedAt: payload.finishedAt || now.toISOString(),
      durationMs:
        payload.durationMs ??
        Math.max(
          0,
          new Date(payload.finishedAt || now).getTime() - new Date(payload.startedAt || now).getTime()
        ),
      beforeState: payload.beforeState || null,
      afterState: payload.afterState || null,
      changes: payload.changes || { actions: [], waves: [], techDebt: [], appliedLines: [] },
      validations: payload.validations || [],
      tests: payload.tests || [],
      rollouts: payload.rollouts || [],
      advisoriesByNode: payload.advisoriesByNode || null,
      aiDecisions: payload.aiDecisions || {},
      gitops: payload.gitops || null,
      rollback: payload.rollback || null,
      llmTelemetry: payload.llmTelemetry || null,
      logs: payload.logs || [],
      storage: {
        inCluster: false,
        namespace: AUDIT_NAMESPACE,
        configMapName: id,
        localFile: ''
      }
    };

    const summaryText = buildHumanSummary(record);

    // 1. Save in Kubernetes Cluster as a ConfigMap inside namespace 'sandbox-audit'
    let storedInCluster = false;
    let clusterError = null;
    if (targetCluster && targetCluster !== 'standalone') {
      try {
        const nsManifest = {
          apiVersion: 'v1',
          kind: 'Namespace',
          metadata: {
            name: AUDIT_NAMESPACE,
            labels: {
              'managed-by': 'k8s-visual-sandbox',
              'sandbox.io/purpose': 'audit-logs'
            }
          }
        };

        // Keep ConfigMap safely below Kubernetes 1MiB etcd limit
        let recordJson = JSON.stringify(record, null, 2);
        if (Buffer.byteLength(recordJson, 'utf-8') > 750 * 1024) {
          const trimmed = { ...record, logs: (record.logs || []).slice(-300) };
          recordJson = JSON.stringify(trimmed, null, 2);
        }

        const cmManifest = {
          apiVersion: 'v1',
          kind: 'ConfigMap',
          metadata: {
            name: id,
            namespace: AUDIT_NAMESPACE,
            labels: {
              'app.kubernetes.io/managed-by': 'k8s-visual-sandbox',
              'sandbox.io/audit-log': 'true',
              'sandbox.io/cluster': sanitizeLabel(targetCluster),
              'sandbox.io/type': typeSlug,
              'sandbox.io/status': sanitizeLabel(record.status)
            },
            annotations: {
              'sandbox.io/started-at': record.startedAt,
              'sandbox.io/finished-at': record.finishedAt,
              'sandbox.io/model': String(record.model || ''),
              'sandbox.io/duration-ms': String(record.durationMs)
            }
          },
          data: {
            'record.json': recordJson,
            'summary.txt': summaryText
          }
        };

        const bundleYaml = [yaml.dump(nsManifest, { indent: 2 }), yaml.dump(cmManifest, { indent: 2 })].join('---\n');
        await this.clusterService.deployManifests(targetCluster, bundleYaml);
        storedInCluster = true;
      } catch (err) {
        clusterError = err.message;
        console.warn(`[AuditService] Não foi possível gravar no cluster '${targetCluster}':`, err.message);
      }
    }

    // 2. Mirror locally as organized JSON file: server/data/audit/<cluster>/<id>.json
    let localFile = '';
    try {
      const clusterDir = path.join(this.auditBaseDir, sanitizeLabel(targetCluster));
      await fs.mkdir(clusterDir, { recursive: true });
      localFile = path.join(clusterDir, `${id}.json`);
      record.storage = {
        inCluster: storedInCluster,
        namespace: AUDIT_NAMESPACE,
        configMapName: id,
        localFile,
        ...(clusterError ? { clusterError } : {})
      };
      await fs.writeFile(localFile, JSON.stringify(record, null, 2), 'utf-8');
    } catch (err) {
      console.warn('[AuditService] Falha ao gravar espelho local:', err.message);
    }

    return {
      id,
      cluster: targetCluster,
      inCluster: storedInCluster,
      namespace: AUDIT_NAMESPACE,
      configMapName: id,
      localFile,
      kubectlCommand: `kubectl get cm ${id} -n ${AUDIT_NAMESPACE} --context kind-${targetCluster} -o jsonpath='{.data.summary\\.txt}'`
    };
  }

  async listAudits(clusterName) {
    const targetCluster = clusterName || this.clusterService.activeCluster;
    const byId = new Map();

    // 1. Primary source: Read directly from Kubernetes cluster namespace 'sandbox-audit'
    if (targetCluster) {
      try {
        const context = `kind-${targetCluster}`;
        const { stdout } = await execAsync(
          `kubectl get configmaps -n ${AUDIT_NAMESPACE} -l sandbox.io/audit-log=true --context ${context} -o json`,
          { maxBuffer: 20 * 1024 * 1024 }
        );
        const data = JSON.parse(stdout || '{}');
        (data.items || []).forEach(cm => {
          try {
            const parsed = JSON.parse(cm.data?.['record.json'] || '{}');
            if (parsed.id) {
              byId.set(parsed.id, {
                id: parsed.id,
                cluster: parsed.cluster || targetCluster,
                type: parsed.type,
                status: parsed.status,
                model: parsed.model,
                startedAt: parsed.startedAt,
                finishedAt: parsed.finishedAt,
                durationMs: parsed.durationMs,
                beforeCount: parsed.beforeState?.resourceCount ?? 0,
                afterCount: parsed.afterState?.resourceCount ?? parsed.beforeState?.resourceCount ?? 0,
                changesCount: (parsed.changes?.actions || []).length,
                techDebtCount: (parsed.changes?.techDebt || []).length,
                testsTotal: (parsed.tests || []).length,
                testsPassed: (parsed.tests || []).filter(t => t.passed).length,
                logsCount: (parsed.logs || []).length,
                verdictPreview:
                  parsed.aiDecisions?.finalVerdict ||
                  parsed.aiDecisions?.planReview?.summary ||
                  parsed.aiDecisions?.advisorSummary?.summary ||
                  '',
                inCluster: true,
                namespace: AUDIT_NAMESPACE,
                configMapName: cm.metadata.name
              });
            }
          } catch {}
        });
      } catch {
        // Namespace may not exist yet on a fresh cluster
      }
    }

    // 2. Merge local JSON mirror records (in case cluster wasn't reachable or for backup visibility)
    if (targetCluster) {
      try {
        const clusterDir = path.join(this.auditBaseDir, sanitizeLabel(targetCluster));
        const files = await fs.readdir(clusterDir);
        for (const file of files) {
          if (!file.endsWith('.json')) continue;
          const id = file.replace(/\.json$/, '');
          if (byId.has(id)) continue;
          try {
            const raw = await fs.readFile(path.join(clusterDir, file), 'utf-8');
            const parsed = JSON.parse(raw);
            byId.set(parsed.id, {
              id: parsed.id,
              cluster: parsed.cluster || targetCluster,
              type: parsed.type,
              status: parsed.status,
              model: parsed.model,
              startedAt: parsed.startedAt,
              finishedAt: parsed.finishedAt,
              durationMs: parsed.durationMs,
              beforeCount: parsed.beforeState?.resourceCount ?? 0,
              afterCount: parsed.afterState?.resourceCount ?? parsed.beforeState?.resourceCount ?? 0,
              changesCount: (parsed.changes?.actions || []).length,
              techDebtCount: (parsed.changes?.techDebt || []).length,
              testsTotal: (parsed.tests || []).length,
              testsPassed: (parsed.tests || []).filter(t => t.passed).length,
              logsCount: (parsed.logs || []).length,
              verdictPreview:
                parsed.aiDecisions?.finalVerdict ||
                parsed.aiDecisions?.planReview?.summary ||
                parsed.aiDecisions?.advisorSummary?.summary ||
                '',
              inCluster: false,
              namespace: AUDIT_NAMESPACE,
              configMapName: parsed.id
            });
          } catch {}
        }
      } catch {}
    }

    return Array.from(byId.values()).sort((a, b) =>
      String(b.startedAt || '').localeCompare(String(a.startedAt || ''))
    );
  }

  async getAudit(clusterName, auditId) {
    const targetCluster = clusterName || this.clusterService.activeCluster;

    // 1. Try reading directly from cluster ConfigMap in sandbox-audit
    if (targetCluster) {
      try {
        const context = `kind-${targetCluster}`;
        const { stdout } = await execAsync(
          `kubectl get configmap ${auditId} -n ${AUDIT_NAMESPACE} --context ${context} -o json`,
          { maxBuffer: 10 * 1024 * 1024 }
        );
        const cm = JSON.parse(stdout || '{}');
        if (cm.data?.['record.json']) {
          const parsed = JSON.parse(cm.data['record.json']);
          return {
            ...parsed,
            summaryText: cm.data['summary.txt'] || buildHumanSummary(parsed),
            storage: {
              ...(parsed.storage || {}),
              inCluster: true,
              namespace: AUDIT_NAMESPACE,
              configMapName: cm.metadata.name
            }
          };
        }
      } catch {}
    }

    // 2. Fallback to local JSON mirror
    if (targetCluster) {
      const localPath = path.join(this.auditBaseDir, sanitizeLabel(targetCluster), `${auditId}.json`);
      const raw = await fs.readFile(localPath, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        ...parsed,
        summaryText: buildHumanSummary(parsed)
      };
    }

    throw new Error(`Registro de auditoria '${auditId}' não encontrado.`);
  }
}
