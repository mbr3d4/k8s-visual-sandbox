import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import ReactFlow, {
  Node,
  Edge,
  addEdge,
  Background,
  Controls,
  Connection,
  useNodesState,
  useEdgesState,
  ReactFlowProvider,
  ReactFlowInstance,
  BackgroundVariant
} from 'reactflow';
import 'reactflow/dist/style.css';
import yaml from 'js-yaml';

import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { CustomNode } from './nodes/CustomNode';
import { InspectorModal } from './components/InspectorModal';
import { YamlModal } from './components/YamlModal';
import { ClusterModal } from './components/ClusterModal';
import { DeployResultModal } from './components/DeployResultModal';
import { TriggerModal, TriggerType } from './components/TriggerModal';
import { StacksModal } from './components/StacksModal';
import { MultiClusterModal } from './components/MultiClusterModal';
import { AiPipelineDrawer, ChannelTypoFix } from './components/AiPipelineDrawer';
import { AiAdvisorModal, AiAdvisorReport, AdvisorStep, AdvisorLog, LiveAiStream } from './components/AiAdvisorModal';
import { AuditModal } from './components/AuditModal';
import { AccessPortalModal } from './components/AccessPortalModal';
import { KubectlTerminal } from './components/KubectlTerminal';
import { AiChatDrawer } from './components/AiChatDrawer';
import { compileTopology, CompilationResult } from './engine/compiler';
import { generateSmartEdges, findSuggestionsForNode, ConnectionSuggestion } from './engine/autoConnector';
import { computeAutoLayout } from './engine/autoLayout';
import { buildStackNodes } from './engine/stacks';
import { ClusterInfo, ComponentDefinition, CardAdvisory, CardAdvisoryAction, ClusterEndpoint } from './types';
import { Layers, DownloadCloud, Zap, RefreshCw, Plus, Bot, Sparkles, Loader2, LayoutGrid } from 'lucide-react';

const nodeTypes = {
  custom: CustomNode
};

const formatK8sMemory = (rawMem?: string): string => {
  if (!rawMem) return '8 GiB';
  if (rawMem.endsWith('Ki')) {
    const gib = Math.round((parseInt(rawMem, 10) / (1024 * 1024)) * 10) / 10;
    return `${gib} GiB`;
  }
  return rawMem;
};

export const AppContent: React.FC = () => {
  const reactFlowWrapper = useRef<HTMLDivElement>(null);

  const [nodes, setNodes, onNodesChange] = useNodesState<any>([]);
  const [edges, setEdges, onEdgesStateChange] = useEdgesState<any>([]);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);

  // Modals & Active Selections
  const [selectedNode, setSelectedNode] = useState<Node | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'props' | 'yaml' | 'suggestions'>('props');
  const [advisoriesByNode, setAdvisoriesByNode] = useState<Record<string, CardAdvisory[]>>({});
  const [isEvaluatingAi, setIsEvaluatingAi] = useState(false);
  const [aiAdvisorReport, setAiAdvisorReport] = useState<AiAdvisorReport | null>(null);
  const [advisorSteps, setAdvisorSteps] = useState<AdvisorStep[]>([]);
  const [advisorLogs, setAdvisorLogs] = useState<AdvisorLog[]>([]);
  const [advisorLiveStream, setAdvisorLiveStream] = useState<LiveAiStream | null>(null);
  const [isAdvisorModalOpen, setIsAdvisorModalOpen] = useState(false);
  const advisorReqRef = useRef(0);
  const [isYamlModalOpen, setIsYamlModalOpen] = useState(false);
  const [isClusterModalOpen, setIsClusterModalOpen] = useState(false);
  const [isMultiClusterOpen, setIsMultiClusterOpen] = useState(false);
  const [multiClusterLinksCount, setMultiClusterLinksCount] = useState(0);
  const [isStacksModalOpen, setIsStacksModalOpen] = useState(false);
  const [isAiPipelineOpen, setIsAiPipelineOpen] = useState(false);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isAccessModalOpen, setIsAccessModalOpen] = useState(false);
  const [focusAccessServiceId, setFocusAccessServiceId] = useState<string | null>(null);
  const [clusterEndpoints, setClusterEndpoints] = useState<ClusterEndpoint[]>([]);
  const [clusterNodeIp, setClusterNodeIp] = useState<string | null>(null);
  const [isLoadingEndpoints, setIsLoadingEndpoints] = useState(false);
  const [aiInitialMode, setAiInitialMode] = useState<'plan' | 'full' | 'verify' | null>(null);
  const [deployResult, setDeployResult] = useState<any>(null);
  const [isDeploying, setIsDeploying] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncInfo, setLastSyncInfo] = useState<string | null>(null);

  // Trigger Modal (Logs, Net, Scale, Config)
  const [triggerState, setTriggerState] = useState<{
    isOpen: boolean;
    type: TriggerType | null;
    nodeData: any;
  }>({
    isOpen: false,
    type: null,
    nodeData: null
  });

  // Clusters
  const [clusters, setClusters] = useState<ClusterInfo[]>([]);
  const [activeCluster, setActiveCluster] = useState<string | null>(null);
  const syncedClusterRef = useRef<string | null>(null);

  // Compilation
  const [compilation, setCompilation] = useState<CompilationResult>(() =>
    compileTopology([], [])
  );

  // Handler for trigger pill buttons (Logs, Net, Scale, Config)
  const handleTrigger = useCallback((type: TriggerType, nodeData: any) => {
    setTriggerState({
      isOpen: true,
      type,
      nodeData
    });
  }, []);

  // Handler for viewing individual YAML
  const handleViewNodeYaml = useCallback(
    (nodeId: string) => {
      setNodes(currentNodes => {
        const node = currentNodes.find(n => n.id === nodeId);
        if (node) {
          setInspectorTab('yaml');
          setSelectedNode(node);
        }
        return currentNodes;
      });
    },
    [setNodes]
  );

  // Handler for clicking the Sparkles suggestion/AI badge directly on a card
  const handleViewNodeSuggestions = useCallback(
    (nodeId: string) => {
      setNodes(currentNodes => {
        const node = currentNodes.find(n => n.id === nodeId);
        if (node) {
          setInspectorTab('suggestions');
          setSelectedNode(node);
        }
        return currentNodes;
      });
    },
    [setNodes]
  );

  // AI Integration & Technical Debt Evaluator (real-time SSE stream with stages, logs, and live Ollama tokens)
  const evaluateTopologyAdvisories = useCallback(
    async (
      targetNodes: Node[],
      targetEdges: Edge[],
      options: { triggerNodeId?: string; useLlm?: boolean } = {}
    ) => {
      const reqId = ++advisorReqRef.current;
      const cleanNodes = targetNodes.map(n => ({
        id: n.id,
        data: {
          ...n.data,
          onTrigger: undefined,
          onViewYaml: undefined,
          onViewSuggestions: undefined
        }
      }));

      setIsAdvisorModalOpen(true);
      setIsEvaluatingAi(true);
      setAdvisorLogs([]);
      setAdvisorSteps([]);
      setAdvisorLiveStream(null);
      setAiAdvisorReport(null);
      setAdvisoriesByNode({});

      try {
        const res = await fetch('/api/ai/advise-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cluster: activeCluster,
            nodes: cleanNodes,
            edges: targetEdges,
            triggerNodeId: options.triggerNodeId || null,
            useLlm: options.useLlm !== false
          })
        });

        if (!res.ok || !res.body) {
          throw new Error(`HTTP ${res.status} ao conectar ao stream de avaliação IA.`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (advisorReqRef.current !== reqId) {
            reader.cancel().catch(() => {});
            return;
          }

          buffer += decoder.decode(value, { stream: true });
          const chunks = buffer.split('\n\n');
          buffer = chunks.pop() || '';

          for (const chunk of chunks) {
            const line = chunk.split('\n').find(l => l.startsWith('data: '));
            if (!line) continue;

            try {
              const evt = JSON.parse(line.slice(6));
              if (evt.type === 'init') {
                setAdvisorSteps(evt.steps || []);
              } else if (evt.type === 'step') {
                setAdvisorSteps(prev =>
                  prev.map(s =>
                    s.id === evt.id
                      ? { ...s, status: evt.status, summary: evt.summary || s.summary }
                      : s
                  )
                );
              } else if (evt.type === 'log') {
                setAdvisorLogs(prev => [
                  ...prev,
                  {
                    timestamp: evt.timestamp || new Date().toISOString(),
                    level: evt.level || 'info',
                    message: evt.message
                  }
                ]);
              } else if (evt.type === 'advisories') {
                setAdvisoriesByNode(evt.advisoriesByNode || {});
              } else if (evt.type === 'recommended_edges' && Array.isArray(evt.edges) && evt.edges.length > 0) {
                setEdges(prevEdges => {
                  const existingPairs = new Set(prevEdges.map(e => `${e.source}->${e.target}`));
                  const additions: Edge[] = [];
                  evt.edges.forEach((re: any) => {
                    if (!re.source || !re.target || re.source === re.target) return;
                    const key = `${re.source}->${re.target}`;
                    if (existingPairs.has(key)) return;
                    existingPairs.add(key);
                    additions.push({
                      id: re.id || `ai-edge-${re.source}-${re.target}`,
                      source: re.source,
                      target: re.target,
                      sourceHandle: 'network-out',
                      targetHandle: 'network-in',
                      animated: true,
                      label: re.label || 'IA link',
                      labelStyle: { fill: '#e9d5ff', fontSize: 10, fontFamily: 'monospace', fontWeight: 600 },
                      labelBgStyle: { fill: '#1e1033', fillOpacity: 0.9 },
                      labelBgPadding: [6, 3] as [number, number],
                      labelBgBorderRadius: 6,
                      style: { stroke: '#a855f7', strokeWidth: 2 }
                    });
                  });
                  return additions.length > 0 ? [...prevEdges, ...additions] : prevEdges;
                });
              } else if (evt.type === 'ai_stream') {
                setAdvisorLiveStream({
                  tokens: evt.tokens || 0,
                  elapsedSec: evt.elapsedSec || 0,
                  preview: evt.preview || ''
                });
              } else if (evt.type === 'done') {
                setAdvisoriesByNode(evt.advisoriesByNode || {});
                setAdvisorLiveStream(null);
                if (evt.aiSummary?.summary || (evt.aiSummary?.installOrder || []).length > 0) {
                  setAiAdvisorReport({
                    summary: evt.aiSummary?.summary || '',
                    installOrder: evt.aiSummary?.installOrder || [],
                    reasoning: evt.aiSummary?.reasoning || [],
                    model: evt.model,
                    updatedAt: evt.updatedAt || new Date().toISOString()
                  });
                }
              }
            } catch {}
          }
        }
      } catch (err: any) {
        if (advisorReqRef.current === reqId) {
          setAdvisorLogs(prev => [
            ...prev,
            {
              timestamp: new Date().toISOString(),
              level: 'error',
              message: `Erro no stream de avaliação IA: ${err.message}`
            }
          ]);
        }
      } finally {
        if (advisorReqRef.current === reqId) {
          setIsEvaluatingAi(false);
          setAdvisorLiveStream(null);
        }
      }
    },
    [activeCluster]
  );

  // Recompile whenever nodes or edges change
  useEffect(() => {
    const res = compileTopology(nodes, edges);
    setCompilation(res);
  }, [nodes, edges]);

  // Ensure Control Plane & Worker Nodes are present
  const buildAnchorNodes = useCallback(
    (clusterName: string, clusterNodes: any[] = []): Node[] => {
      const cpNode = clusterNodes.find(n => (n.roles || []).includes('control-plane'));
      const workers = clusterNodes.filter(n => !(n.roles || []).includes('control-plane'));
      const firstWorker = workers[0] || cpNode;

      const anchors: Node[] = [
        {
          id: 'k8s-control-plane',
          type: 'custom',
          position: { x: 60, y: 150 },
          data: {
            type: 'control-plane',
            name: cpNode?.name || `${clusterName}-control-plane`,
            category: 'KUBERNETES',
            clusterStatus: cpNode?.status || 'Ready',
            onTrigger: handleTrigger,
            onViewYaml: handleViewNodeYaml
          }
        }
      ];

      if (workers.length > 0 || clusterNodes.length === 0) {
        anchors.push({
          id: 'k8s-workers',
          type: 'custom',
          position: { x: 60, y: 390 },
          data: {
            type: 'worker-nodes',
            name: workers.length === 1 ? workers[0].name : `${clusterName}-workers`,
            category: 'KUBERNETES',
            nodeCount: workers.length || 1,
            cpu: firstWorker?.cpu || '4',
            memory: formatK8sMemory(firstWorker?.memory),
            instanceType: 'kind-node',
            clusterStatus: firstWorker?.status || 'Ready',
            onTrigger: handleTrigger,
            onViewYaml: handleViewNodeYaml
          }
        });
      }

      return anchors;
    },
    [handleTrigger, handleViewNodeYaml]
  );

  // Sync / Discover ALL real resources from target cluster (across all non-system namespaces)
  const syncFromCluster = useCallback(
    async (clusterName: string, silent = false) => {
      if (!clusterName) return;

      setIsSyncing(true);
      try {
        const res = await fetch(`/api/clusters/${encodeURIComponent(clusterName)}/resources?namespace=all`);
        if (!res.ok) throw new Error('Falha ao consultar recursos do cluster.');
        const data = await res.json();

        const newNodes: Node[] = buildAnchorNodes(clusterName, data.nodes || []);
        const items: any[] = data.items || [];

        // Detect RabbitMQ brokers so we can reconstruct their definitions.json topology cards
        const rabbitBrokerNames = new Set<string>();
        items.forEach(item => {
          if (item.kind === 'Deployment' || item.kind === 'StatefulSet') {
            const img = (item.spec?.template?.spec?.containers?.[0]?.image || '').toLowerCase();
            if (img.includes('rabbitmq') || item.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker') {
              rabbitBrokerNames.add(`${item.namespace}/${item.name}`);
            }
          }
        });

        // Group items by namespace + base app name for tidy columnar layout
        interface ResourceGroup {
          key: string;
          namespace: string;
          configs: any[];
          workloads: any[];
          networks: any[];
        }

        const groups = new Map<string, ResourceGroup>();
        const rabbitTopologyNodes: Node[] = [];

        const getBaseGroupKey = (item: any): string => {
          const ns = item.namespace || 'default';
          const appLabel = item.labels?.app || item.spec?.selector?.app || item.spec?.selector?.matchLabels?.app;
          if (appLabel) return `${ns}/${appLabel}`;
          const normalized = item.name
            .replace(/-(config|datasources|definitions|credentials|alerts-webhook|webhook|service|svc)$/i, '');
          return `${ns}/${normalized}`;
        };

        items.forEach(item => {
          // Skip auto-generated RabbitMQ broker credential secrets if broker is present
          if (item.kind === 'Secret' && item.name.endsWith('-credentials')) {
            const brokerKey = `${item.namespace}/${item.name.replace(/-credentials$/, '')}`;
            if (rabbitBrokerNames.has(brokerKey)) return;
          }

          // Reconstruct grouped RabbitMQ cards (VHosts, Users, Exchanges, Queues+Bindings, Policies) from definitions.json ConfigMap
          if (item.kind === 'ConfigMap' && item.labels?.['rabbitmq.io/definitions'] === 'true' && item.data?.['definitions.json']) {
            try {
              const defs = JSON.parse(item.data['definitions.json']);
              const ns = item.namespace || 'messaging';
              const customVhosts = (defs.vhosts || []).filter((vh: any) => vh.name && vh.name !== '/');
              if (customVhosts.length > 0) {
                rabbitTopologyNodes.push({
                  id: `k8s-rmq-vhosts-${ns}`,
                  type: 'custom',
                  position: { x: 0, y: 0 },
                  data: {
                    type: 'rabbitmq-vhost',
                    name: 'rabbitmq-vhosts',
                    namespace: ns,
                    category: 'RABBITMQ VHOSTS',
                    vhosts: customVhosts.map((vh: any, idx: number) => ({
                      id: `vh-sync-${idx}`,
                      name: vh.name,
                      description: vh.description || '',
                      defaultQueueType: vh.default_queue_type || 'quorum',
                      tracing: Boolean(vh.tracing)
                    })),
                    onTrigger: handleTrigger,
                    onViewYaml: handleViewNodeYaml
                  }
                });
              }

              const extraUsers = (defs.users || []).filter((u: any) => u.name && u.name !== 'admin' && u.name !== 'guest');
              // Try to decode real passwords from companion RabbitMQ credentials Secret if present
              const secretUsersMap = new Map<string, any>();
              const rmqCredSecret = items.find(
                (s: any) =>
                  s.kind === 'Secret' &&
                  s.namespace === ns &&
                  (s.name || '').toLowerCase().includes('rabbit') &&
                  s.data?.RABBITMQ_EXTRA_USERS_JSON
              );
              if (rmqCredSecret?.data?.RABBITMQ_EXTRA_USERS_JSON) {
                try {
                  const decoded = atob(rmqCredSecret.data.RABBITMQ_EXTRA_USERS_JSON);
                  (JSON.parse(decoded) || []).forEach((su: any) => {
                    if (su.username) secretUsersMap.set(su.username, su);
                  });
                } catch {}
              }

              if (extraUsers.length > 0) {
                rabbitTopologyNodes.push({
                  id: `k8s-rmq-users-${ns}`,
                  type: 'custom',
                  position: { x: 0, y: 0 },
                  data: {
                    type: 'rabbitmq-user',
                    name: 'rabbitmq-users',
                    namespace: ns,
                    category: 'RABBITMQ USERS',
                    users: extraUsers.map((u: any, idx: number) => {
                      const tagsStr = Array.isArray(u.tags) ? u.tags.join(',') : String(u.tags || '');
                      const userPerms = (defs.permissions || []).filter((p: any) => p.user === u.name);
                      const vhosts = userPerms.map((p: any) => p.vhost).filter(Boolean);
                      const secretMeta = secretUsersMap.get(u.name);
                      const role = secretMeta?.role || (
                        tagsStr.includes('administrator')
                          ? 'administrator'
                          : tagsStr.includes('monitoring')
                          ? 'monitoring'
                          : tagsStr.includes('policymaker')
                          ? 'policymaker'
                          : tagsStr.includes('management')
                          ? 'management'
                          : 'app'
                      );
                      return {
                        id: `u-sync-${idx}`,
                        username: u.name,
                        password: secretMeta?.password || '••••••••',
                        role,
                        tags: tagsStr,
                        vhosts: vhosts.length > 0 ? vhosts : ['/'],
                        configure: userPerms[0]?.configure || '.*',
                        write: userPerms[0]?.write || '.*',
                        read: userPerms[0]?.read || '.*'
                      };
                    }),
                    onTrigger: handleTrigger,
                    onViewYaml: handleViewNodeYaml
                  }
                });
              }

              if ((defs.exchanges || []).length > 0) {
                rabbitTopologyNodes.push({
                  id: `k8s-rmq-exchanges-${ns}`,
                  type: 'custom',
                  position: { x: 0, y: 0 },
                  data: {
                    type: 'rabbitmq-exchange',
                    name: 'rabbitmq-exchanges',
                    namespace: ns,
                    category: 'RABBITMQ EXCHANGES',
                    exchanges: (defs.exchanges || []).map((ex: any, idx: number) => ({
                      id: `ex-sync-${idx}`,
                      name: ex.name,
                      vhost: ex.vhost || '/',
                      exchangeType: ex.type || 'topic',
                      durable: ex.durable !== false,
                      autoDelete: Boolean(ex.auto_delete)
                    })),
                    onTrigger: handleTrigger,
                    onViewYaml: handleViewNodeYaml
                  }
                });
              }

              const bindingsByQueue = new Map<string, { id: string; exchange: string; routingKey: string }[]>();
              (defs.bindings || []).forEach((b: any, bIdx: number) => {
                if (b.destination_type === 'queue' && b.destination) {
                  const k = `${b.vhost || '/'}:${b.destination}`;
                  if (!bindingsByQueue.has(k)) bindingsByQueue.set(k, []);
                  bindingsByQueue.get(k)!.push({
                    id: `b-sync-${bIdx}`,
                    exchange: b.source || '',
                    routingKey: b.routing_key || '#'
                  });
                }
              });

              if ((defs.queues || []).length > 0) {
                rabbitTopologyNodes.push({
                  id: `k8s-rmq-queues-${ns}`,
                  type: 'custom',
                  position: { x: 0, y: 0 },
                  data: {
                    type: 'rabbitmq-queue',
                    name: 'rabbitmq-queues',
                    namespace: ns,
                    category: 'RABBITMQ QUEUES',
                    queues: (defs.queues || []).map((q: any, idx: number) => {
                      const args = q.arguments || {};
                      return {
                        id: `q-sync-${idx}`,
                        name: q.name,
                        vhost: q.vhost || '/',
                        queueType: args['x-queue-type'] || 'classic',
                        durable: q.durable !== false,
                        bindings: bindingsByQueue.get(`${q.vhost || '/'}:${q.name}`) || [],
                        deadLetterExchange: args['x-dead-letter-exchange'] || '',
                        deadLetterRoutingKey: args['x-dead-letter-routing-key'] || '',
                        messageTtl: args['x-message-ttl'] || 0
                      };
                    }),
                    onTrigger: handleTrigger,
                    onViewYaml: handleViewNodeYaml
                  }
                });
              }

              if ((defs.policies || []).length > 0) {
                rabbitTopologyNodes.push({
                  id: `k8s-rmq-policies-${ns}`,
                  type: 'custom',
                  position: { x: 0, y: 0 },
                  data: {
                    type: 'rabbitmq-policy',
                    name: 'rabbitmq-policies',
                    namespace: ns,
                    category: 'RABBITMQ POLICIES',
                    policies: (defs.policies || []).map((p: any, idx: number) => ({
                      id: `pol-sync-${idx}`,
                      name: p.name,
                      vhost: p.vhost || '/',
                      pattern: p.pattern || '.*',
                      applyTo: p['apply-to'] || 'queues',
                      priority: p.priority || 0,
                      definition: p.definition || {}
                    })),
                    onTrigger: handleTrigger,
                    onViewYaml: handleViewNodeYaml
                  }
                });
              }
            } catch {
              // Fall back to regular configmap if JSON cannot be parsed
            }
            return;
          }

          const groupKey = getBaseGroupKey(item);
          if (!groups.has(groupKey)) {
            groups.set(groupKey, {
              key: groupKey,
              namespace: item.namespace || 'default',
              configs: [],
              workloads: [],
              networks: []
            });
          }

          const g = groups.get(groupKey)!;
          if (item.kind === 'ConfigMap' || item.kind === 'Secret') {
            g.configs.push(item);
          } else if (item.kind === 'Deployment' || item.kind === 'StatefulSet' || item.kind === 'Pod') {
            g.workloads.push(item);
          } else if (item.kind === 'Service' || item.kind === 'Ingress' || item.kind === 'Gateway' || item.kind === 'HTTPRoute') {
            g.networks.push(item);
          }
        });

        // Convert grouped items into positioned ReactFlow nodes sorted cleanly by stack/namespace
        // Order: chatops (mongodb -> rocketchat) -> monitoring (alertmanager -> prometheus -> grafana) -> messaging (rabbitmq-broker) -> others
        const getGroupSortRank = (g: { key: string; namespace: string }): [number, number, string] => {
          const ns = (g.namespace || 'default').toLowerCase();
          const key = g.key.toLowerCase();
          const nsRank =
            ns === 'kgateway-system' || ns === 'gitops-system' || ns === 'argocd'
              ? 0
              : ns === 'chatops'
              ? 1
              : ns === 'monitoring'
              ? 2
              : ns === 'messaging'
              ? 3
              : 4;
          const compRank =
            key.includes('sandbox-gateway')
              ? 1
              : key.includes('gitea')
              ? 2
              : key.includes('argocd')
              ? 3
              : key.includes('mongo')
              ? 1
              : key.includes('rocketchat')
              ? 2
              : key.includes('alertmanager')
              ? 1
              : key.includes('prometheus')
              ? 2
              : key.includes('grafana')
              ? 3
              : key.includes('rabbit')
              ? 1
              : 5;
          return [nsRank, compRank, key];
        };

        const sortedGroups = Array.from(groups.values()).sort((a, b) => {
          const [an, ac, ak] = getGroupSortRank(a);
          const [bn, bc, bk] = getGroupSortRank(b);
          if (an !== bn) return an - bn;
          if (ac !== bc) return ac - bc;
          return ak.localeCompare(bk);
        });

        let colIndex = 0;
        const startX = 380;
        const colSpacing = 320;

        sortedGroups.forEach(group => {
          const colX = startX + colIndex * colSpacing;

          // Row 1: ConfigMaps, Secrets, Rules, Webhooks
          group.configs.forEach((item, idx) => {
            const y = 40 - idx * 210;
            if (item.kind === 'ConfigMap' && item.labels?.['prometheus.io/rule-type'] === 'alerting') {
              let ruleGroups: any[] = [];
              try {
                const firstFile = Object.values(item.data || {})[0] as string;
                const doc: any = yaml.load(firstFile);
                ruleGroups = (doc?.groups || []).map((grp: any, gIdx: number) => ({
                  id: `grp-sync-${gIdx}-${grp.name || gIdx}`,
                  name: grp.name || `alert-group-${gIdx + 1}`,
                  rules: (grp.rules || []).map((r: any, rIdx: number) => ({
                    id: `alert-sync-${gIdx}-${rIdx}`,
                    alert: r.alert || `Alert${rIdx + 1}`,
                    expr: r.expr || 'up == 0',
                    duration: r.for || '2m',
                    severity: r.labels?.severity || 'warning',
                    summary: r.annotations?.summary || '',
                    channel: r.labels?.channel || ''
                  }))
                }));
              } catch {}
              newNodes.push({
                id: `k8s-rule-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y: -170 - idx * 200 },
                data: {
                  type: 'prometheusrule',
                  name: item.name,
                  namespace: item.namespace,
                  category: 'ALERT RULES',
                  ruleGroups,
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            if (item.kind === 'ConfigMap' && item.labels?.['prometheus.io/rule-type'] === 'recording') {
              let ruleGroups: any[] = [];
              try {
                const firstFile = Object.values(item.data || {})[0] as string;
                const doc: any = yaml.load(firstFile);
                ruleGroups = (doc?.groups || []).map((grp: any, gIdx: number) => ({
                  id: `grp-sync-rec-${gIdx}-${grp.name || gIdx}`,
                  name: grp.name || `record-group-${gIdx + 1}`,
                  interval: grp.interval || '30s',
                  rules: (grp.rules || []).map((r: any, rIdx: number) => ({
                    id: `rec-sync-${gIdx}-${rIdx}`,
                    record: r.record || `record_${rIdx + 1}`,
                    expr: r.expr || 'up'
                  }))
                }));
              } catch {}
              newNodes.push({
                id: `k8s-rec-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y: -170 - idx * 200 },
                data: {
                  type: 'recordingrule',
                  name: item.name,
                  namespace: item.namespace,
                  category: 'RECORD RULES',
                  ruleGroups,
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            if (item.kind === 'ConfigMap' && item.labels?.['chatops.io/provider'] === 'rocketchat') {
              newNodes.push({
                id: `k8s-rcwh-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y },
                data: {
                  type: 'rocketchat-webhook',
                  name: item.name,
                  namespace: item.namespace,
                  category: 'CHATOPS WEBHOOK',
                  channel: item.data?.ROCKETCHAT_CHANNEL || '#alerts',
                  botUsername: item.data?.ROCKETCHAT_BOT_USERNAME || 'Alertmanager Bot',
                  webhookPath: item.data?.ROCKETCHAT_WEBHOOK_PATH || '/hooks/alertmanager-token',
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            newNodes.push({
              id: `k8s-${item.kind.toLowerCase()}-${item.namespace}-${item.name}`,
              type: 'custom',
              position: { x: colX, y },
              data: {
                type: item.kind.toLowerCase(),
                name: item.name,
                namespace: item.namespace,
                category: item.kind === 'Secret' ? 'SECRET' : 'CONFIG',
                keys: item.data || {},
                onTrigger: handleTrigger,
                onViewYaml: handleViewNodeYaml
              }
            });
          });

          // Row 2: Deployments, StatefulSets, RabbitMQ Brokers, Pods
          group.workloads.forEach((item, idx) => {
            const y = 280 + idx * 230;
            if (item.kind === 'Pod') {
              const container = item.spec?.containers?.[0];
              newNodes.push({
                id: `k8s-pod-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y },
                data: {
                  type: 'pod',
                  name: item.name,
                  namespace: item.namespace,
                  category: 'POD',
                  image: container?.image || 'busybox',
                  clusterStatus: item.status,
                  clusterHealth: item.health,
                  clusterHealthReason: item.healthReason,
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            const container = item.spec?.template?.spec?.containers?.[0];
            const image = container?.image || item.name;
            const imageLower = image.toLowerCase();
            const nameLower = item.name.toLowerCase();

            if (imageLower.includes('rabbitmq') || item.labels?.['app.kubernetes.io/component'] === 'rabbitmq-broker') {
              const ports = container?.ports || [];
              const amqpPort = ports.find((p: any) => p.name === 'amqp')?.containerPort || 5672;
              const mgmtPort = ports.find((p: any) => p.name === 'management')?.containerPort || 15672;
              newNodes.push({
                id: `k8s-rmq-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y },
                data: {
                  type: 'rabbitmq-broker',
                  name: item.name,
                  namespace: item.namespace,
                  category: 'RABBITMQ BROKER',
                  replicas: item.spec?.replicas ?? 1,
                  image,
                  amqpPort,
                  managementPort: mgmtPort,
                  defaultUser: 'admin',
                  defaultPass: 'admin123',
                  clusterStatus: item.status,
                  clusterHealth: item.health,
                  clusterHealthReason: item.healthReason,
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            const appKind =
              imageLower.includes('rocket.chat') || nameLower.includes('rocketchat')
                ? 'rocketchat'
                : imageLower.includes('mongo') || nameLower.includes('mongo')
                ? 'mongodb'
                : undefined;

            const envMap: Record<string, string> = {};
            if (Array.isArray(container?.env)) {
              container.env.forEach((e: any) => {
                if (e?.name && typeof e?.value === 'string') {
                  envMap[e.name] = e.value;
                }
              });
            }
            const runtimeText = [
              ...(Array.isArray(container?.command) ? container.command : []),
              ...(Array.isArray(container?.args) ? container.args : []),
              ...Object.values(envMap)
            ]
              .join(' ')
              .toLowerCase();

            const containerPort = container?.ports?.[0]?.containerPort ?? null;
            const hasExposedPort = containerPort !== null;
            const workloadRole = hasExposedPort ? 'server' : 'worker';

            newNodes.push({
              id: `k8s-dep-${item.namespace}-${item.name}`,
              type: 'custom',
              position: { x: colX, y },
              data: {
                type: 'deployment',
                ...(appKind ? { appKind } : {}),
                name: item.name,
                namespace: item.namespace,
                category: appKind === 'rocketchat' ? 'CHATOPS' : appKind === 'mongodb' ? 'DATABASE' : hasExposedPort ? 'WORKLOAD' : 'WORKER',
                replicas: item.spec?.replicas ?? 1,
                image,
                port: containerPort,
                hasExposedPort,
                workloadRole,
                envMap,
                runtimeText,
                clusterStatus: item.status,
                clusterHealth: item.health,
                clusterHealthReason: item.healthReason,
                onTrigger: handleTrigger,
                onViewYaml: handleViewNodeYaml
              }
            });
          });

          // Row 3: Services & Ingresses
          group.networks.forEach((item, idx) => {
            const y = 530 + idx * 210;
            if (item.kind === 'Gateway') {
              const listener = item.spec?.listeners?.[0];
              newNodes.push({
                id: `k8s-gw-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y },
                data: {
                  type: 'gateway',
                  name: item.name,
                  namespace: item.namespace,
                  category: 'GATEWAY API',
                  gatewayClassName: item.spec?.gatewayClassName || 'kgateway',
                  protocol: listener?.protocol || 'HTTP',
                  port: listener?.port || 80,
                  clusterStatus: item.status,
                  clusterHealth: item.health,
                  clusterHealthReason: item.healthReason,
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            if (item.kind === 'HTTPRoute') {
              const parentRef = item.spec?.parentRefs?.[0];
              const firstRule = item.spec?.rules?.[0];
              const backendRef = firstRule?.backendRefs?.[0];
              const pathMatch = firstRule?.matches?.[0]?.path?.value || '/';
              const isCrossCluster =
                item.labels?.['k8s-visual-sandbox/cross-cluster'] === 'true' ||
                backendRef?.kind === 'Backend' ||
                String(backendRef?.group || '').includes('kgateway');
              const targetCluster = item.labels?.['k8s-visual-sandbox/target-cluster'] || '';
              newNodes.push({
                id: `k8s-httproute-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y },
                data: {
                  type: 'httproute',
                  name: item.name,
                  namespace: item.namespace,
                  category: isCrossCluster ? `CROSS-CLUSTER → ${targetCluster || 'remoto'}` : 'GATEWAY API',
                  parentGateway: parentRef?.name || 'sandbox-gateway',
                  parentNamespace: parentRef?.namespace || 'kgateway-system',
                  hostname: item.spec?.hostnames?.[0] || '',
                  hostnames: item.spec?.hostnames || [],
                  path: pathMatch,
                  backendService: backendRef?.name || '',
                  backendPort: backendRef?.port || 80,
                  backendGroup: backendRef?.group || '',
                  backendKind: backendRef?.kind || '',
                  isCrossCluster,
                  targetCluster,
                  clusterStatus: item.status,
                  clusterHealth: item.health,
                  clusterHealthReason: item.healthReason,
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            if (item.kind === 'Ingress') {
              const rule = item.spec?.rules?.[0];
              newNodes.push({
                id: `k8s-ing-${item.namespace}-${item.name}`,
                type: 'custom',
                position: { x: colX, y },
                data: {
                  type: 'ingress',
                  name: item.name,
                  namespace: item.namespace,
                  category: 'NETWORK',
                  host: rule?.host || 'app.local',
                  path: rule?.http?.paths?.[0]?.path || '/',
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              });
              return;
            }

            const isHeadless = item.spec?.clusterIP === 'None';
            const ports = item.spec?.ports || [];
            newNodes.push({
              id: `k8s-svc-${item.namespace}-${item.name}`,
              type: 'custom',
              position: { x: colX, y },
              data: {
                type: isHeadless ? 'headless-service' : 'service',
                name: item.name,
                namespace: item.namespace,
                category: 'NETWORK',
                serviceType: isHeadless ? 'Headless' : item.spec?.type || 'ClusterIP',
                port: ports[0]?.port || 80,
                targetPort: ports[0]?.targetPort || ports[0]?.port || 80,
                ...(ports.length > 1
                  ? {
                      extraPorts: ports.map((p: any) => ({
                        name: p.name || `port-${p.port}`,
                        port: p.port,
                        targetPort: p.targetPort || p.port,
                        protocol: p.protocol || 'TCP'
                      }))
                    }
                  : {}),
                onTrigger: handleTrigger,
                onViewYaml: handleViewNodeYaml
              }
            });
          });

          colIndex++;
        });

        // Position reconstructed RabbitMQ topology cards cleanly in columns right next to rabbitmq-broker
        if (rabbitTopologyNodes.length > 0) {
          const baseX = startX + colIndex * colSpacing;
          const users = rabbitTopologyNodes.filter(n => n.data.type === 'rabbitmq-user');
          const vhosts = rabbitTopologyNodes.filter(n => n.data.type === 'rabbitmq-vhost');
          const policies = rabbitTopologyNodes.filter(n => n.data.type === 'rabbitmq-policy');
          const exchanges = rabbitTopologyNodes.filter(n => n.data.type === 'rabbitmq-exchange');
          const queues = rabbitTopologyNodes.filter(n => n.data.type === 'rabbitmq-queue');

          users.forEach((n, i) => {
            n.position = { x: baseX, y: -140 - i * 210 };
            newNodes.push(n);
          });
          vhosts.forEach((n, i) => {
            n.position = { x: baseX, y: 120 + i * 220 };
            newNodes.push(n);
          });
          policies.forEach((n, i) => {
            n.position = { x: baseX, y: 380 + i * 220 };
            newNodes.push(n);
          });
          exchanges.forEach((n, i) => {
            n.position = { x: baseX + 330, y: 120 + i * 240 };
            newNodes.push(n);
          });
          queues.forEach((n, i) => {
            n.position = { x: baseX + 660, y: 120 + i * 240 };
            newNodes.push(n);
          });
        }

        const smartEdges = generateSmartEdges(newNodes);
        setNodes(newNodes);
        setEdges(smartEdges);
        setSelectedNode(null);
        syncedClusterRef.current = clusterName;

        const resourceCount = newNodes.filter(
          n => n.data.type !== 'control-plane' && n.data.type !== 'worker-nodes'
        ).length;
        setLastSyncInfo(
          resourceCount === 0
            ? `Cluster '${clusterName}' sincronizado (cluster limpo — sem workloads implantados)`
            : `Cluster '${clusterName}' sincronizado (${resourceCount} recursos encontrados)`
        );

        setTimeout(() => {
          reactFlowInstance?.fitView({ padding: 0.18, duration: 350 });
        }, 80);
      } catch (err: any) {
        if (!silent) {
          alert(`Erro na sincronização: ${err.message}`);
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [buildAnchorNodes, handleTrigger, handleViewNodeYaml, setNodes, setEdges, reactFlowInstance]
  );

  // Fetch Clusters from Backend
  const fetchClusters = useCallback(async () => {
    try {
      const res = await fetch('/api/clusters');
      if (res.ok) {
        const data = await res.json();
        const clusterList = data.clusters || [];
        setClusters(clusterList);
        if (clusterList.length > 0) {
          const active = data.active || clusterList[0].name;
          setActiveCluster(active);
          return active as string;
        } else {
          setActiveCluster(null);
          return null;
        }
      }
    } catch {
      console.warn('Backend API offline ou em modo standalone');
    }
    return null;
  }, []);

  useEffect(() => {
    fetchClusters();
  }, [fetchClusters]);

  // Fetch live cluster URLs, NodePorts, credentials & webhooks
  const fetchClusterEndpoints = useCallback(async (clusterName: string | null) => {
    if (!clusterName) {
      setClusterEndpoints([]);
      setClusterNodeIp(null);
      return;
    }
    try {
      setIsLoadingEndpoints(true);
      const res = await fetch(`/api/clusters/${encodeURIComponent(clusterName)}/endpoints`);
      if (res.ok) {
        const data = await res.json();
        setClusterEndpoints(data.endpoints || []);
        setClusterNodeIp(data.nodeIp || null);
      }
    } catch {
      // silent
    } finally {
      setIsLoadingEndpoints(false);
    }
  }, []);

  const handleOpenAccessForService = useCallback(
    (serviceId?: string | null) => {
      setFocusAccessServiceId(serviceId || null);
      setIsAccessModalOpen(true);
      if (activeCluster) {
        fetchClusterEndpoints(activeCluster);
      }
    },
    [activeCluster, fetchClusterEndpoints]
  );

  // Automatically sync real state whenever activeCluster changes (NO forced Observability template!)
  useEffect(() => {
    if (activeCluster && syncedClusterRef.current !== activeCluster) {
      syncFromCluster(activeCluster, true);
      fetchClusterEndpoints(activeCluster);
    } else if (!activeCluster) {
      setClusterEndpoints([]);
      setClusterNodeIp(null);
    }
  }, [activeCluster, syncFromCluster, fetchClusterEndpoints]);

  // React Flow Handlers
  const onConnect = useCallback(
    (connection: Connection) => {
      const isConfig = connection.sourceHandle?.includes('config') || connection.targetHandle?.includes('config');
      const isNetwork = connection.sourceHandle?.includes('network') || connection.targetHandle?.includes('network');
      const color = isConfig ? '#f59e0b' : isNetwork ? '#a855f7' : '#38bdf8';

      setEdges(eds =>
        addEdge(
          {
            ...connection,
            animated: true,
            style: { stroke: color, strokeWidth: 2 }
          },
          eds
        )
      );
    },
    [setEdges]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  // Smart Drag & Drop with Auto-Connect
  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();

      const reactFlowBounds = reactFlowWrapper.current?.getBoundingClientRect();
      const rawData = event.dataTransfer.getData('application/reactflow');

      if (!rawData || !reactFlowBounds || !reactFlowInstance) return;

      const componentDef: ComponentDefinition = JSON.parse(rawData);
      const position = reactFlowInstance.project({
        x: event.clientX - reactFlowBounds.left,
        y: event.clientY - reactFlowBounds.top
      });

      const newNodeId = `node-${componentDef.type}-${Date.now().toString(36)}`;
      const newNode: Node = {
        id: newNodeId,
        type: 'custom',
        position,
        data: {
          ...componentDef.defaultData,
          name:
            componentDef.defaultData.name ||
            `${componentDef.type}-${Math.floor(Math.random() * 900 + 100)}`,
          onTrigger: handleTrigger,
          onViewYaml: handleViewNodeYaml
        }
      };

      const updatedNodes = [...nodes, newNode];
      setNodes(updatedNodes);

      const smartEdges = generateSmartEdges(updatedNodes);
      setEdges(smartEdges);

      // Automatically evaluate integrations, technical debt, and AI recommendations for the new resource
      evaluateTopologyAdvisories(updatedNodes, smartEdges, {
        triggerNodeId: newNodeId,
        useLlm: true
      });
    },
    [reactFlowInstance, nodes, setNodes, setEdges, handleTrigger, handleViewNodeYaml, evaluateTopologyAdvisories]
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setInspectorTab('props');
    setSelectedNode(node);
  }, []);

  const handleUpdateNode = useCallback(
    (id: string, updatedData: any) => {
      setNodes(nds => {
        const nextNodes = nds.map(node =>
          node.id === id
            ? {
                ...node,
                data: {
                  ...updatedData,
                  onTrigger: handleTrigger,
                  onViewYaml: handleViewNodeYaml
                }
              }
            : node
        );
        // Reconcile edges automatically whenever node properties (namespace, backendService, parentGateway, env) change!
        const smartEdges = generateSmartEdges(nextNodes);
        setEdges(prevEdges => {
          const smartPairs = new Set(smartEdges.map(e => `${e.source}->${e.target}`));
          const keptAiEdges = prevEdges.filter(
            e =>
              e.id.startsWith('ai-edge-') &&
              !smartPairs.has(`${e.source}->${e.target}`) &&
              nextNodes.some(n => n.id === e.source) &&
              nextNodes.some(n => n.id === e.target)
          );
          return [...smartEdges, ...keptAiEdges];
        });
        return nextNodes;
      });
      setSelectedNode(prev => (prev && prev.id === id ? { ...prev, data: updatedData } : prev));
    },
    [setNodes, setEdges, handleTrigger, handleViewNodeYaml]
  );

  const handleDeleteNode = useCallback(
    (id: string) => {
      setNodes(nds => nds.filter(node => node.id !== id));
      setEdges(eds => eds.filter(edge => edge.source !== id && edge.target !== id));
      setSelectedNode(null);
    },
    [setNodes, setEdges]
  );

  // Cluster Actions
  const handleSelectCluster = async (name: string) => {
    setActiveCluster(name);
    syncedClusterRef.current = null;
    try {
      await fetch(`/api/clusters/${encodeURIComponent(name)}/active`, { method: 'POST' });
    } catch {}
    await syncFromCluster(name, false);
  };

  const handleCreateCluster = async (name: string, workers: number, installGitOps: boolean = true) => {
    const res = await fetch('/api/clusters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, workers, installGitOps })
    });
    if (!res.ok) {
      const errData = await res.json();
      throw new Error(errData.error || 'Falha ao criar o cluster.');
    }
    setIsClusterModalOpen(false);
    await fetchClusters();
    setActiveCluster(name);
    syncedClusterRef.current = null;
    // Sync real state of the newly created cluster (no forced Observability stack!)
    await syncFromCluster(name, true);
  };

  const handleDeleteCluster = async (name: string) => {
    const res = await fetch(`/api/clusters/${encodeURIComponent(name)}`, { method: 'DELETE' });
    if (!res.ok) {
      const errData = await res.json();
      alert(`Erro: ${errData.error}`);
      return;
    }
    syncedClusterRef.current = null;
    const nextActive = await fetchClusters();
    if (!nextActive) {
      setNodes([]);
      setEdges([]);
      setLastSyncInfo(null);
    }
  };

  const handleSyncFromCluster = async () => {
    if (!activeCluster) return;
    await syncFromCluster(activeCluster, false);
  };

  // Apply Stack from Dedicated Stacks Hub (Sidebar or StacksModal)
  const handleApplyStack = useCallback(
    (stackId: string, mode: 'add' | 'replace') => {
      const existingAnchors = nodes.filter(
        n => n.data.type === 'control-plane' || n.data.type === 'worker-nodes'
      );
      const anchors =
        existingAnchors.length > 0
          ? existingAnchors
          : activeCluster
          ? buildAnchorNodes(activeCluster)
          : buildAnchorNodes('sandbox-cluster');

      const existingWorkloads =
        mode === 'add'
          ? nodes.filter(n => n.data.type !== 'control-plane' && n.data.type !== 'worker-nodes')
          : [];

      // Compute clean horizontal offset so added stacks don't overlap existing workloads
      let offsetX = 0;
      if (mode === 'add' && existingWorkloads.length > 0) {
        const maxX = Math.max(...existingWorkloads.map(n => n.position.x));
        offsetX = Math.max(0, maxX - 380 + 360);
      }

      const stackNodes = buildStackNodes(
        stackId,
        { onTrigger: handleTrigger, onViewYaml: handleViewNodeYaml },
        offsetX,
        0
      );

      const mergedNodes = [...anchors, ...existingWorkloads, ...stackNodes];
      const smartEdges = generateSmartEdges(mergedNodes);

      setNodes(mergedNodes);
      setEdges(smartEdges);
      setSelectedNode(null);

      // Evaluate cross-stack integrations, install order & technical debt automatically
      evaluateTopologyAdvisories(mergedNodes, smartEdges, { useLlm: true });

      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.16, duration: 350 });
      }, 80);
    },
    [nodes, activeCluster, buildAnchorNodes, handleTrigger, handleViewNodeYaml, setNodes, setEdges, reactFlowInstance, evaluateTopologyAdvisories]
  );

  // Trigger global auto-connector
  const handleAutoConnect = () => {
    const smartEdges = generateSmartEdges(nodes);
    setEdges(smartEdges);
  };

  const handleAutoOrganize = useCallback(() => {
    setNodes(currentNodes => computeAutoLayout(currentNodes, edges));
    setTimeout(() => {
      reactFlowInstance?.fitView({ padding: 0.14, duration: 400 });
    }, 40);
  }, [edges, setNodes, reactFlowInstance]);

  // Apply one or multiple actionable AI advisories (1-click auto-fix or Resolve All)
  const applyAdvisoryActions = useCallback(
    (items: { nodeId: string; action: CardAdvisoryAction }[]) => {
      if (!items.length) return;

      let workingNodes = [...nodes];
      let workingEdges = [...edges];
      const resolvedActionIds = new Set<string>();

      const addEdgeUnique = (
        source: string,
        target: string,
        sourceHandle: string,
        targetHandle: string,
        color: string,
        label?: string
      ) => {
        const exists = workingEdges.some(
          e => (e.source === source && e.target === target) || (e.source === target && e.target === source)
        );
        if (exists) return;
        workingEdges = [
          ...workingEdges,
          {
            id: `e-aifix-${source}-${target}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            source,
            target,
            sourceHandle,
            targetHandle,
            animated: true,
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
          }
        ];
      };

      items.forEach(({ action }, idx) => {
        const p = action.payload || {};

        if (action.type === 'create-httproute') {
          const gwNode = workingNodes.find(n => n.id === p.gatewayId || n.data?.type === 'gateway');
          const routeNs = p.namespace || p.serviceNamespace || 'default';
          const targetSvcLower = String(p.serviceName || '').toLowerCase();
          const svcNode =
            workingNodes.find(
              n =>
                n.id === p.serviceId ||
                ((n.data?.name || '').toLowerCase() === targetSvcLower &&
                  (n.data?.namespace || 'default') === routeNs)
            ) ||
            workingNodes.find(
              n =>
                n.data?.type === 'deployment' &&
                (n.data?.namespace || 'default') === routeNs &&
                (targetSvcLower === (n.data?.name || '').toLowerCase() ||
                  targetSvcLower.startsWith(`${(n.data?.name || '').toLowerCase()}-`))
            );
          const routeName = `${p.serviceName || 'app'}-route`;
          let routeNode = workingNodes.find(
            n => n.data?.type === 'httproute' && n.data?.name === routeName && (n.data?.namespace || 'default') === routeNs
          );

          if (!routeNode) {
            const idealX = gwNode && svcNode
              ? Math.round((gwNode.position.x + svcNode.position.x) / 2)
              : (svcNode?.position.x || gwNode?.position.x || 360) + 120;
            const idealY = (svcNode?.position.y || gwNode?.position.y || 340) + 180;

            // Anti-collision slot finder so batch-created HTTPRoutes never stack on top of each other
            const collides = (cx: number, cy: number) =>
              workingNodes.some(
                n => Math.abs((n.position?.x || 0) - cx) < 270 && Math.abs((n.position?.y || 0) - cy) < 170
              );
            let baseX = idealX;
            let baseY = idealY;
            for (let attempt = 0; attempt < 24 && collides(baseX, baseY); attempt++) {
              const colOffset = (attempt % 4) * 290 - 290;
              const rowOffset = Math.floor(attempt / 4) * 190;
              baseX = idealX + colOffset;
              baseY = idealY + rowOffset;
            }

            routeNode = {
              id: `httproute-${routeNs}-${routeName}-${Date.now().toString(36)}-${idx}`,
              type: 'custom',
              position: { x: baseX, y: baseY },
              data: {
                type: 'httproute',
                name: routeName,
                namespace: routeNs,
                category: 'GATEWAY API',
                parentGateway: p.gatewayName || gwNode?.data?.name || 'sandbox-gateway',
                parentNamespace: p.gatewayNamespace || gwNode?.data?.namespace || 'kgateway-system',
                hostname: p.hostname || `${p.serviceName || 'app'}.local`,
                path: p.path || '/',
                backendService: p.serviceName || svcNode?.data?.name || 'app',
                backendPort: Number(p.servicePort) || Number(svcNode?.data?.port) || 80,
                onTrigger: handleTrigger,
                onViewYaml: handleViewNodeYaml
              }
            };
            workingNodes = [...workingNodes, routeNode];
          }

          if (gwNode) {
            addEdgeUnique(gwNode.id, routeNode.id, 'network-out', 'network-in', '#06b6d4', 'Gateway API');
          }
          if (svcNode) {
            addEdgeUnique(
              routeNode.id,
              svcNode.id,
              'network-out',
              'network-in',
              '#14b8a6',
              `${p.path || '/'} :${p.servicePort || svcNode.data?.port || 80}`
            );
          }
          resolvedActionIds.add(action.id);
        } else if (action.type === 'connect-gateway') {
          const gwNode = workingNodes.find(n => n.id === p.gatewayId || n.data?.type === 'gateway');
          if (gwNode && p.routeId) {
            workingNodes = workingNodes.map(n =>
              n.id === p.routeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      parentGateway: p.gatewayName || gwNode.data?.name || 'sandbox-gateway',
                      parentNamespace: p.gatewayNamespace || gwNode.data?.namespace || 'kgateway-system'
                    }
                  }
                : n
            );
            addEdgeUnique(gwNode.id, p.routeId, 'network-out', 'network-in', '#06b6d4', 'Gateway API');
            resolvedActionIds.add(action.id);
          }
        } else if (action.type === 'connect-service') {
          const svcNode = workingNodes.find(n => n.id === p.serviceId);
          if (svcNode && p.routeId) {
            workingNodes = workingNodes.map(n =>
              n.id === p.routeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      backendService: p.serviceName || svcNode.data?.name,
                      backendPort: Number(p.servicePort) || Number(svcNode.data?.port) || 80
                    }
                  }
                : n
            );
            addEdgeUnique(
              p.routeId,
              svcNode.id,
              'network-out',
              'network-in',
              '#14b8a6',
              `/ :${p.servicePort || svcNode.data?.port || 80}`
            );
            resolvedActionIds.add(action.id);
          }
        } else if (action.type === 'create-service') {
          const depNode = workingNodes.find(n => n.id === p.deploymentId);
          const svcName = p.deploymentName || depNode?.data?.name || 'app';
          const svcNs = p.namespace || depNode?.data?.namespace || 'default';
          let svcNode = workingNodes.find(
            n => n.data?.type === 'service' && n.data?.name === svcName && (n.data?.namespace || 'default') === svcNs
          );
          if (!svcNode) {
            svcNode = {
              id: `svc-${svcNs}-${svcName}-${Date.now().toString(36)}-${idx}`,
              type: 'custom',
              position: {
                x: (depNode?.position.x || 300),
                y: (depNode?.position.y || 300) + 210
              },
              data: {
                type: 'service',
                name: svcName,
                namespace: svcNs,
                category: 'NETWORK',
                serviceType: 'ClusterIP',
                port: Number(p.port) || 80,
                targetPort: Number(p.port) || 80,
                onTrigger: handleTrigger,
                onViewYaml: handleViewNodeYaml
              }
            };
            workingNodes = [...workingNodes, svcNode];
          }
          if (depNode) {
            addEdgeUnique(depNode.id, svcNode.id, 'network-out', 'network-in', '#a855f7');
          }
          resolvedActionIds.add(action.id);
        } else if (action.type === 'ensure-service-config') {
          const depNode = workingNodes.find(n => n.id === p.deploymentId);
          const svcName = p.serviceName || depNode?.data?.name || 'app';
          const svcNs = p.namespace || depNode?.data?.namespace || 'default';
          const targetPort = Number(p.port) || 80;
          const desiredType = p.serviceType || 'ClusterIP';

          let svcNode = workingNodes.find(
            n =>
              (n.data?.type === 'service' || n.data?.type === 'headless-service') &&
              (n.data?.name || '').toLowerCase() === svcName.toLowerCase() &&
              (n.data?.namespace || 'default') === svcNs
          );

          if (svcNode) {
            workingNodes = workingNodes.map(n =>
              n.id === svcNode!.id
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      serviceType: desiredType,
                      port: targetPort,
                      targetPort
                    }
                  }
                : n
            );
          } else {
            svcNode = {
              id: `svc-${svcNs}-${svcName}-${Date.now().toString(36)}-${idx}`,
              type: 'custom',
              position: {
                x: depNode?.position.x || 300,
                y: (depNode?.position.y || 300) + 210
              },
              data: {
                type: 'service',
                name: svcName,
                namespace: svcNs,
                category: 'NETWORK',
                serviceType: desiredType,
                port: targetPort,
                targetPort,
                onTrigger: handleTrigger,
                onViewYaml: handleViewNodeYaml
              }
            };
            workingNodes = [...workingNodes, svcNode];
          }

          if (depNode) {
            addEdgeUnique(depNode.id, svcNode.id, 'network-out', 'network-in', '#a855f7');
          }
          if (p.ensureNoGateway && svcNode) {
            // Remove any HTTPRoute edge mistakenly targeting an internal DB service
            workingEdges = workingEdges.filter(e => {
              const otherId = e.source === svcNode!.id ? e.target : e.target === svcNode!.id ? e.source : null;
              if (!otherId) return true;
              const otherNode = workingNodes.find(n => n.id === otherId);
              return otherNode?.data?.type !== 'httproute' && otherNode?.data?.type !== 'gateway';
            });
          }
          resolvedActionIds.add(action.id);
        } else if (action.type === 'add-stack') {
          const stackId = p.stackId || 'observability-full';
          const maxX = workingNodes.reduce((m, n) => Math.max(m, n.position?.x || 0), 0);
          const offsetX = maxX > 0 ? maxX + 360 : 60;
          const builtNodes = buildStackNodes(
            stackId,
            {
              onTrigger: handleTrigger,
              onViewYaml: handleViewNodeYaml
            },
            offsetX,
            0
          );
          const existingKeys = new Set(
            workingNodes.map(n => `${n.data?.type}:${n.data?.namespace || 'default'}:${(n.data?.name || '').toLowerCase()}`)
          );
          const newStackNodes = (Array.isArray(builtNodes) ? builtNodes : []).filter(
            n => !existingKeys.has(`${n.data?.type}:${n.data?.namespace || 'default'}:${(n.data?.name || '').toLowerCase()}`)
          );
          workingNodes = [...workingNodes, ...newStackNodes];
          workingEdges = generateSmartEdges(workingNodes);
          resolvedActionIds.add(action.id);
        } else if (action.type === 'add-test-pod') {
          const podName = p.name || 'sandbox-test-suite';
          const podNs = p.namespace || 'testing';
          const podPort = Number(p.port) || 8080;
          const testTarget = p.testTarget || 'all';
          let tpNode = workingNodes.find(
            n => n.data?.type === 'test-pod' && (n.data?.name || '').toLowerCase() === podName.toLowerCase()
          );
          if (!tpNode) {
            const maxX = workingNodes.reduce((m, n) => Math.max(m, n.position?.x || 0), 0);
            tpNode = {
              id: `testpod-${podNs}-${podName}-${Date.now().toString(36)}-${idx}`,
              type: 'custom',
              position: { x: maxX > 0 ? maxX + 320 : 280, y: 260 },
              data: {
                type: 'test-pod',
                testTarget,
                name: podName,
                namespace: podNs,
                category: 'TESTING',
                image: 'python:3.12-alpine',
                port: podPort,
                replicas: 1,
                onTrigger: handleTrigger,
                onViewYaml: handleViewNodeYaml
              }
            };
            workingNodes = [...workingNodes, tpNode];
          }
          if (p.connectGateway) {
            const gwNode = workingNodes.find(n => n.data?.type === 'gateway');
            if (gwNode) {
              const routeName = `${podName}-route`;
              let rtNode = workingNodes.find(
                n => n.data?.type === 'httproute' && n.data?.name === routeName && (n.data?.namespace || 'default') === podNs
              );
              if (!rtNode) {
                rtNode = {
                  id: `httproute-${podNs}-${routeName}-${Date.now().toString(36)}-${idx}`,
                  type: 'custom',
                  position: { x: tpNode.position.x, y: tpNode.position.y + 200 },
                  data: {
                    type: 'httproute',
                    name: routeName,
                    namespace: podNs,
                    category: 'GATEWAY API',
                    parentGateway: gwNode.data?.name || 'sandbox-gateway',
                    parentNamespace: gwNode.data?.namespace || 'kgateway-system',
                    hostname: `${podName}.local`,
                    path: '/',
                    backendService: podName,
                    backendPort: podPort,
                    onTrigger: handleTrigger,
                    onViewYaml: handleViewNodeYaml
                  }
                };
                workingNodes = [...workingNodes, rtNode];
              }
              addEdgeUnique(gwNode.id, rtNode.id, 'network-out', 'network-in', '#06b6d4', 'Gateway API');
              addEdgeUnique(rtNode.id, tpNode.id, 'network-out', 'network-in', '#14b8a6', `/ :${podPort}`);
            }
          }
          resolvedActionIds.add(action.id);
                } else if (action.type === 'repair-cluster-resource') {
          if (p.kind === 'HTTPRoute' && p.name && p.namespace) {
            const fixedYaml = yaml.dump(
              {
                apiVersion: 'gateway.networking.k8s.io/v1',
                kind: 'HTTPRoute',
                metadata: { name: p.name, namespace: p.namespace },
                spec: {
                  parentRefs: [{ name: p.parentGateway || 'sandbox-gateway', namespace: p.parentNamespace || 'kgateway-system' }],
                  ...(p.hostname ? { hostnames: [p.hostname] } : {}),
                  rules: [
                    {
                      matches: [{ path: { type: 'PathPrefix', value: p.path || '/' } }],
                      backendRefs: [{ name: p.backendService, port: Number(p.backendPort) || 80 }]
                    }
                  ]
                }
              },
              { indent: 2 }
            );
            workingNodes = workingNodes.map(n =>
              n.id === p.nodeId
                ? {
                    ...n,
                    data: {
                      ...n.data,
                      backendPort: Number(p.backendPort) || 80,
                      clusterHealth: 'ok',
                      clusterHealthReason: '',
                      clusterStatus: 'Accepted: True'
                    }
                  }
                : n
            );
            // Apply live repair directly to Kubernetes cluster and re-sync
            if (activeCluster) {
              fetch('/api/deploy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cluster: activeCluster, manifestsYaml: fixedYaml })
              })
                .then(() => setTimeout(() => syncFromCluster(activeCluster, true), 1200))
                .catch(() => {});
            }
            resolvedActionIds.add(action.id);
          }
        } else if (action.type === 'auto-connect-all') {
          workingEdges = generateSmartEdges(workingNodes);
          resolvedActionIds.add(action.id);
        }
      });

      // Ensure all newly created/updated nodes have smart connections preserved
      const smartMerged = generateSmartEdges(workingNodes);
      smartMerged.forEach(se => {
        const exists = workingEdges.some(
          e => (e.source === se.source && e.target === se.target) || (e.source === se.target && e.target === se.source)
        );
        if (!exists) workingEdges = [...workingEdges, se];
      });

      // Remove resolved advisories from advisoriesByNode & node.data.advisories
      const nextMap: Record<string, CardAdvisory[]> = {};
      Object.entries(advisoriesByNode).forEach(([nid, list]) => {
        const remaining = (list || []).filter(adv => !adv.action || !resolvedActionIds.has(adv.action.id));
        if (remaining.length > 0) nextMap[nid] = remaining;
      });

      workingNodes = workingNodes.map(n => ({
        ...n,
        data: {
          ...n.data,
          advisories: nextMap[n.id] || []
        }
      }));

      setNodes(workingNodes);
      setEdges(workingEdges);
      setAdvisoriesByNode(nextMap);
      setSelectedNode(prev => (prev ? workingNodes.find(n => n.id === prev.id) || prev : null));

      // Post-fix automatic validation: re-evaluate deterministic motor rules on the updated graph
      setTimeout(() => {
        evaluateTopologyAdvisories(workingNodes, workingEdges, { useLlm: false });
      }, 250);
    },
    [nodes, edges, advisoriesByNode, setNodes, setEdges, handleTrigger, handleViewNodeYaml, evaluateTopologyAdvisories]
  );

  const handleApplyAdvisoryAction = useCallback(
    (nodeId: string, action: CardAdvisoryAction) => {
      applyAdvisoryActions([{ nodeId, action }]);
    },
    [applyAdvisoryActions]
  );

  const handleResolveAllAdvisories = useCallback(
    (onlyNodeId?: string) => {
      const batch: { nodeId: string; action: CardAdvisoryAction }[] = [];
      Object.entries(advisoriesByNode).forEach(([nid, list]) => {
        if (onlyNodeId && nid !== onlyNodeId) return;
        (list || []).forEach(adv => {
          if (adv.action) batch.push({ nodeId: nid, action: adv.action });
        });
      });
      applyAdvisoryActions(batch);
    },
    [advisoriesByNode, applyAdvisoryActions]
  );

  // Save human-edited YAML (after AI validation) + optionally propagate fixes to dependent resources & revalidate
  const handleSaveManualYaml = useCallback(
    (
      nodeId: string,
      customYaml: string | undefined,
      syncedNodeData: Record<string, any> = {},
      propagations: { nodeId: string; patch: Record<string, any> }[] = []
    ) => {
      const propMap = new Map<string, Record<string, any>>();
      propagations.forEach(p => propMap.set(p.nodeId, p.patch));

      const nextNodes = nodes.map(n => {
        if (n.id === nodeId) {
          const updatedData = {
            ...n.data,
            ...syncedNodeData,
            customYaml
          };
          if (customYaml === undefined) delete updatedData.customYaml;
          return { ...n, data: updatedData };
        }
        if (propMap.has(n.id)) {
          const patch = propMap.get(n.id)!;
          const updatedData = { ...n.data, ...patch };
          if (patch.customYaml === undefined) delete updatedData.customYaml;
          return { ...n, data: updatedData };
        }
        return n;
      });

      const smartEdges = generateSmartEdges(nextNodes);
      const mergedEdges = [...edges];
      smartEdges.forEach(se => {
        const exists = mergedEdges.some(
          e => (e.source === se.source && e.target === se.target) || (e.source === se.target && e.target === se.source)
        );
        if (!exists) mergedEdges.push(se);
      });

      setNodes(nextNodes);
      setEdges(mergedEdges);
      setSelectedNode(prev => (prev ? nextNodes.find(n => n.id === prev.id) || prev : null));

      // Re-run deterministic AI validation across the whole topology after manual YAML save
      setTimeout(() => {
        evaluateTopologyAdvisories(nextNodes, mergedEdges, { useLlm: false });
      }, 200);
    },
    [nodes, edges, setNodes, setEdges, evaluateTopologyAdvisories]
  );

  // Apply single suggestion
  const handleApplySuggestion = (s: ConnectionSuggestion) => {
    setEdges(eds =>
      addEdge(
        {
          id: `e-suggest-${s.sourceId}-${s.targetId}-${Date.now()}`,
          source: s.sourceId,
          target: s.targetId,
          sourceHandle: s.sourceHandle,
          targetHandle: s.targetHandle,
          animated: true,
          style: { stroke: s.color, strokeWidth: 2.5 }
        },
        eds
      )
    );
  };

  // Apply AI-detected Rocket.Chat channel typo remaps back into canvas PrometheusRule cards
  const handleApplyChannelFixes = useCallback(
    (fixes: ChannelTypoFix[]) => {
      if (!fixes || fixes.length === 0) return;
      const normalizeSlug = (ch: string) =>
        String(ch || '')
          .trim()
          .replace(/^#+/, '')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-');

      setNodes(nds =>
        nds.map(node => {
          if (node.data?.type !== 'prometheusrule') return node;
          let changed = false;
          const nextData: any = { ...node.data };

          if (Array.isArray(nextData.ruleGroups)) {
            nextData.ruleGroups = nextData.ruleGroups.map((g: any) => ({
              ...g,
              rules: (g.rules || []).map((r: any) => {
                const curSlug = normalizeSlug(r.channel || '');
                const matchedFix = fixes.find(
                  f => f.from === r.channel || (f.fromSlug && f.fromSlug === curSlug)
                );
                if (matchedFix) {
                  changed = true;
                  return { ...r, channel: matchedFix.to };
                }
                return r;
              })
            }));
          }

          if (nextData.channel) {
            const curSlug = normalizeSlug(nextData.channel);
            const matchedFix = fixes.find(
              f => f.from === nextData.channel || (f.fromSlug && f.fromSlug === curSlug)
            );
            if (matchedFix) {
              changed = true;
              nextData.channel = matchedFix.to;
            }
          }

          return changed ? { ...node, data: nextData } : node;
        })
      );

      const summary = fixes.map(f => `${f.from} ➔ ${f.to}`).join(', ');
      setLastSyncInfo(`IA corrigiu typo de canal nos cards: ${summary}`);
    },
    [setNodes]
  );

  // Deploy Action
  const handleDeploy = async () => {
    if (!activeCluster) {
      alert('Nenhum cluster ativo selecionado!');
      return;
    }

    if (!compilation.yaml.trim()) {
      alert('Nenhum manifesto Kubernetes para aplicar!');
      return;
    }

    try {
      setIsDeploying(true);
      const res = await fetch('/api/deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cluster: activeCluster,
          manifests: compilation.yaml
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setDeployResult({
          success: false,
          cluster: activeCluster,
          error: data.error || 'Erro ao executar kubectl apply.'
        });
      } else {
        setDeployResult({
          success: true,
          cluster: activeCluster,
          output: data.output || 'Recursos aplicados com sucesso!'
        });
        fetchClusterEndpoints(activeCluster);
      }
    } catch (err: any) {
      setDeployResult({
        success: false,
        cluster: activeCluster,
        error: `Não foi possível conectar ao servidor backend: ${err.message}`
      });
    } finally {
      setIsDeploying(false);
    }
  };

  const handleSaveTopology = async () => {
    try {
      const res = await fetch('/api/topologies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: activeCluster ? `Topologia ${activeCluster}` : 'Topologia K8s',
          nodes,
          edges
        })
      });
      if (res.ok) {
        alert('Topologia salva com sucesso!');
      }
    } catch {
      alert('Topologia salva localmente!');
    }
  };

  const handleClearCanvas = () => {
    if (confirm('Deseja limpar todos os workloads da tela?')) {
      if (activeCluster) {
        const anchors = nodes.filter(
          n => n.data.type === 'control-plane' || n.data.type === 'worker-nodes'
        );
        const kept = anchors.length > 0 ? anchors : buildAnchorNodes(activeCluster);
        setNodes(kept);
        setEdges(generateSmartEdges(kept));
      } else {
        setNodes([]);
        setEdges([]);
      }
      setSelectedNode(null);
    }
  };

  // Match any canvas card (Deployment / Service / RabbitMQ Broker / App) to its live ClusterEndpoint
  const findEndpointForNode = useCallback(
    (node: Node | null): ClusterEndpoint | null => {
      if (!node || clusterEndpoints.length === 0) return null;
      const t = node.data?.type;
      const eligible =
        t === 'deployment' ||
        t === 'service' ||
        t === 'statefulset' ||
        t === 'rabbitmq-broker' ||
        t === 'prometheus' ||
        t === 'grafana' ||
        t === 'alertmanager' ||
        t === 'rocketchat' ||
        t === 'mongodb';
      if (!eligible) return null;

      const ns = node.data?.namespace || 'default';
      const name = String(node.data?.name || '').toLowerCase();

      return (
        clusterEndpoints.find(ep => ep.namespace === ns && ep.name.toLowerCase() === name) ||
        clusterEndpoints.find(
          ep =>
            ep.namespace === ns &&
            (name.includes(ep.name.toLowerCase()) || ep.name.toLowerCase().includes(name))
        ) ||
        null
      );
    },
    [clusterEndpoints]
  );

  // Decorate every card with its visible Sparkles suggestion, AI advisory count & live clickable Access URL/Credentials
  const decoratedNodes = useMemo(() => {
    return nodes.map(node => {
      const nodeSuggestions = findSuggestionsForNode(node, nodes, edges);
      const nodeAdvisories = advisoriesByNode[node.id] || [];
      const totalCount = nodeSuggestions.length + nodeAdvisories.length;
      const hasCriticalAdvice = nodeAdvisories.some(
        a => a.severity === 'error' || a.kind === 'tech-debt'
      );
      const topAdviceTitle =
        nodeAdvisories[0]?.title || nodeSuggestions[0]?.reason || undefined;
      const accessEndpoint = findEndpointForNode(node);

      return {
        ...node,
        data: {
          ...node.data,
          suggestionCount: totalCount,
          hasCriticalAdvice,
          topAdviceTitle,
          onViewSuggestions: handleViewNodeSuggestions,
          accessEndpoint,
          onOpenAccess: handleOpenAccessForService
        }
      };
    });
  }, [
    nodes,
    edges,
    advisoriesByNode,
    handleViewNodeSuggestions,
    findEndpointForNode,
    handleOpenAccessForService
  ]);

  // Node suggestions & AI advisories for the currently selected card
  const suggestions = selectedNode ? findSuggestionsForNode(selectedNode, nodes, edges) : [];
  const selectedAdvisories = selectedNode ? advisoriesByNode[selectedNode.id] || [] : [];
  const selectedEndpoint = findEndpointForNode(selectedNode);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#091118]">
      {/* Top Header */}
      <Header
        clusters={clusters}
        activeCluster={activeCluster}
        onSelectCluster={handleSelectCluster}
        onOpenNewCluster={() => setIsClusterModalOpen(true)}
        onOpenMultiCluster={() => setIsMultiClusterOpen(true)}
        onOpenStacksModal={() => setIsStacksModalOpen(true)}
        onOpenAiPipeline={() => setIsAiPipelineOpen(true)}
        onOpenAccessPortal={() => handleOpenAccessForService(null)}
        onOpenAuditModal={() => setIsAuditModalOpen(true)}
        onOpenYamlModal={() => setIsYamlModalOpen(true)}
        onDeploy={handleDeploy}
        onSave={handleSaveTopology}
        onClear={handleClearCanvas}
        onRefreshClusters={fetchClusters}
        onSyncFromCluster={() => {
          handleSyncFromCluster();
          if (activeCluster) fetchClusterEndpoints(activeCluster);
        }}
        isDeploying={isDeploying}
        totalResources={compilation.summary.total}
        endpointsCount={clusterEndpoints.length}
        multiClusterLinksCount={multiClusterLinksCount}
      />

      {/* Main Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Left Sidebar (Componentes + Espaço Dedicado de Stacks) */}
        <Sidebar
          onApplyStack={handleApplyStack}
          onOpenStacksModal={() => setIsStacksModalOpen(true)}
        />

        {/* Center Canvas */}
        <main className="flex-1 h-full relative" ref={reactFlowWrapper}>
          {/* Clean Top-Left Banner (without cluttered stack buttons) */}
          <div className="absolute top-4 left-6 z-10 pointer-events-none">
            <h2 className="text-lg font-bold text-gray-100 flex items-center gap-2">
              <span className="p-1.5 bg-sky-500/20 text-sky-400 rounded-lg inline-flex">
                ⚡
              </span>
              <span>K8s Visual Sandbox</span>
              {activeCluster && (
                <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  {activeCluster}
                </span>
              )}
            </h2>

            {lastSyncInfo && (
              <p className="text-[11px] text-gray-400 mt-0.5">{lastSyncInfo}</p>
            )}

            {/* Minimal Canvas Controls */}
            <div className="mt-2 flex items-center gap-2 pointer-events-auto">
              <button
                onClick={handleAutoConnect}
                className="flex items-center gap-1.5 px-3 py-1 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
                title="Conectar automaticamente todos os componentes compatíveis"
              >
                <Zap className="w-3.5 h-3.5 text-sky-400 fill-sky-400" />
                <span>Auto-Conectar</span>
              </button>

              <button
                onClick={handleAutoOrganize}
                className="flex items-center gap-1.5 px-3 py-1 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/40 rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
                title="Reorganizar cards por stack/camadas minimizando cruzamento de linhas e enquadrando na tela"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-indigo-400" />
                <span>Auto-Organizar</span>
              </button>

              {activeCluster && (
                <button
                  onClick={handleSyncFromCluster}
                  disabled={isSyncing}
                  className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-semibold transition-all shadow-sm cursor-pointer disabled:opacity-60"
                >
                  {isSyncing ? (
                    <RefreshCw className="w-3.5 h-3.5 text-emerald-400 animate-spin" />
                  ) : (
                    <DownloadCloud className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>{isSyncing ? 'Sincronizando...' : `Sincronizar (${activeCluster})`}</span>
                </button>
              )}

              {activeCluster && (
                <button
                  onClick={() => {
                    setAiInitialMode('plan');
                    setIsAiPipelineOpen(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-lg text-xs font-bold transition-all shadow-sm cursor-pointer"
                  title="Executar Plan estilo Terraform com o Agente IA (LangChain + Ollama)"
                >
                  <Bot className="w-3.5 h-3.5 text-amber-400" />
                  <span>Plan IA</span>
                </button>
              )}

              {nodes.length > 0 && (
                <button
                  onClick={() => {
                    setIsAdvisorModalOpen(true);
                    if (!isEvaluatingAi && !aiAdvisorReport) {
                      evaluateTopologyAdvisories(nodes, edges, { useLlm: true });
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all shadow-sm cursor-pointer border ${
                    aiAdvisorReport
                      ? 'bg-cyan-500/25 hover:bg-cyan-500/35 text-cyan-200 border-cyan-400/50'
                      : 'bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border-cyan-500/35'
                  }`}
                  title="Abrir popup com avaliação completa de integrações, pendências e ordem de instalação IA"
                >
                  {isEvaluatingAi ? (
                    <Loader2 className="w-3.5 h-3.5 text-cyan-300 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  )}
                  <span>
                    {isEvaluatingAi
                      ? 'IA Avaliando...'
                      : aiAdvisorReport
                      ? 'Ver Análise IA'
                      : 'Avaliar Integrações'}
                  </span>
                </button>
              )}
            </div>
          </div>

          <ReactFlow
            nodes={decoratedNodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesStateChange}
            onConnect={onConnect}
            onInit={setReactFlowInstance}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onNodeClick={onNodeClick}
            nodeTypes={nodeTypes}
            fitView
            minZoom={0.2}
            maxZoom={2}
            className="bg-[#091118]"
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} color="#1a2d3e" />
            <Controls className="!bg-[#0e1a26] !border-[#1c3349] !fill-gray-300" />
          </ReactFlow>

          {/* Empty State Overlay (when no cluster and no nodes) */}
          {nodes.length === 0 && !isSyncing && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-10">
              <div className="bg-[#0b1622]/90 border border-[#1b344c] backdrop-blur-md rounded-2xl p-8 max-w-md text-center shadow-2xl pointer-events-auto animate-in fade-in zoom-in-95 duration-200">
                <div className="w-12 h-12 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-400 flex items-center justify-center mx-auto mb-4">
                  <Layers className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-gray-100">Canvas Pronto para Começar</h3>
                <p className="text-xs text-gray-400 mt-2 leading-relaxed">
                  Crie um cluster Kind para sincronizar seus recursos reais, arraste componentes da barra lateral ou escolha uma stack pronta no catálogo.
                </p>

                <div className="flex flex-col gap-2.5 mt-6">
                  <button
                    onClick={() => setIsClusterModalOpen(true)}
                    className="flex items-center justify-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold transition-all shadow-lg shadow-sky-900/30 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Criar Novo Cluster Kind</span>
                  </button>

                  <button
                    onClick={() => setIsStacksModalOpen(true)}
                    className="flex items-center justify-center gap-2 px-4 py-2 bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/40 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                  >
                    <Layers className="w-4 h-4 text-indigo-400" />
                    <span>Abrir Catálogo de Stacks</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Selected Node Inspector Drawer */}
        <InspectorModal
          selectedNode={selectedNode}
          allNodes={nodes}
          activeCluster={activeCluster}
          initialTab={inspectorTab}
          onClose={() => setSelectedNode(null)}
          onUpdateNode={handleUpdateNode}
          onDeleteNode={handleDeleteNode}
          suggestions={suggestions}
          advisories={selectedAdvisories}
          isEvaluatingAi={isEvaluatingAi}
          onRunAiAdvisor={nodeId =>
            evaluateTopologyAdvisories(nodes, edges, { triggerNodeId: nodeId, useLlm: true })
          }
          onApplySuggestion={handleApplySuggestion}
          onApplyAdvisoryAction={handleApplyAdvisoryAction}
          onResolveAllCardAdvisories={nodeId => handleResolveAllAdvisories(nodeId)}
          allEdges={edges}
          onSaveManualYaml={handleSaveManualYaml}
          nodeYaml={selectedNode ? compilation.nodeYamlMap[selectedNode.id] : undefined}
          endpoint={selectedEndpoint}
          onOpenAccessPortal={serviceId => handleOpenAccessForService(serviceId)}
        />
      </div>

      {/* Floating AI Specialist Pipeline & Live Logs Panel */}
      <AiPipelineDrawer
        isOpen={isAiPipelineOpen}
        onClose={() => setIsAiPipelineOpen(false)}
        activeCluster={activeCluster}
        manifestsYaml={compilation.yaml}
        nodes={nodes}
        edges={edges}
        endpoints={clusterEndpoints}
        onOpenAccessPortal={() => handleOpenAccessForService(null)}
        onFixWithAi={() => {
          setIsAiPipelineOpen(false);
          evaluateTopologyAdvisories(nodes, edges, { useLlm: true });
        }}
        initialMode={aiInitialMode}
        onClearInitialMode={() => setAiInitialMode(null)}
        onApplyChannelFixes={handleApplyChannelFixes}
        onPipelineSuccess={() => {
          if (activeCluster) {
            syncFromCluster(activeCluster, true);
            fetchClusterEndpoints(activeCluster);
          }
        }}
      />

      {/* Collapsible Intelligent AI Chat Bar */}
      <AiChatDrawer
        activeCluster={activeCluster}
        nodes={nodes}
        edges={edges}
        onExecuteActions={actions =>
          applyAdvisoryActions(actions.map(action => ({ nodeId: 'chat', action })))
        }
        onOpenAdvisor={() => {
          setIsAdvisorModalOpen(true);
          evaluateTopologyAdvisories(nodes, edges, { useLlm: true });
        }}
        onOpenPipeline={() => {
          setAiInitialMode('plan');
          setIsAiPipelineOpen(true);
        }}
      />

      {/* Embedded kubectl Footer Terminal */}
      <KubectlTerminal activeCluster={activeCluster} />

      {/* Modals */}
      <AccessPortalModal
        isOpen={isAccessModalOpen}
        onClose={() => setIsAccessModalOpen(false)}
        activeCluster={activeCluster}
        nodeIp={clusterNodeIp}
        endpoints={clusterEndpoints}
        isLoading={isLoadingEndpoints}
        focusServiceId={focusAccessServiceId}
        onRefresh={() => fetchClusterEndpoints(activeCluster)}
      />

      <AuditModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        activeCluster={activeCluster}
      />

      <AiAdvisorModal
        isOpen={isAdvisorModalOpen}
        onClose={() => setIsAdvisorModalOpen(false)}
        isEvaluating={isEvaluatingAi}
        activeCluster={activeCluster}
        report={aiAdvisorReport}
        steps={advisorSteps}
        logs={advisorLogs}
        liveStream={advisorLiveStream}
        advisoriesByNode={advisoriesByNode}
        nodes={nodes}
        onReEvaluate={() => evaluateTopologyAdvisories(nodes, edges, { useLlm: true })}
        onSelectCard={handleViewNodeSuggestions}
        onApplyAdvisoryAction={handleApplyAdvisoryAction}
        onResolveAllAdvisories={() => handleResolveAllAdvisories()}
        onOpenPlanPipeline={() => {
          setAiInitialMode('plan');
          setIsAiPipelineOpen(true);
        }}
      />

      <StacksModal
        isOpen={isStacksModalOpen}
        onClose={() => setIsStacksModalOpen(false)}
        onApplyStack={handleApplyStack}
        activeCluster={activeCluster}
      />

      <MultiClusterModal
        isOpen={isMultiClusterOpen}
        onClose={() => setIsMultiClusterOpen(false)}
        activeCluster={activeCluster}
        onSelectCluster={handleSelectCluster}
        onLinksCountChange={setMultiClusterLinksCount}
      />

      <YamlModal
        isOpen={isYamlModalOpen}
        onClose={() => setIsYamlModalOpen(false)}
        compilationResult={compilation}
      />

      <ClusterModal
        isOpen={isClusterModalOpen}
        onClose={() => setIsClusterModalOpen(false)}
        clusters={clusters}
        activeCluster={activeCluster}
        onCreateCluster={handleCreateCluster}
        onDeleteCluster={handleDeleteCluster}
        onSelectCluster={handleSelectCluster}
        onInstallGitOps={async (clusterName: string) => {
          const res = await fetch(`/api/clusters/${encodeURIComponent(clusterName)}/gitops/install`, {
            method: 'POST'
          });
          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(errData.error || 'Falha ao instalar GitOps (Gitea + ArgoCD).');
          }
          await fetchClusters();
          if (clusterName === activeCluster) {
            await fetchClusterEndpoints(clusterName);
          }
        }}
      />

      <DeployResultModal
        isOpen={!!deployResult}
        onClose={() => setDeployResult(null)}
        result={deployResult}
      />

      <TriggerModal
        isOpen={triggerState.isOpen}
        onClose={() => setTriggerState(prev => ({ ...prev, isOpen: false }))}
        triggerType={triggerState.type}
        nodeData={triggerState.nodeData}
        activeCluster={activeCluster}
      />
    </div>
  );
};

export default function App() {
  return (
    <ReactFlowProvider>
      <AppContent />
    </ReactFlowProvider>
  );
}
