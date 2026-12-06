import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { ClusterService } from './clusterService.js';
import { AuditService } from './auditService.js';
import { AiPipelineService } from './aiPipeline.js';
import {
  getMultiClusterTopology,
  connectClusters,
  disconnectClusters,
  testCrossClusterLink
} from './multiClusterService.js';
import { gitopsService } from './gitopsService.js';

const execAsync = promisify(exec);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 4000;
const clusterService = new ClusterService();
const auditService = new AuditService(clusterService);
const aiPipeline = new AiPipelineService(clusterService, auditService);

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Health and Environment
app.get('/api/health', async (req, res) => {
  const env = await clusterService.checkEnvironment();
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: env
  });
});

// Cluster Routes
app.get('/api/clusters', async (req, res) => {
  try {
    const clusters = await clusterService.listClusters();
    res.json({ clusters, active: clusterService.activeCluster });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/clusters', async (req, res) => {
  try {
    const { name, workers, configYaml, installKgateway = true, installGitOps = true } = req.body;
    const result = await clusterService.createCluster(name, {
      workers,
      configYaml,
      installKgateway,
      installGitOps
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/clusters/:name', async (req, res) => {
  try {
    const result = await clusterService.deleteCluster(req.params.name);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/clusters/:name/active', (req, res) => {
  const result = clusterService.setActiveCluster(req.params.name);
  res.json(result);
});

app.post('/api/clusters/:name/kgateway', async (req, res) => {
  try {
    const result = await clusterService.installKgateway(req.params.name);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GitOps (Gitea + ArgoCD) Routes
app.get('/api/clusters/:name/gitops', async (req, res) => {
  try {
    const history = await gitopsService.getHistory(req.params.name);
    res.json(history);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/clusters/:name/gitops/install', async (req, res) => {
  try {
    const result = await gitopsService.installGitOps(req.params.name);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/clusters/:name/gitops/rollback', async (req, res) => {
  try {
    const { commitSha, reason } = req.body || {};
    const result = await gitopsService.rollbackCommit({
      clusterName: req.params.name,
      commitSha,
      reason: reason || 'Rollback solicitado pelo operador via Safety Gate'
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/clusters/:name/resources', async (req, res) => {
  try {
    const namespace = req.query.namespace || 'all';
    const resources = await clusterService.getClusterResources(req.params.name, namespace);
    res.json(resources);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/clusters/:name/logs', async (req, res) => {
  try {
    const { namespace, target } = req.query;
    const logs = await clusterService.getLogs(req.params.name, { namespace, target });
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/clusters/:name/describe', async (req, res) => {
  try {
    const { namespace, target, type } = req.query;
    const data = await clusterService.describeResource(req.params.name, { namespace, target, nodeType: type });
    res.json(data);
  } catch (err) {
    res.status(500).json({ exists: false, error: err.message });
  }
});

app.get('/api/clusters/:name/network', async (req, res) => {
  try {
    const { namespace, service } = req.query;
    const net = await clusterService.getNetworkDetails(req.params.name, { namespace, serviceName: service });
    res.json(net);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/clusters/:name/scale', async (req, res) => {
  try {
    const { namespace, deployment, replicas } = req.body;
    const result = await clusterService.scaleDeployment(req.params.name, { namespace, deploymentName: deployment, replicas });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/clusters/:name/config', async (req, res) => {
  try {
    const { namespace, name, kind } = req.query;
    const config = await clusterService.getConfigDetails(req.params.name, { namespace, configName: name, kind });
    res.json(config);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Live Cluster Access Endpoints, URLs & Credentials + Managed Port-Forward
app.get('/api/clusters/:name/endpoints', async (req, res) => {
  try {
    const result = await clusterService.getClusterEndpoints(req.params.name);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/clusters/:name/port-forward', async (req, res) => {
  try {
    const { namespace, service, targetPort, localPort } = req.body;
    const result = await clusterService.startPortForward(req.params.name, {
      namespace,
      service,
      targetPort,
      localPort
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/clusters/:name/port-forward', (req, res) => {
  const { key } = req.body || req.query;
  const result = clusterService.stopPortForward(key);
  res.json(result);
});

// Deploy Topology Manifests (with automatic in-cluster audit logging)
app.post('/api/deploy', async (req, res) => {
  const startedAt = new Date().toISOString();
  const { cluster, manifests } = req.body;
  const targetCluster = cluster || clusterService.activeCluster;
  if (!manifests) {
    return res.status(400).json({ error: 'Manifestos YAML são obrigatórios.' });
  }

  let beforeSnapshot = null;
  try {
    if (targetCluster) {
      const beforeRes = await clusterService.getClusterResources(targetCluster, 'all');
      beforeSnapshot = AuditService.snapshot(beforeRes);
    }
    const result = await clusterService.deployManifests(targetCluster, manifests);
    let afterSnapshot = beforeSnapshot;
    if (targetCluster) {
      const afterRes = await clusterService.getClusterResources(targetCluster, 'all');
      afterSnapshot = AuditService.snapshot(afterRes);
    }
    const audit = await auditService.recordAudit(targetCluster, {
      type: 'deploy',
      status: 'PASSED',
      startedAt,
      finishedAt: new Date().toISOString(),
      beforeState: beforeSnapshot,
      afterState: afterSnapshot,
      changes: {
        actions: [],
        waves: [],
        techDebt: [],
        appliedLines: result.details || []
      },
      logs: (result.details || []).map(line => ({
        timestamp: new Date().toISOString(),
        level: 'info',
        message: `kubectl apply ➔ ${line}`
      }))
    });
    res.json({ ...result, audit });
  } catch (err) {
    if (targetCluster) {
      await auditService.recordAudit(targetCluster, {
        type: 'deploy',
        status: 'FAILED',
        startedAt,
        finishedAt: new Date().toISOString(),
        beforeState: beforeSnapshot,
        afterState: beforeSnapshot,
        logs: [{ timestamp: new Date().toISOString(), level: 'error', message: err.message }]
      }).catch(() => {});
    }
    res.status(500).json({ error: err.message });
  }
});

// ============================================================================
// AUDIT LOGS ROUTES (Stored in Cluster Namespace 'sandbox-audit' + Local JSON)
// ============================================================================
app.get('/api/audits', async (req, res) => {
  try {
    const cluster = req.query.cluster || clusterService.activeCluster;
    const items = await auditService.listAudits(cluster);
    res.json({
      cluster,
      namespace: 'sandbox-audit',
      total: items.length,
      items
    });
  } catch (err) {
    res.status(500).json({ error: err.message, items: [] });
  }
});

app.get('/api/audits/:id', async (req, res) => {
  try {
    const cluster = req.query.cluster || clusterService.activeCluster;
    const record = await auditService.getAudit(cluster, req.params.id);
    res.json(record);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// Topologies Save/Load
app.get('/api/topologies', async (req, res) => {
  const topologies = await clusterService.listTopologies();
  res.json(topologies);
});

app.post('/api/topologies', async (req, res) => {
  try {
    const { name, nodes, edges } = req.body;
    const saved = await clusterService.saveTopology(name || 'Nova Topologia', { nodes, edges });
    res.json(saved);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ============================================================================
// AI AGENT & PIPELINE ROUTES (LangChain + Ollama via .env)
// ============================================================================
app.get('/api/ai/status', async (req, res) => {
  try {
    const status = await aiPipeline.getStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ online: false, error: err.message });
  }
});

app.post('/api/ai/advise', async (req, res) => {
  try {
    const { cluster, nodes = [], edges = [], triggerNodeId = null, useLlm = false } = req.body || {};
    const result = await aiPipeline.adviseTopology({
      cluster: cluster || clusterService.activeCluster,
      nodes,
      edges,
      triggerNodeId,
      useLlm: Boolean(useLlm)
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message, advisoriesByNode: {} });
  }
});

app.post('/api/ai/validate-yaml', async (req, res) => {
  try {
    const { nodeId, editedYaml = '', nodes = [], edges = [] } = req.body || {};
    const result = await aiPipeline.validateManualYaml({
      nodeId,
      editedYaml,
      nodes,
      edges
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ valid: false, errors: [err.message], warnings: [], impacts: [], propagations: [], syncedNodeData: {} });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { cluster, message = '', nodes = [], edges = [] } = req.body || {};
    const result = await aiPipeline.chatWithSandbox({
      cluster: cluster || clusterService.activeCluster,
      message,
      nodes,
      edges
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ reply: `Erro no Chat IA: ${err.message}`, actions: [], clientCommand: null });
  }
});

app.post('/api/ai/analyze-logs', async (req, res) => {
  try {
    const { cluster, namespace = 'default', target = '', logs = '', mode = 'logs' } = req.body || {};
    const result = await aiPipeline.analyzePodLogs({
      cluster: cluster || clusterService.activeCluster,
      namespace,
      target,
      logs,
      mode
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ status: 'error', summary: `Erro ao analisar: ${err.message}`, findings: [] });
  }
});

app.post('/api/ai/advise-stream', async (req, res) => {
  const { cluster, nodes = [], edges = [], triggerNodeId = null, useLlm = true } = req.body || {};

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const emit = event => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  try {
    await aiPipeline.adviseTopologyStream(
      {
        cluster: cluster || clusterService.activeCluster,
        nodes,
        edges,
        triggerNodeId,
        useLlm: Boolean(useLlm)
      },
      emit
    );
  } catch (err) {
    emit({
      type: 'log',
      timestamp: new Date().toISOString(),
      level: 'error',
      message: `Erro na avaliação IA: ${err.message}`
    });
    emit({ type: 'done', advisoriesByNode: {}, aiSummary: null, error: err.message });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/ai/pipeline', async (req, res) => {
  const {
    cluster,
    manifests,
    nodes = [],
    edges = [],
    mode = 'full',
    deployStrategy = 'auto',
    autoRollback = false
  } = req.body || {};

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const emit = event => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  try {
    await aiPipeline.runPipeline(
      {
        cluster: cluster || clusterService.activeCluster,
        manifestsYaml: manifests || '',
        nodes,
        edges,
        mode,
        deployStrategy,
        autoRollback
      },
      emit
    );
  } catch (err) {
    emit({
      type: 'log',
      timestamp: new Date().toISOString(),
      level: 'error',
      message: `Erro inesperado na pipeline: ${err.message}`
    });
    emit({ type: 'done', status: 'FAILED', reason: err.message });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// ============================================================================
// EMBEDDED KUBECTL TERMINAL ROUTE
// ============================================================================
app.post('/api/terminal/exec', async (req, res) => {
  const { command = '', cluster, autoContext = true } = req.body || {};
  const trimmed = String(command).trim();

  if (!trimmed) {
    return res.status(400).json({ error: 'Comando vazio.' });
  }

  // Allowlist safe K8s / Sandbox CLI prefixes
  const allowedPrefixes = ['kubectl', 'kind', 'helm', 'docker ps', 'ollama list', 'ollama ps'];
  const isAllowed = allowedPrefixes.some(
    prefix => trimmed === prefix || trimmed.startsWith(`${prefix} `)
  );

  if (!isAllowed) {
    return res.status(400).json({
      error:
        'Apenas comandos kubectl, kind, helm, "docker ps" e "ollama list/ps" são permitidos no terminal embarcado.'
    });
  }

  // Block dangerous shell metacharacters that chain arbitrary commands (keep single pipes for grep/head/tail)
  if (/[;&`$()]/.test(trimmed)) {
    return res.status(400).json({
      error: 'Operadores de encadeamento (;, &&, `, $()) não são permitidos por segurança. Use comandos kubectl diretos (pipes simples com | são permitidos).'
    });
  }

  let finalCmd = trimmed;
  const targetCluster = cluster || clusterService.activeCluster;
  if (
    autoContext &&
    targetCluster &&
    trimmed.startsWith('kubectl ') &&
    !trimmed.includes('--context') &&
    !trimmed.startsWith('kubectl config')
  ) {
    const pipeIdx = trimmed.indexOf('|');
    if (pipeIdx === -1) {
      finalCmd = `${trimmed} --context kind-${targetCluster}`;
    } else {
      const left = trimmed.slice(0, pipeIdx).trim();
      const right = trimmed.slice(pipeIdx);
      finalCmd = `${left} --context kind-${targetCluster} ${right}`;
    }
  }

  const startedAt = Date.now();
  try {
    const { stdout, stderr } = await execAsync(finalCmd, {
      timeout: 30000,
      maxBuffer: 5 * 1024 * 1024
    });
    res.json({
      ok: true,
      executedCommand: finalCmd,
      stdout: stdout || '',
      stderr: stderr || '',
      durationMs: Date.now() - startedAt
    });
  } catch (err) {
    res.json({
      ok: false,
      executedCommand: finalCmd,
      stdout: err.stdout || '',
      stderr: err.stderr || err.message,
      exitCode: err.code ?? 1,
      durationMs: Date.now() - startedAt
    });
  }
});

// === MULTI-CLUSTER (Gateway API / kgateway Cross-Cluster) ===
app.get('/api/multicluster/topology', async (req, res) => {
  try {
    const topo = await getMultiClusterTopology(clusterService);
    res.json(topo);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/multicluster/connect', async (req, res) => {
  try {
    const result = await connectClusters(clusterService, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/multicluster/disconnect', async (req, res) => {
  try {
    const result = await disconnectClusters(clusterService, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/multicluster/test', async (req, res) => {
  try {
    const result = await testCrossClusterLink(clusterService, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Serve static frontend build if present
const clientDist = path.resolve(__dirname, '../../client/dist');
app.use(express.static(clientDist));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(clientDist, 'index.html'), err => {
    if (err) res.status(404).json({ error: 'Frontend not built yet. Use Vite dev server.' });
  });
});

app.listen(port, () => {
  console.log(`🚀 K8s Visual Sandbox Server rodando na porta ${port}`);
});
