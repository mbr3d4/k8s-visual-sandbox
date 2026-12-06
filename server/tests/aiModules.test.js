import test from 'node:test';
import assert from 'node:assert/strict';
import { AiPipelineService } from '../src/aiPipeline.js';
import {
  normalizeChannelSlug,
  levenshteinDistance,
  stripThinkTags,
  extractJsonBlock
} from '../src/ai/utils.js';
import { analyzePlan, buildDeploymentWaves } from '../src/ai/planAnalyzer.js';
import { summarizeLlmTelemetry } from '../src/ai/llmClient.js';
import { gitopsService } from '../src/gitopsService.js';

test('AiPipelineService Facade expõe todos os contratos públicos', () => {
  const svc = new AiPipelineService({}, null);
  const expectedMethods = [
    'getConfig',
    'getStatus',
    'createLlm',
    'invokeLangChain',
    'analyzePlan',
    'buildDeploymentWaves',
    'detectTechnicalDebt',
    'getRocketChatChannels',
    'analyzeRocketChatChannels',
    'applyChannelTypoRemapsToDocs',
    'reconcileRocketChatChannels',
    'reconcileTechnicalDebt',
    'adviseTopology',
    'inferActionForAdvisory',
    'adviseTopologyStream',
    'analyzePodLogs',
    'chatWithSandbox',
    'validateManualYaml',
    'runWithRetry',
    'runIntegrationTests',
    'runPipeline'
  ];
  for (const method of expectedMethods) {
    assert.equal(typeof svc[method], 'function', `Método '${method}' deve existir na Facade`);
  }
});

test('ai/utils: normalizeChannelSlug, levenshteinDistance, stripThinkTags e extractJsonBlock', () => {
  assert.equal(normalizeChannelSlug('#Alertas Críticos!'), 'alertas-criticos');
  assert.equal(levenshteinDistance('alertas-criticos', 'alerta-criticos'), 1);
  assert.equal(stripThinkTags('<think>raciocinio interno</think>Resposta final'), 'Resposta final');
  assert.deepEqual(
    extractJsonBlock('<think>ok</think>```json\n{"status":"ok","count":3}\n```'),
    { status: 'ok', count: 3 }
  );
});

test('ai/planAnalyzer: buildDeploymentWaves ordena Namespace -> Dados -> Apps', () => {
  const docs = [
    { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'rocketchat', namespace: 'chatops' } },
    { apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'chatops' } },
    { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'mongodb', namespace: 'chatops' } }
  ];
  const waves = buildDeploymentWaves(docs);
  assert.ok(waves.length >= 2, 'Deve organizar em múltiplas ondas por dependência');
  const firstWaveKinds = waves[0].docs.map(d => d.kind);
  assert.ok(firstWaveKinds.includes('Namespace'), 'Namespace deve estar na primeira onda');
});

test('ai/planAnalyzer: analyzePlan detecta criação, atualização e YAML inválido', () => {
  const svc = new AiPipelineService({}, null);
  const validYaml = `apiVersion: v1
kind: Namespace
metadata:
  name: demo
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api-app
  namespace: demo
spec:
  replicas: 1
  selector:
    matchLabels:
      app: api-app
  template:
    metadata:
      labels:
        app: api-app
    spec:
      containers:
        - name: api
          image: nginx:alpine
          ports:
            - containerPort: 80
`;
  const existing = { namespaces: ['demo'], items: [{ kind: 'Namespace', name: 'demo', namespace: 'cluster' }] };
  const result = svc.analyzePlan(validYaml, existing, []);
  assert.equal(result.passed, true);
  assert.equal(result.blockers.length, 0);
  assert.ok(result.actions.some(a => a.kind === 'Deployment' && a.name === 'api-app' && a.action === 'create'));
  assert.ok(result.actions.some(a => a.kind === 'Namespace' && a.name === 'demo'));

  const brokenResult = svc.analyzePlan('kind: Deployment\n  bad: [unclosed', { items: [] }, []);
  assert.equal(brokenResult.passed, false);
  assert.ok(brokenResult.blockers.length > 0);
});

test('ai/validators: validateManualYaml rejeita YAML sintaticamente inválido', async () => {
  const svc = new AiPipelineService({}, null);
  const res = await svc.validateManualYaml({
    nodeId: 'n1',
    editedYaml: 'apiVersion: v1\nkind: Service\n  broken: [',
    nodes: [{ id: 'n1', data: { name: 'svc-1', type: 'service', namespace: 'default' } }],
    edges: []
  });
  assert.equal(res.valid, false);
});

test('gitopsService: getGitOpsStatus retorna estado seguro quando sem cluster', async () => {
  const st = await gitopsService.getGitOpsStatus(null);
  assert.equal(st.installed, false);
  assert.equal(st.giteaReady, false);
  assert.equal(st.argocdReady, false);
});

test('gitopsService: classifyManifestDomain organiza recursos nas pastas semânticas Kustomize', () => {
  assert.equal(gitopsService.classifyManifestDomain({ kind: 'Namespace', metadata: { name: 'demo' } }), 'platform');
  assert.equal(gitopsService.classifyManifestDomain({ kind: 'HTTPRoute', metadata: { name: 'api', namespace: 'default' } }), 'networking');
  assert.equal(gitopsService.classifyManifestDomain({ kind: 'PrometheusRule', metadata: { name: 'rules', namespace: 'monitoring' } }), 'observability');
  assert.equal(gitopsService.classifyManifestDomain({ kind: 'Deployment', metadata: { name: 'rabbitmq-broker', namespace: 'messaging' } }), 'messaging');
  assert.equal(gitopsService.classifyManifestDomain({ kind: 'Deployment', metadata: { name: 'rocketchat', namespace: 'chatops' } }), 'chatops');
  assert.equal(gitopsService.classifyManifestDomain({ kind: 'Deployment', metadata: { name: 'minha-api', namespace: 'default' } }), 'apps');
});

test('ai/advisors: infraestrutura nativa evita falso positivo de Service mas envia sinais reais de Observabilidade e HTTPRoute para a IA', async () => {
  const fakeClusterService = {
    activeCluster: null,
    getClusterResources: async () => ({ items: [], namespaces: [], nodes: [] })
  };
  const svc = new AiPipelineService(fakeClusterService, null);
  const nativeNodes = [
    { id: 'gw-1', data: { type: 'gateway', name: 'sandbox-gateway', namespace: 'kgateway-system' } },
    { id: 'git-1', data: { type: 'deployment', name: 'gitea', namespace: 'gitops-system', port: 3000 } },
    { id: 'argo-1', data: { type: 'deployment', name: 'argocd-server', namespace: 'argocd', port: 8080 } }
  ];
  const res = await svc.adviseTopology({ cluster: null, nodes: nativeNodes, edges: [], useLlm: false });
  const allFindings = Object.values(res.advisoriesByNode || {}).flat();
  assert.equal(
    allFindings.some(f => f.title.toLowerCase().includes('service ausente')),
    false,
    'Infraestrutura nativa não deve acusar Service ausente'
  );
  assert.ok(
    allFindings.some(f => f.action?.payload?.stackId === 'observability-full'),
    'Deve enviar sinal candidato de Observabilidade para a IA decidir'
  );
  assert.ok(
    allFindings.some(f => f.action?.type === 'create-httproute'),
    'Deve enviar sinal candidato de exposição HTTPRoute via sandbox-gateway para a IA decidir'
  );
});

test('ai/llmClient: summarizeLlmTelemetry consolida invocação, resposta, timeout, fallback e origem das sugestões', () => {
  const summary = summarizeLlmTelemetry(
    [
      {
        stage: 'advise-topology-stream',
        model: 'qwen38-davidau-iq2m',
        baseUrl: 'http://127.0.0.1:11434',
        invoked: true,
        responded: false,
        validJson: false,
        timedOut: true,
        fallbackTriggered: true,
        fallbackReason: 'Timeout do modelo (120000ms)',
        latencyMs: 120000,
        estimatedInputTokens: 900,
        estimatedOutputTokens: 0
      }
    ],
    {
      model: 'qwen38-davidau-iq2m',
      baseUrl: 'http://127.0.0.1:11434',
      suggestionOrigin: { ollama: 0, deterministic: 3, hardGuardrails: 1, recommendedEdgesByAi: 0 }
    }
  );
  assert.equal(summary.invoked, true);
  assert.equal(summary.responded, false);
  assert.equal(summary.validJson, false);
  assert.equal(summary.timedOut, true);
  assert.equal(summary.fallbackTriggered, true);
  assert.equal(summary.fallbackReason, 'Timeout do modelo (120000ms)');
  assert.equal(summary.suggestionOrigin.deterministic, 3);
  assert.equal(summary.totalLatencyMs, 120000);
});

test('ai/planAnalyzer: classifica namespaces nativos já existentes (allNamespaces) como update e apenas novos como create', () => {
  const svc = new AiPipelineService({}, null);
  const planYaml = `apiVersion: v1
kind: Namespace
metadata:
  name: argocd
---
apiVersion: v1
kind: Namespace
metadata:
  name: gitops-system
---
apiVersion: v1
kind: Namespace
metadata:
  name: kgateway-system
---
apiVersion: v1
kind: Namespace
metadata:
  name: chatops
`;
  const existing = {
    namespaces: ['default'],
    allNamespaces: ['default', 'argocd', 'gitops-system', 'kgateway-system'],
    items: []
  };
  const res = svc.analyzePlan(planYaml, existing, []);
  const byName = Object.fromEntries(res.actions.map(a => [a.name, a.action]));
  assert.equal(byName['argocd'], 'update');
  assert.equal(byName['gitops-system'], 'update');
  assert.equal(byName['kgateway-system'], 'update');
  assert.equal(byName['chatops'], 'create');
});
