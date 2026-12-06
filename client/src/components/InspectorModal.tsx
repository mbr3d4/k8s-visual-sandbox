import React, { useState, useEffect } from 'react';
import { SuggestionsTab } from './inspector/SuggestionsTab';
import { LogsTab } from './inspector/LogsTab';
import { DescribeTab } from './inspector/DescribeTab';
import {
  X,
  Trash2,
  Check,
  Sparkles,
  Link2,
  FileCode,
  Copy,
  AlertTriangle,
  Wrench,
  Bot,
  Loader2,
  Plus,
  ChevronDown,
  ChevronRight,
  Search,
  Hash,
  ExternalLink,
  KeyRound,
  Eye,
  EyeOff,
  Globe,
  Terminal,
  RefreshCw
} from 'lucide-react';
import { Node, Edge } from 'reactflow';
import { ConnectionSuggestion } from '../engine/autoConnector';
import { CardAdvisory, CardAdvisoryAction, ClusterEndpoint } from '../types';
import { RabbitMQInspectorEditor } from './RabbitMQInspectorEditor';

interface InspectorModalProps {
  selectedNode: Node | null;
  allNodes?: Node[];
  activeCluster?: string | null;
  initialTab?: 'props' | 'yaml' | 'suggestions' | 'logs' | 'describe';
  onClose: () => void;
  onUpdateNode: (id: string, updatedData: any) => void;
  onDeleteNode: (id: string) => void;
  suggestions: ConnectionSuggestion[];
  advisories?: CardAdvisory[];
  isEvaluatingAi?: boolean;
  onRunAiAdvisor?: (nodeId?: string) => void;
  onApplySuggestion: (s: ConnectionSuggestion) => void;
  onApplyAdvisoryAction?: (nodeId: string, action: CardAdvisoryAction) => void;
  onResolveAllCardAdvisories?: (nodeId: string) => void;
  allEdges?: Edge[];
  onSaveManualYaml?: (
    nodeId: string,
    customYaml: string | undefined,
    syncedNodeData?: Record<string, any>,
    propagations?: { nodeId: string; patch: Record<string, any> }[]
  ) => void;
  nodeYaml?: string;
  endpoint?: ClusterEndpoint | null;
  onOpenAccessPortal?: (serviceId: string) => void;
}

export const InspectorModal: React.FC<InspectorModalProps> = ({
  selectedNode,
  allNodes = [],
  activeCluster = null,
  initialTab = 'props',
  onClose,
  onUpdateNode,
  onDeleteNode,
  suggestions,
  advisories = [],
  isEvaluatingAi = false,
  onRunAiAdvisor,
  onApplySuggestion,
  onApplyAdvisoryAction,
  onResolveAllCardAdvisories,
  allEdges = [],
  onSaveManualYaml,
  nodeYaml,
  endpoint,
  onOpenAccessPortal
}) => {
  const [activeTab, setActiveTab] = useState<'props' | 'yaml' | 'suggestions' | 'logs' | 'describe'>(initialTab);
  const [formData, setFormData] = useState<any>(selectedNode ? { ...selectedNode.data } : {});
  const [newKey, setNewKey] = useState('');
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [logsState, setLogsState] = useState<{ exists: boolean; resourceExists?: boolean; resourceKind?: string; logs: string; reason?: string } | null>(null);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [isAnalyzingLogs, setIsAnalyzingLogs] = useState(false);
  const [logAnalysis, setLogAnalysis] = useState<{
    status: 'healthy' | 'warning' | 'error';
    summary: string;
    findings: { severity: string; title: string; detail: string }[];
    source?: string;
  } | null>(null);

  const [isLoadingDescribe, setIsLoadingDescribe] = useState(false);
  const [describeState, setDescribeState] = useState<{ exists: boolean; kind?: string; describe: string; reason?: string } | null>(null);
  const [copiedDescribe, setCopiedDescribe] = useState(false);
  const [isAnalyzingDescribe, setIsAnalyzingDescribe] = useState(false);
  const [describeAnalysis, setDescribeAnalysis] = useState<{
    status: 'healthy' | 'warning' | 'error';
    summary: string;
    findings: { severity: string; title: string; detail: string }[];
    source?: string;
  } | null>(null);

  const fetchCardDescribe = async () => {
    if (!selectedNode) return;
    if (!activeCluster) {
      setDescribeState({
        exists: false,
        describe: '',
        reason: 'Nenhum cluster ativo selecionado.'
      });
      return;
    }
    const targetName = selectedNode.data?.name || '';
    const ns = selectedNode.data?.namespace || 'default';
    const nodeType = selectedNode.data?.type || '';
    setIsLoadingDescribe(true);
    try {
      const res = await fetch(
        `/api/clusters/${encodeURIComponent(activeCluster)}/describe?namespace=${encodeURIComponent(ns)}&target=${encodeURIComponent(targetName)}&type=${encodeURIComponent(nodeType)}`
      );
      const data = await res.json();
      setDescribeState({
        exists: Boolean(data.exists),
        kind: data.kind,
        describe: data.describe || '',
        reason: data.reason
      });
    } catch (err: any) {
      setDescribeState({
        exists: false,
        describe: '',
        reason: `Falha ao obter describe: ${err.message}`
      });
    } finally {
      setIsLoadingDescribe(false);
    }
  };

  const handleAnalyzeDescribeWithAi = async () => {
    if (!selectedNode || !describeState?.exists || !describeState.describe) return;
    setIsAnalyzingDescribe(true);
    try {
      const res = await fetch('/api/ai/analyze-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cluster: activeCluster,
          namespace: selectedNode.data?.namespace || 'default',
          target: selectedNode.data?.name || '',
          logs: describeState.describe,
          mode: 'describe'
        })
      });
      const data = await res.json();
      setDescribeAnalysis(data);
    } catch (err: any) {
      setDescribeAnalysis({
        status: 'error',
        summary: `Falha ao analisar describe: ${err.message}`,
        findings: []
      });
    } finally {
      setIsAnalyzingDescribe(false);
    }
  };

  const handleAnalyzeLogsWithAi = async () => {
    if (!selectedNode || !logsState?.exists || !logsState.logs) return;
    setIsAnalyzingLogs(true);
    try {
      const res = await fetch('/api/ai/analyze-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cluster: activeCluster,
          namespace: selectedNode.data?.namespace || 'default',
          target: selectedNode.data?.name || '',
          logs: logsState.logs
        })
      });
      const data = await res.json();
      setLogAnalysis(data);
    } catch (err: any) {
      setLogAnalysis({
        status: 'error',
        summary: `Falha ao analisar logs: ${err.message}`,
        findings: []
      });
    } finally {
      setIsAnalyzingLogs(false);
    }
  };

  const fetchCardLogs = async () => {
    if (!selectedNode) return;
    if (!activeCluster) {
      setLogsState({
        exists: false,
        logs: '',
        reason: 'Nenhum cluster ativo selecionado. Os logs não existem pois o recurso não está aplicado no cluster.'
      });
      return;
    }
    const targetName = selectedNode.data?.name || '';
    const ns = selectedNode.data?.namespace || 'default';
    setIsLoadingLogs(true);
    try {
      const res = await fetch(
        `/api/clusters/${encodeURIComponent(activeCluster)}/logs?namespace=${encodeURIComponent(ns)}&target=${encodeURIComponent(targetName)}`
      );
      const data = await res.json();
      setLogsState({
        exists: Boolean(data.exists),
        resourceExists: Boolean(data.resourceExists),
        resourceKind: data.resourceKind,
        logs: data.logs || '',
        reason: data.reason
      });
    } catch (err: any) {
      setLogsState({
        exists: false,
        logs: '',
        reason: `Não foi possível consultar logs: ${err.message}`
      });
    } finally {
      setIsLoadingLogs(false);
    }
  };

  useEffect(() => {
    setLogsState(null);
    setLogAnalysis(null);
    setDescribeState(null);
    setDescribeAnalysis(null);
    if (activeTab === 'logs' && selectedNode) {
      fetchCardLogs();
    } else if (activeTab === 'describe' && selectedNode) {
      fetchCardDescribe();
    }
  }, [activeTab, selectedNode?.id, activeCluster]);
  const [isEditingYaml, setIsEditingYaml] = useState(false);
  const [yamlDraft, setYamlDraft] = useState('');
  const [isValidatingYaml, setIsValidatingYaml] = useState(false);
  const [yamlValidation, setYamlValidation] = useState<{
    valid: boolean;
    summary?: string;
    errors: string[];
    warnings: string[];
    impacts: { severity: string; targetName: string; message: string }[];
    propagations: { nodeId: string; nodeName: string; reason: string; patch: Record<string, any> }[];
    syncedNodeData: Record<string, any>;
  } | null>(null);

  useEffect(() => {
    setIsEditingYaml(false);
    setYamlValidation(null);
    setYamlDraft(nodeYaml || '');
  }, [selectedNode?.id, nodeYaml]);

  const handleValidateEditedYaml = async () => {
    if (!selectedNode) return;
    setIsValidatingYaml(true);
    try {
      const res = await fetch('/api/ai/validate-yaml', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nodeId: selectedNode.id,
          editedYaml: yamlDraft,
          nodes: allNodes,
          edges: allEdges
        })
      });
      const data = await res.json();
      setYamlValidation(data);
    } catch (err: any) {
      setYamlValidation({
        valid: false,
        errors: [err.message || 'Falha ao validar YAML com a IA.'],
        warnings: [],
        impacts: [],
        propagations: [],
        syncedNodeData: {}
      });
    } finally {
      setIsValidatingYaml(false);
    }
  };
  const [newValue, setNewValue] = useState('');
  const [ruleSearch, setRuleSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [copiedCred, setCopiedCred] = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);
  const [showBrokerPass, setShowBrokerPass] = useState(false);
  const [showBrokerCookie, setShowBrokerCookie] = useState(false);

  const normalizeRuleGroups = (data: any) => {
    if (Array.isArray(data.ruleGroups) && data.ruleGroups.length > 0) {
      return data.ruleGroups;
    }
    if (data.type === 'prometheusrule') {
      return [
        {
          id: 'grp-legacy-alerts',
          name: data.ruleGroup || 'cluster-alerts',
          rules: [
            {
              id: 'alert-legacy-1',
              alert: data.ruleName || 'HighCPUUsage',
              expr: data.expr || 'sum(rate(container_cpu_usage_seconds_total[5m])) > 0.8',
              duration: data.duration || '2m',
              severity: data.severity || 'critical',
              summary: data.summary || 'Uso elevado de recursos no cluster',
              channel: data.channel || '#alertas-criticos'
            }
          ]
        }
      ];
    }
    if (data.type === 'recordingrule') {
      return [
        {
          id: 'grp-legacy-records',
          name: data.ruleGroup || 'recording-rules',
          interval: data.interval || '30s',
          rules: [
            {
              id: 'rec-legacy-1',
              record: data.ruleName || 'job:http_requests:rate5m',
              expr: data.expr || 'sum by (job) (rate(http_requests_total[5m]))'
            }
          ]
        }
      ];
    }
    return [];
  };

  useEffect(() => {
    if (selectedNode) {
      const nextData = { ...selectedNode.data };
      if (nextData.type === 'prometheusrule' || nextData.type === 'recordingrule') {
        const groups = normalizeRuleGroups(nextData);
        nextData.ruleGroups = groups;
        const exp: Record<string, boolean> = {};
        groups.forEach((g: any, i: number) => {
          exp[g.id] = i === 0;
        });
        setExpandedGroups(exp);
      }
      setFormData(nextData);
      setRuleSearch('');
    }
  }, [selectedNode]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, selectedNode?.id]);

  if (!selectedNode) return null;

  const handleChange = (field: string, value: any) => {
    const updated = { ...formData, [field]: value };
    setFormData(updated);
    onUpdateNode(selectedNode.id, updated);
  };

  const handleAddKey = () => {
    if (!newKey.trim()) return;
    const currentKeys = formData.keys || {};
    const updated = {
      ...formData,
      keys: {
        ...currentKeys,
        [newKey.trim()]: newValue.trim()
      }
    };
    setFormData(updated);
    onUpdateNode(selectedNode.id, updated);
    setNewKey('');
    setNewValue('');
  };

  const handleRemoveKey = (key: string) => {
    const currentKeys = { ...(formData.keys || {}) };
    delete currentKeys[key];
    const updated = { ...formData, keys: currentKeys };
    setFormData(updated);
    onUpdateNode(selectedNode.id, updated);
  };

  const handleCopyYaml = () => {
    if (!nodeYaml) return;
    navigator.clipboard.writeText(nodeYaml);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isConfigOrSecret = formData.type === 'configmap' || formData.type === 'secret';
  const isRule = formData.type === 'prometheusrule' || formData.type === 'recordingrule';

  // Multi-Group / Multi-Rule CRUD handlers
  const updateRuleGroups = (nextGroups: any[]) => {
    handleChange('ruleGroups', nextGroups);
  };

  const handleAddRuleGroup = () => {
    const groups = normalizeRuleGroups(formData);
    const gid = `grp-${Date.now().toString(36)}`;
    const newGroup =
      formData.type === 'prometheusrule'
        ? {
            id: gid,
            name: `alert-group-${groups.length + 1}`,
            rules: [
              {
                id: `alert-${Date.now().toString(36)}`,
                alert: `NewAlert${groups.length + 1}`,
                expr: 'up == 0',
                duration: '2m',
                severity: 'warning',
                summary: 'Descrição do novo alerta',
                channel: '#alertas-warning'
              }
            ]
          }
        : {
            id: gid,
            name: `record-group-${groups.length + 1}`,
            interval: '30s',
            rules: [
              {
                id: `rec-${Date.now().toString(36)}`,
                record: `job:metric_${groups.length + 1}:rate5m`,
                expr: 'sum by (job) (rate(http_requests_total[5m]))'
              }
            ]
          };
    updateRuleGroups([...groups, newGroup]);
    setExpandedGroups(prev => ({ ...prev, [gid]: true }));
  };

  const handleRemoveRuleGroup = (groupId: string) => {
    const groups = normalizeRuleGroups(formData);
    updateRuleGroups(groups.filter((g: any) => g.id !== groupId));
  };

  const handleUpdateGroupField = (groupId: string, field: string, value: any) => {
    const groups = normalizeRuleGroups(formData);
    updateRuleGroups(groups.map((g: any) => (g.id === groupId ? { ...g, [field]: value } : g)));
  };

  const handleAddRuleToGroup = (groupId: string) => {
    const groups = normalizeRuleGroups(formData);
    const rid = `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const nextGroups = groups.map((g: any) => {
      if (g.id !== groupId) return g;
      const idx = (g.rules || []).length + 1;
      const newRule =
        formData.type === 'prometheusrule'
          ? {
              id: rid,
              alert: `AlertRule${idx}`,
              expr: 'up == 0',
              duration: '2m',
              severity: 'warning',
              summary: 'Serviço indisponível',
              channel: '#alertas-warning'
            }
          : {
              id: rid,
              record: `job:custom_metric_${idx}:rate5m`,
              expr: 'rate(http_requests_total[5m])'
            };
      return { ...g, rules: [...(g.rules || []), newRule] };
    });
    updateRuleGroups(nextGroups);
    setExpandedGroups(prev => ({ ...prev, [groupId]: true }));
  };

  const handleUpdateRuleField = (groupId: string, ruleId: string, field: string, value: any) => {
    const groups = normalizeRuleGroups(formData);
    updateRuleGroups(
      groups.map((g: any) =>
        g.id === groupId
          ? {
              ...g,
              rules: (g.rules || []).map((r: any) => (r.id === ruleId ? { ...r, [field]: value } : r))
            }
          : g
      )
    );
  };

  const handleRemoveRule = (groupId: string, ruleId: string) => {
    const groups = normalizeRuleGroups(formData);
    updateRuleGroups(
      groups.map((g: any) =>
        g.id === groupId
          ? { ...g, rules: (g.rules || []).filter((r: any) => r.id !== ruleId) }
          : g
      )
    );
  };

  const isRabbitMulti =
    formData.type === 'rabbitmq-vhost' ||
    formData.type === 'rabbitmq-user' ||
    formData.type === 'rabbitmq-exchange' ||
    formData.type === 'rabbitmq-queue' ||
    formData.type === 'rabbitmq-policy';

  // Extract known VHosts & Exchanges from all canvas nodes for autocomplete
  const knownVhosts = Array.from(
    new Set(
      allNodes
        .filter(n => n.data?.type === 'rabbitmq-vhost')
        .flatMap(n =>
          Array.isArray(n.data.vhosts) && n.data.vhosts.length > 0
            ? n.data.vhosts.map((v: any) => v.name).filter(Boolean)
            : n.data.vhostName
            ? [n.data.vhostName]
            : []
        )
    )
  );
  const knownExchanges = Array.from(
    new Set(
      allNodes
        .filter(n => n.data?.type === 'rabbitmq-exchange')
        .flatMap(n =>
          Array.isArray(n.data.exchanges) && n.data.exchanges.length > 0
            ? n.data.exchanges.map((ex: any) => ex.name).filter(Boolean)
            : n.data.exchangeName
            ? [n.data.exchangeName]
            : []
        )
    )
  );

  return (
    <div
      className={`fixed right-6 top-20 ${
        isRule || isRabbitMulti ? 'w-[460px]' : 'w-96'
      } max-w-[92vw] bg-[#0e1a26] border border-[#1f374e] rounded-xl shadow-2xl p-5 z-30 select-none animate-in fade-in slide-in-from-right duration-200 max-h-[84vh] flex flex-col`}
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-3 border-b border-[#1c3349]">
        <div className="min-w-0">
          <h4 className="font-bold text-sm text-gray-100 truncate">{formData.name || 'Componente'}</h4>
          <span className="text-[10px] text-sky-400 font-mono uppercase">{formData.type}</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 hover:bg-[#1a2f43] rounded text-gray-400 hover:text-gray-100 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 pt-3 pb-2 border-b border-[#1c3349]">
        <button
          onClick={() => setActiveTab('props')}
          className={`flex-1 py-1.5 text-[11px] font-semibold rounded-lg transition-all cursor-pointer ${
            activeTab === 'props'
              ? 'bg-sky-500 text-gray-950 font-bold'
              : 'text-gray-400 hover:text-gray-200 hover:bg-[#14283b]'
          }`}
        >
          Propriedades
        </button>
        <button
          onClick={() => setActiveTab('suggestions')}
          className={`flex-1 py-1.5 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'suggestions'
              ? 'bg-amber-400 text-gray-950 font-bold'
              : 'text-gray-400 hover:text-gray-200 hover:bg-[#14283b]'
          }`}
        >
          <Sparkles className="w-3 h-3" />
          <span>IA</span>
          {suggestions.length + advisories.length > 0 && (
            <span className={`text-[9px] px-1.5 rounded-full font-mono font-bold ${
              activeTab === 'suggestions' ? 'bg-gray-950/20 text-gray-950' : 'bg-amber-500/20 text-amber-300'
            }`}>
              {suggestions.length + advisories.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('yaml')}
          className={`flex-1 py-1.5 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'yaml'
              ? 'bg-emerald-400 text-gray-950 font-bold'
              : 'text-gray-400 hover:text-gray-200 hover:bg-[#14283b]'
          }`}
        >
          <FileCode className="w-3 h-3" />
          <span>YAML</span>
        </button>
        <button
          onClick={() => setActiveTab('logs')}
          className={`flex-1 py-1.5 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'logs'
              ? 'bg-cyan-400 text-gray-950 font-bold'
              : 'text-gray-400 hover:text-gray-200 hover:bg-[#14283b]'
          }`}
        >
          <Terminal className="w-3 h-3" />
          <span>Logs</span>
        </button>
        <button
          onClick={() => setActiveTab('describe')}
          className={`flex-1 py-1.5 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1 transition-all cursor-pointer ${
            activeTab === 'describe'
              ? 'bg-violet-400 text-gray-950 font-bold'
              : 'text-gray-400 hover:text-gray-200 hover:bg-[#14283b]'
          }`}
        >
          <Search className="w-3 h-3" />
          <span>Describe</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto mt-3 pr-1 space-y-3.5 text-xs">
        {/* SUGGESTIONS & AI ADVISORIES TAB */}
        {activeTab === 'suggestions' ? (
          <SuggestionsTab
            nodeId={selectedNode.id}
            suggestions={suggestions}
            advisories={advisories}
            isEvaluatingAi={isEvaluatingAi}
            onRunAiAdvisor={onRunAiAdvisor}
            onApplySuggestion={onApplySuggestion}
            onApplyAdvisoryAction={onApplyAdvisoryAction}
            onResolveAllCardAdvisories={onResolveAllCardAdvisories}
          />
        ) : activeTab === 'logs' ? (
          <LogsTab
            namespace={selectedNode.data?.namespace || 'default'}
            name={selectedNode.data?.name || ''}
            isLoadingLogs={isLoadingLogs}
            logsState={logsState}
            copiedLogs={copiedLogs}
            isAnalyzingLogs={isAnalyzingLogs}
            logAnalysis={logAnalysis}
            onRefresh={fetchCardLogs}
            onCopy={() => {
              if (!logsState?.logs) return;
              navigator.clipboard.writeText(logsState.logs);
              setCopiedLogs(true);
              setTimeout(() => setCopiedLogs(false), 1800);
            }}
            onAnalyzeWithAi={handleAnalyzeLogsWithAi}
            onSwitchToDescribe={() => setActiveTab('describe')}
          />
        ) : activeTab === 'describe' ? (
          <DescribeTab
            namespace={selectedNode.data?.namespace || 'default'}
            name={selectedNode.data?.name || ''}
            isLoadingDescribe={isLoadingDescribe}
            describeState={describeState}
            copiedDescribe={copiedDescribe}
            isAnalyzingDescribe={isAnalyzingDescribe}
            describeAnalysis={describeAnalysis}
            onRefresh={fetchCardDescribe}
            onCopy={() => {
              if (!describeState?.describe) return;
              navigator.clipboard.writeText(describeState.describe);
              setCopiedDescribe(true);
              setTimeout(() => setCopiedDescribe(false), 1800);
            }}
            onAnalyzeWithAi={handleAnalyzeDescribeWithAi}
          />
        ) : activeTab === 'yaml' ? (
          <div className="space-y-3">
            <div className="flex justify-between items-center gap-2 flex-wrap text-[11px] text-gray-400">
              <div className="flex items-center gap-1.5">
                <span>{selectedNode.data?.customYaml ? 'YAML Manual (Ativo):' : 'Manifesto compilado:'}</span>
                {selectedNode.data?.customYaml && (
                  <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded text-[9px] font-bold">
                    EDITADO
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {onSaveManualYaml && (
                  <button
                    onClick={() => {
                      if (!isEditingYaml) {
                        setYamlDraft(nodeYaml || '');
                        setYamlValidation(null);
                      }
                      setIsEditingYaml(v => !v);
                    }}
                    className="flex items-center gap-1 px-2 py-1 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 rounded text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    <FileCode className="w-3 h-3" />
                    <span>{isEditingYaml ? 'Cancelar Edição' : 'Editar YAML'}</span>
                  </button>
                )}
                {selectedNode.data?.customYaml && onSaveManualYaml && (
                  <button
                    onClick={() => {
                      onSaveManualYaml(selectedNode.id, undefined, {}, []);
                      setIsEditingYaml(false);
                      setYamlValidation(null);
                    }}
                    className="px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-600 rounded text-[11px] transition-colors cursor-pointer"
                    title="Voltar ao YAML compilado automaticamente"
                  >
                    Restaurar
                  </button>
                )}
                <button
                  onClick={handleCopyYaml}
                  className="flex items-center gap-1 px-2 py-1 bg-[#152a3d] hover:bg-[#1d3953] text-gray-200 border border-[#234563] rounded text-[11px] transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-amber-400" />}
                  <span>{copied ? 'Copiado!' : 'Copiar'}</span>
                </button>
              </div>
            </div>

            {isEditingYaml ? (
              <div className="space-y-2.5">
                <textarea
                  value={yamlDraft}
                  onChange={e => {
                    setYamlDraft(e.target.value);
                    setYamlValidation(null);
                  }}
                  rows={15}
                  spellCheck={false}
                  className="w-full p-3 bg-[#060c12] border border-sky-500/50 rounded-xl font-mono text-[11px] text-emerald-300 leading-relaxed outline-none focus:border-sky-400 resize-y"
                />

                <button
                  onClick={handleValidateEditedYaml}
                  disabled={isValidatingYaml}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-sky-600/30 hover:bg-sky-600/40 disabled:opacity-50 text-sky-200 border border-sky-400/50 rounded-lg font-bold text-xs transition-all cursor-pointer"
                >
                  {isValidatingYaml ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
                  <span>{isValidatingYaml ? 'Validando YAML e impacto nos recursos...' : '🤖 Validar c/ IA & Analisar Impacto'}</span>
                </button>

                {yamlValidation && (
                  <div
                    className={`p-3 rounded-xl border text-[11px] space-y-2 ${
                      !yamlValidation.valid
                        ? 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                        : yamlValidation.propagations.length > 0 || yamlValidation.warnings.length > 0
                        ? 'bg-amber-950/35 border-amber-500/50 text-amber-100'
                        : 'bg-emerald-950/35 border-emerald-500/50 text-emerald-100'
                    }`}
                  >
                    <p className="font-bold">{yamlValidation.summary}</p>

                    {yamlValidation.errors.map((e, i) => (
                      <p key={`err-${i}`} className="text-rose-300">✗ {e}</p>
                    ))}
                    {yamlValidation.warnings.map((w, i) => (
                      <p key={`warn-${i}`} className="text-amber-300">⚠ {w}</p>
                    ))}
                    {yamlValidation.impacts.map((imp, i) => (
                      <p key={`imp-${i}`} className="text-amber-200">
                        ↳ <b>[{imp.targetName}]</b> {imp.message}
                      </p>
                    ))}

                    {yamlValidation.valid && onSaveManualYaml && (
                      <div className="pt-1.5 flex flex-col gap-1.5">
                        {yamlValidation.propagations.length > 0 && (
                          <button
                            onClick={() => {
                              onSaveManualYaml(
                                selectedNode.id,
                                yamlDraft,
                                yamlValidation.syncedNodeData,
                                yamlValidation.propagations.map(p => ({ nodeId: p.nodeId, patch: p.patch }))
                              );
                              setIsEditingYaml(false);
                              setYamlValidation(null);
                            }}
                            className="w-full py-1.5 px-3 bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/50 rounded-lg font-bold text-[11px] transition-all cursor-pointer"
                          >
                            ⚡ Salvar YAML + Corrigir {yamlValidation.propagations.length} Recurso(s) Impactado(s)
                          </button>
                        )}
                        <button
                          onClick={() => {
                            onSaveManualYaml(selectedNode.id, yamlDraft, yamlValidation.syncedNodeData, []);
                            setIsEditingYaml(false);
                            setYamlValidation(null);
                          }}
                          className="w-full py-1.5 px-3 bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 rounded-lg font-bold text-[11px] transition-all cursor-pointer"
                        >
                          💾 Salvar Apenas Este YAML
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <pre className="p-3 bg-[#070e14] border border-[#172d3e] rounded-xl font-mono text-[11px] text-emerald-300 leading-relaxed overflow-x-auto select-text whitespace-pre-wrap">
                {nodeYaml || '# Nenhum YAML gerado para este nó.'}
              </pre>
            )}
          </div>
        ) : (
          /* PROPS TAB */
          <>
            {/* Sugestões Inteligentes de Conexão */}
            {suggestions.length > 0 && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Sugestões de Conexão</span>
                </div>

                <div className="space-y-2">
                  {suggestions.map((s, idx) => (
                    <div key={idx} className="bg-[#122232] p-2.5 rounded-lg border border-[#1f3850] text-[11px] space-y-1.5">
                      <p className="text-gray-300 leading-snug">{s.reason}</p>
                      <button
                        onClick={() => onApplySuggestion(s)}
                        className="w-full flex items-center justify-center gap-1.5 py-1 px-2 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded font-semibold text-[10px] transition-all cursor-pointer"
                      >
                        <Link2 className="w-3 h-3" />
                        <span>Conectar a {s.targetName}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* LIVE ACCESS URL & CREDENTIALS BLOCK */}
            {endpoint && (
              <div className="p-3 bg-[#091827] border border-emerald-500/35 rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-emerald-300 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5" />
                    <span>Acesso & Credenciais Ativas</span>
                  </span>
                  {onOpenAccessPortal && (
                    <button
                      type="button"
                      onClick={() => onOpenAccessPortal(endpoint.id)}
                      className="text-[10px] text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                    >
                      Ver todos
                    </button>
                  )}
                </div>

                {endpoint.url && (
                  <div className="flex items-center justify-between gap-1.5 bg-[#06101a] border border-emerald-500/25 rounded-lg px-2 py-1.5">
                    <a
                      href={endpoint.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-mono text-emerald-300 hover:text-emerald-200 underline truncate flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3 shrink-0" />
                      <span className="truncate">{endpoint.url}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(endpoint.url!);
                        setCopiedCred('url');
                        setTimeout(() => setCopiedCred(null), 1500);
                      }}
                      className="p-1 text-gray-400 hover:text-white cursor-pointer shrink-0"
                      title="Copiar URL"
                    >
                      {copiedCred === 'url' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                )}

                {endpoint.credentials.map((cred, idx) => (
                  <div key={idx} className="bg-[#07121e] border border-[#18314b] rounded-lg p-2 space-y-1 text-[10px]">
                    <div className="text-amber-300 font-bold flex items-center gap-1">
                      <KeyRound className="w-3 h-3" />
                      <span>{cred.label}</span>
                    </div>
                    {cred.username && (
                      <div className="flex items-center justify-between font-mono text-gray-200">
                        <span>Usuário: <b className="text-cyan-200">{cred.username}</b></span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(cred.username!);
                            setCopiedCred(`u-${idx}`);
                            setTimeout(() => setCopiedCred(null), 1500);
                          }}
                          className="p-0.5 text-gray-400 hover:text-white cursor-pointer"
                        >
                          {copiedCred === `u-${idx}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        </button>
                      </div>
                    )}
                    {cred.password && (
                      <div className="flex items-center justify-between font-mono text-gray-200">
                        <span>Senha: <b className="text-amber-200">{showPass ? cred.password : '••••••••'}</b></span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setShowPass(v => !v)}
                            className="p-0.5 text-gray-400 hover:text-white cursor-pointer"
                          >
                            {showPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(cred.password!);
                              setCopiedCred(`p-${idx}`);
                              setTimeout(() => setCopiedCred(null), 1500);
                            }}
                            className="p-0.5 text-gray-400 hover:text-white cursor-pointer"
                          >
                            {copiedCred === `p-${idx}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                      </div>
                    )}
                    {cred.note && <div className="text-gray-400 leading-snug break-all">{cred.note}</div>}
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className="block text-gray-400 mb-1 font-medium">Nome do Recurso</label>
              <input
                type="text"
                value={formData.name || ''}
                onChange={e => handleChange('name', e.target.value)}
                className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
              />
            </div>

            {formData.namespace !== undefined && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">Namespace</label>
                <input
                  type="text"
                  value={formData.namespace || 'default'}
                  onChange={e => handleChange('namespace', e.target.value)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                />
              </div>
            )}

            {/* ROCKET.CHAT WEBHOOK FIELDS */}
            {formData.type === 'rocketchat-webhook' && (
              <div className="space-y-3 pt-2 border-t border-[#1c3349]">
                <div>
                  <label className="block text-gray-400 mb-1 font-medium">Canal de Destino (Channel)</label>
                  <input
                    type="text"
                    value={formData.channel || '#alerts'}
                    onChange={e => handleChange('channel', e.target.value)}
                    placeholder="#alerts"
                    className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-rose-300 outline-none focus:border-sky-500 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-gray-400 mb-1 font-medium">Webhook Path (Incoming Integration)</label>
                  <input
                    type="text"
                    value={formData.webhookPath || '/hooks/alertmanager-token'}
                    onChange={e => handleChange('webhookPath', e.target.value)}
                    placeholder="/hooks/id/token"
                    className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-amber-300 outline-none focus:border-sky-500 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-gray-400 mb-1 font-medium">Nome do Bot</label>
                  <input
                    type="text"
                    value={formData.botUsername || 'Alertmanager Bot'}
                    onChange={e => handleChange('botUsername', e.target.value)}
                    className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 text-xs"
                  />
                </div>
              </div>
            )}

            {/* ROCKET.CHAT / MONGODB DEPLOYMENT FIELDS */}
            {formData.appKind === 'rocketchat' && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">ROOT_URL do Rocket.Chat</label>
                <input
                  type="text"
                  value={formData.rootUrl || 'http://localhost:3000'}
                  onChange={e => handleChange('rootUrl', e.target.value)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                />
              </div>
            )}

            {formData.appKind === 'mongodb' && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">ReplicaSet Name</label>
                <input
                  type="text"
                  value={formData.replicaSet || 'rs0'}
                  onChange={e => handleChange('replicaSet', e.target.value)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-emerald-300 outline-none focus:border-sky-500 font-mono text-xs"
                />
              </div>
            )}

            {/* RABBITMQ BROKER FIELDS */}
            {formData.type === 'rabbitmq-broker' && (
              <div className="space-y-3 pt-2 border-t border-[#1c3349]">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-gray-400 mb-1 font-medium">Porta AMQP</label>
                    <input
                      type="number"
                      value={formData.amqpPort || 5672}
                      onChange={e => handleChange('amqpPort', parseInt(e.target.value) || 5672)}
                      className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-orange-300 outline-none focus:border-sky-500 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-400 mb-1 font-medium">Management UI</label>
                    <input
                      type="number"
                      value={formData.managementPort || 15672}
                      onChange={e => handleChange('managementPort', parseInt(e.target.value) || 15672)}
                      className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-orange-300 outline-none focus:border-sky-500 font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-gray-400 mb-1 font-medium">Usuário Admin</label>
                    <input
                      type="text"
                      value={formData.defaultUser || 'admin'}
                      onChange={e => handleChange('defaultUser', e.target.value)}
                      className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-400 mb-1 font-medium">Senha Admin</label>
                    <div className="flex items-center bg-[#132333] border border-[#233d57] rounded-lg px-2.5 py-1.5 gap-1.5 focus-within:border-sky-500">
                      <input
                        type={showBrokerPass ? 'text' : 'password'}
                        value={formData.defaultPass || 'admin123'}
                        onChange={e => handleChange('defaultPass', e.target.value)}
                        className="w-full bg-transparent text-amber-200 outline-none font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBrokerPass(v => !v)}
                        className="text-gray-400 hover:text-white cursor-pointer shrink-0"
                        title={showBrokerPass ? 'Ocultar senha' : 'Mostrar senha'}
                      >
                        {showBrokerPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-gray-400 mb-1 font-medium">Erlang Cookie</label>
                  <div className="flex items-center bg-[#132333] border border-[#233d57] rounded-lg px-2.5 py-1.5 gap-1.5 focus-within:border-sky-500">
                    <input
                      type={showBrokerCookie ? 'text' : 'password'}
                      value={formData.erlangCookie || 'k8s-visual-sandbox-cookie'}
                      onChange={e => handleChange('erlangCookie', e.target.value)}
                      className="w-full bg-transparent text-gray-100 outline-none font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setShowBrokerCookie(v => !v)}
                      className="text-gray-400 hover:text-white cursor-pointer shrink-0"
                      title={showBrokerCookie ? 'Ocultar cookie' : 'Mostrar cookie'}
                    >
                      {showBrokerCookie ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* MULTI-ITEM RABBITMQ EDITORS (VHOSTS, USERS, EXCHANGES, QUEUES+BINDINGS, POLICIES) */}
            {isRabbitMulti && (
              <RabbitMQInspectorEditor
                formData={formData}
                onChangeField={handleChange}
                knownVhosts={knownVhosts}
                knownExchanges={knownExchanges}
              />
            )}

            {/* MULTI-GROUP PROMETHEUS RULE / RECORDING RULE EDITOR */}
            {isRule && (() => {
              const groups = normalizeRuleGroups(formData);
              const totalRules = groups.reduce((acc: number, g: any) => acc + (g.rules || []).length, 0);
              const query = ruleSearch.trim().toLowerCase();

              return (
                <div className="space-y-3 pt-2 border-t border-[#1c3349]">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h5 className="text-xs font-bold text-gray-100">
                        {formData.type === 'prometheusrule' ? 'Grupos de Alertas' : 'Grupos de Recording Rules'}
                      </h5>
                      <span className="text-[10px] text-gray-400 font-mono">
                        {groups.length} grupo(s) • {totalRules} regra(s) neste card
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleAddRuleGroup}
                      className="flex items-center gap-1 px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Novo Grupo</span>
                    </button>
                  </div>

                  {/* Quick filter for large rule sets (50-100+ rules) */}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={ruleSearch}
                      onChange={e => setRuleSearch(e.target.value)}
                      placeholder="Filtrar grupo, regra, PromQL ou canal..."
                      className="w-full bg-[#11202e] border border-[#213a52] rounded-lg py-1.5 pl-8 pr-2.5 text-[11px] text-gray-200 placeholder-gray-500 outline-none focus:border-sky-500"
                    />
                  </div>

                  {/* Channel suggestions datalist */}
                  {formData.type === 'prometheusrule' && (
                    <datalist id="rocketchat-channel-suggestions">
                      <option value="#alertas-criticos" />
                      <option value="#alertas-warning" />
                      <option value="#alertas-info" />
                      <option value="#alerts" />
                      <option value="#infra" />
                      <option value="#sre-ops" />
                    </datalist>
                  )}

                  {/* Groups Accordion List */}
                  <div className="space-y-2.5">
                    {groups.map((grp: any) => {
                      const filteredRules = (grp.rules || []).filter((r: any) => {
                        if (!query) return true;
                        return (
                          (grp.name || '').toLowerCase().includes(query) ||
                          (r.alert || r.record || '').toLowerCase().includes(query) ||
                          (r.expr || '').toLowerCase().includes(query) ||
                          (r.channel || '').toLowerCase().includes(query)
                        );
                      });
                      if (query && filteredRules.length === 0 && !(grp.name || '').toLowerCase().includes(query)) {
                        return null;
                      }
                      const isExpanded = Boolean(expandedGroups[grp.id] || query);

                      return (
                        <div
                          key={grp.id}
                          className="bg-[#0a1520] border border-[#1d3750] rounded-xl overflow-hidden"
                        >
                          {/* Group Header */}
                          <div className="px-3 py-2 bg-[#102233] flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedGroups(prev => ({ ...prev, [grp.id]: !prev[grp.id] }))
                              }
                              className="flex items-center gap-1.5 min-w-0 text-left flex-1 cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              )}
                              <span className="font-mono font-bold text-xs text-gray-100 truncate">
                                {grp.name}
                              </span>
                              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 shrink-0">
                                {(grp.rules || []).length}
                              </span>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleAddRuleToGroup(grp.id)}
                                title="Adicionar nova regra neste grupo"
                                className="flex items-center gap-0.5 px-2 py-0.5 bg-emerald-600/90 hover:bg-emerald-500 text-white rounded text-[10px] font-bold cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Regra</span>
                              </button>
                              {groups.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRuleGroup(grp.id)}
                                  title="Remover grupo"
                                  className="p-1 text-gray-400 hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Group Body */}
                          {isExpanded && (
                            <div className="p-3 space-y-3">
                              <div className={formData.type === 'recordingrule' ? 'grid grid-cols-3 gap-2' : ''}>
                                <div className={formData.type === 'recordingrule' ? 'col-span-2' : ''}>
                                  <label className="block text-[10px] text-gray-400 mb-0.5 font-medium">
                                    Nome do Grupo
                                  </label>
                                  <input
                                    type="text"
                                    value={grp.name || ''}
                                    onChange={e => handleUpdateGroupField(grp.id, 'name', e.target.value)}
                                    className="w-full bg-[#132333] border border-[#233d57] rounded px-2.5 py-1 text-gray-100 outline-none focus:border-sky-500 font-mono text-[11px]"
                                  />
                                </div>
                                {formData.type === 'recordingrule' && (
                                  <div>
                                    <label className="block text-[10px] text-gray-400 mb-0.5 font-medium">
                                      Intervalo
                                    </label>
                                    <input
                                      type="text"
                                      value={grp.interval || '30s'}
                                      onChange={e => handleUpdateGroupField(grp.id, 'interval', e.target.value)}
                                      className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 outline-none focus:border-sky-500 font-mono text-[11px]"
                                    />
                                  </div>
                                )}
                              </div>

                              {/* Rules inside Group */}
                              <div className="space-y-2">
                                {filteredRules.map((rule: any, rIdx: number) => (
                                  <div
                                    key={rule.id || rIdx}
                                    className="p-2.5 bg-[#0e1c2a] border border-[#1d3852] rounded-lg space-y-2"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[10px] font-mono font-bold text-amber-300">
                                        {formData.type === 'prometheusrule'
                                          ? `Alerta #${rIdx + 1}`
                                          : `Record #${rIdx + 1}`}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveRule(grp.id, rule.id)}
                                        className="text-gray-500 hover:text-rose-400 text-xs cursor-pointer"
                                        title="Remover regra"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </div>

                                    {formData.type === 'prometheusrule' ? (
                                      <>
                                        <div className="grid grid-cols-2 gap-2">
                                          <div>
                                            <label className="block text-[10px] text-gray-400 mb-0.5">Nome do Alerta</label>
                                            <input
                                              type="text"
                                              value={rule.alert || ''}
                                              onChange={e => handleUpdateRuleField(grp.id, rule.id, 'alert', e.target.value)}
                                              className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-rose-200 font-mono text-[11px] outline-none focus:border-sky-500"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] text-gray-400 mb-0.5">
                                              Canal Rocket.Chat
                                            </label>
                                            <div className="relative">
                                              <Hash className="w-3 h-3 text-pink-400 absolute left-2 top-1/2 -translate-y-1/2" />
                                              <input
                                                type="text"
                                                list="rocketchat-channel-suggestions"
                                                value={rule.channel || ''}
                                                onChange={e => handleUpdateRuleField(grp.id, rule.id, 'channel', e.target.value)}
                                                placeholder="#alertas-criticos"
                                                className="w-full bg-[#132333] border border-pink-500/40 rounded pl-6 pr-2 py-1 text-pink-200 font-mono text-[11px] outline-none focus:border-pink-400"
                                              />
                                            </div>
                                          </div>
                                        </div>

                                        <div>
                                          <label className="block text-[10px] text-gray-400 mb-0.5">PromQL (expr)</label>
                                          <textarea
                                            rows={2}
                                            value={rule.expr || ''}
                                            onChange={e => handleUpdateRuleField(grp.id, rule.id, 'expr', e.target.value)}
                                            className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-cyan-300 font-mono text-[11px] outline-none focus:border-sky-500"
                                          />
                                        </div>

                                        <div className="grid grid-cols-3 gap-2">
                                          <div>
                                            <label className="block text-[10px] text-gray-400 mb-0.5">Duração (for)</label>
                                            <input
                                              type="text"
                                              value={rule.duration || '2m'}
                                              onChange={e => handleUpdateRuleField(grp.id, rule.id, 'duration', e.target.value)}
                                              className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 font-mono text-[11px] outline-none"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] text-gray-400 mb-0.5">Severidade</label>
                                            <select
                                              value={rule.severity || 'warning'}
                                              onChange={e => handleUpdateRuleField(grp.id, rule.id, 'severity', e.target.value)}
                                              className="w-full bg-[#132333] border border-[#233d57] rounded px-1.5 py-1 text-gray-100 font-mono text-[11px] outline-none"
                                            >
                                              <option value="critical">critical</option>
                                              <option value="warning">warning</option>
                                              <option value="info">info</option>
                                            </select>
                                          </div>
                                          <div>
                                            <label className="block text-[10px] text-gray-400 mb-0.5">Resumo</label>
                                            <input
                                              type="text"
                                              value={rule.summary || ''}
                                              onChange={e => handleUpdateRuleField(grp.id, rule.id, 'summary', e.target.value)}
                                              className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-200 text-[11px] outline-none"
                                            />
                                          </div>
                                        </div>
                                      </>
                                    ) : (
                                      <>
                                        <div>
                                          <label className="block text-[10px] text-gray-400 mb-0.5">Nome da Métrica (record)</label>
                                          <input
                                            type="text"
                                            value={rule.record || ''}
                                            onChange={e => handleUpdateRuleField(grp.id, rule.id, 'record', e.target.value)}
                                            className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-amber-300 font-mono text-[11px] outline-none focus:border-sky-500"
                                          />
                                        </div>
                                        <div>
                                          <label className="block text-[10px] text-gray-400 mb-0.5">PromQL (expr)</label>
                                          <textarea
                                            rows={2}
                                            value={rule.expr || ''}
                                            onChange={e => handleUpdateRuleField(grp.id, rule.id, 'expr', e.target.value)}
                                            className="w-full bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-cyan-300 font-mono text-[11px] outline-none focus:border-sky-500"
                                          />
                                        </div>
                                      </>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {formData.replicas !== undefined && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">Réplicas (Pods)</label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={formData.replicas}
                  onChange={e => handleChange('replicas', parseInt(e.target.value) || 1)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                />
              </div>
            )}

            {formData.image !== undefined && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">Imagem Docker</label>
                <input
                  type="text"
                  value={formData.image || ''}
                  onChange={e => handleChange('image', e.target.value)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                />
              </div>
            )}

            {formData.serviceType !== undefined && formData.type === 'service' && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">Tipo do Service</label>
                <select
                  value={formData.serviceType || 'ClusterIP'}
                  onChange={e => handleChange('serviceType', e.target.value)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-2 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                >
                  <option value="ClusterIP">ClusterIP</option>
                  <option value="NodePort">NodePort</option>
                  <option value="LoadBalancer">LoadBalancer</option>
                </select>
              </div>
            )}

            {formData.port !== undefined && formData.type !== 'rabbitmq-broker' && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">Porta Principal (Port)</label>
                <input
                  type="number"
                  value={formData.port}
                  onChange={e => handleChange('port', parseInt(e.target.value) || 80)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                />
              </div>
            )}

            {formData.nodeCount !== undefined && (
              <div>
                <label className="block text-gray-400 mb-1 font-medium">Quantidade de Nós</label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={formData.nodeCount}
                  onChange={e => handleChange('nodeCount', parseInt(e.target.value) || 1)}
                  className="w-full bg-[#132333] border border-[#233d57] rounded-lg px-3 py-1.5 text-gray-100 outline-none focus:border-sky-500 font-mono text-xs"
                />
              </div>
            )}

            {/* Key Values for ConfigMap / Secret */}
            {isConfigOrSecret && (
              <div className="pt-2 border-t border-[#1c3349]">
                <label className="block text-gray-400 mb-2 font-medium">Pares Chave / Valor</label>
                <div className="space-y-1.5 max-h-36 overflow-y-auto mb-2">
                  {Object.entries(formData.keys || {}).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between bg-[#132333] px-2 py-1 rounded border border-[#233d57] text-[11px] font-mono">
                      <span className="text-amber-400 truncate max-w-[100px]">{k}</span>
                      <span className="text-gray-400 truncate max-w-[120px]">{String(v)}</span>
                      <button
                        onClick={() => handleRemoveKey(k)}
                        className="text-red-400 hover:text-red-300 ml-1"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="CHAVE"
                    value={newKey}
                    onChange={e => setNewKey(e.target.value)}
                    className="w-1/2 bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 text-[11px] font-mono outline-none"
                  />
                  <input
                    type="text"
                    placeholder="VALOR"
                    value={newValue}
                    onChange={e => setNewValue(e.target.value)}
                    className="w-1/2 bg-[#132333] border border-[#233d57] rounded px-2 py-1 text-gray-100 text-[11px] font-mono outline-none"
                  />
                  <button
                    onClick={handleAddKey}
                    className="px-2 py-1 bg-sky-600 hover:bg-sky-500 rounded text-white font-bold"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer */}
      <div className="pt-3 mt-3 border-t border-[#1c3349] flex justify-between items-center">
        <button
          onClick={() => onDeleteNode(selectedNode.id)}
          className="flex items-center gap-1 text-red-400 hover:text-red-300 text-xs font-semibold transition-colors cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" /> Remover Nó
        </button>
        <button
          onClick={onClose}
          className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold text-xs transition-colors cursor-pointer"
        >
          Concluído
        </button>
      </div>
    </div>
  );
};
