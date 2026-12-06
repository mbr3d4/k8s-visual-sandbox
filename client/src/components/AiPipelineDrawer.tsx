import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Bot,
  X,
  Minimize2,
  Maximize2,
  Play,
  ClipboardCheck,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Terminal,
  Copy,
  Check,
  Sparkles,
  RefreshCw,
  Circle,
  MinusCircle,
  ExternalLink,
  KeyRound,
  Globe,
  GitBranch,
  RotateCcw
} from 'lucide-react';
import { Node, Edge } from 'reactflow';
import { ClusterEndpoint } from '../types';

export interface AiStatus {
  enabled: boolean;
  online: boolean;
  baseUrl: string;
  model: string;
  modelAvailable: boolean;
  availableModels: string[];
  reason?: string;
}

interface PipelineJob {
  id: string;
  name: string;
  status: 'pending' | 'running' | 'passed' | 'failed' | 'skipped';
  summary?: string;
}

interface LogEntry {
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error' | 'ai';
  message: string;
}

interface PlanAction {
  action: 'create' | 'update' | 'duplicate';
  kind: string;
  name: string;
  namespace: string;
  reason: string;
}

interface PlanValidation {
  id: string;
  category: string;
  title: string;
  status: 'pass' | 'warn' | 'fail';
  what: string;
  how: string;
  why: string;
  evidence?: string[];
}

interface PlanWave {
  wave: number;
  key: string;
  title: string;
  items: { kind: string; name: string; namespace: string }[];
}

interface TechDebtItem {
  id: string;
  targetKind: string;
  targetName: string;
  targetNamespace: string;
  reason: string;
  autoFixAction: string;
}

export interface ChannelTypoFix {
  from: string;
  fromSlug: string;
  to: string;
  toSlug: string;
  distance: number;
  similarityPct: number;
  alerts: string[];
  nodeIds?: string[];
}

interface ChannelFinding {
  status: 'exists' | 'typo' | 'missing';
  requested: string;
  slug: string;
  suggestedExisting?: string;
  suggestedSlug?: string;
  distance?: number;
  similarityPct?: number;
  alerts: string[];
  nodeIds?: string[];
  resolution?: string;
  message: string;
}

interface ChannelPlan {
  existingChannels: string[];
  findings: ChannelFinding[];
  typoFixes: ChannelTypoFix[];
  channelsToCreate: {
    channel: string;
    slug: string;
    alerts: string[];
    nodeIds?: string[];
  }[];
  hasIssues?: boolean;
}

interface PlanPayload {
  actions: PlanAction[];
  blockers: string[];
  warnings: string[];
  validations?: PlanValidation[];
  waves?: PlanWave[];
  techDebt?: TechDebtItem[];
  channelPlan?: ChannelPlan;
  summary: {
    toCreate: number;
    toUpdate: number;
    duplicates: number;
    warnings: number;
    blockers: number;
    techDebt?: number;
    waves?: number;
    totalManifests: number;
  };
  passed: boolean;
  aiReview?: {
    verdict: string;
    summary: string;
    validatedItems?: {
      item: string;
      how?: string;
      why?: string;
      status?: string;
    }[];
    risks?: string[];
    recommendations?: string[];
  } | null;
}

interface TestCheck {
  id: string;
  component: string;
  name: string;
  passed: boolean;
  details: string;
}

interface AiPipelineDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeCluster: string | null;
  manifestsYaml: string;
  nodes: Node[];
  edges: Edge[];
  endpoints?: ClusterEndpoint[];
  onOpenAccessPortal?: () => void;
  onFixWithAi?: () => void;
  onPipelineSuccess?: () => void;
  onApplyChannelFixes?: (fixes: ChannelTypoFix[]) => void;
  initialMode?: 'plan' | 'full' | 'verify' | null;
  onClearInitialMode?: () => void;
}

export const AiPipelineDrawer: React.FC<AiPipelineDrawerProps> = ({
  isOpen,
  onClose,
  activeCluster,
  manifestsYaml,
  nodes,
  edges,
  endpoints = [],
  onOpenAccessPortal,
  onFixWithAi,
  onPipelineSuccess,
  onApplyChannelFixes,
  initialMode,
  onClearInitialMode
}) => {
  const [minimized, setMinimized] = useState(false);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [jobs, setJobs] = useState<PipelineJob[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [plan, setPlan] = useState<PlanPayload | null>(null);
  const [checks, setChecks] = useState<TestCheck[]>([]);
  const [finalStatus, setFinalStatus] = useState<'PASSED' | 'FAILED' | 'PLAN_READY' | null>(null);
  const [finalVerdict, setFinalVerdict] = useState<string | null>(null);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [appliedTypoFix, setAppliedTypoFix] = useState(false);
  const [gitopsStatus, setGitopsStatus] = useState<{
    installed: boolean;
    giteaUrl?: string;
    argocdUrl?: string;
    argocdApp?: { syncStatus?: string; healthStatus?: string; shortRevision?: string } | null;
  } | null>(null);
  const [autoRollback, setAutoRollback] = useState(false);
  const [gitopsRunInfo, setGitopsRunInfo] = useState<{
    commitSha: string;
    shortSha: string;
    giteaCommitUrl?: string;
    argocdAppUrl?: string;
    syncStatus?: string;
    healthStatus?: string;
  } | null>(null);
  const [rollbackAvailable, setRollbackAvailable] = useState<{
    commitSha: string;
    shortSha: string;
    reason?: string;
  } | null>(null);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [rollbackDone, setRollbackDone] = useState<{ shortRevertSha: string; giteaCommitUrl?: string } | null>(null);
  const logsEndRef = useRef<HTMLDivElement>(null);

  const fetchGitopsStatus = useCallback(async () => {
    if (!activeCluster) {
      setGitopsStatus(null);
      return;
    }
    try {
      const res = await fetch(`/api/clusters/${encodeURIComponent(activeCluster)}/gitops`);
      if (res.ok) {
        const data = await res.json();
        setGitopsStatus(data.status || { installed: Boolean(data.installed) });
      }
    } catch {
      setGitopsStatus(null);
    }
  }, [activeCluster]);

  const fetchAiStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status');
      if (res.ok) {
        const data = await res.json();
        setAiStatus(data);
      }
    } catch {
      setAiStatus(null);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      fetchAiStatus();
      fetchGitopsStatus();
    }
  }, [isOpen, fetchAiStatus, fetchGitopsStatus]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const runPipeline = useCallback(
    async (mode: 'plan' | 'full' | 'verify') => {
      if (isRunning) return;
      if (!activeCluster) {
        setLogs([
          {
            timestamp: new Date().toISOString(),
            level: 'error',
            message: 'Nenhum cluster ativo selecionado. Crie ou selecione um cluster Kind primeiro.'
          }
        ]);
        return;
      }

      setMinimized(false);
      setIsRunning(true);
      setFinalStatus(null);
      setFinalVerdict(null);
      setAppliedTypoFix(false);
      setGitopsRunInfo(null);
      setRollbackAvailable(null);
      setRollbackDone(null);
      setLogs([]);
      if (mode !== 'full') {
        setPlan(null);
      }
      if (mode === 'plan') {
        setChecks([]);
      }

      try {
        const cleanNodes = nodes.map(n => ({
          id: n.id,
          data: {
            ...n.data,
            onTrigger: undefined,
            onViewYaml: undefined
          }
        }));

        const res = await fetch('/api/ai/pipeline', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cluster: activeCluster,
            manifests: manifestsYaml,
            nodes: cleanNodes,
            edges,
            mode,
            deployStrategy: 'auto',
            autoRollback
          })
        });

        if (!res.ok || !res.body) {
          throw new Error(`Erro HTTP ${res.status} ao iniciar pipeline IA.`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const chunk of parts) {
            const line = chunk
              .split('\n')
              .find(l => l.startsWith('data: '));
            if (!line) continue;

            try {
              const evt = JSON.parse(line.slice(6));
              if (evt.type === 'init') {
                setJobs(evt.jobs || []);
              } else if (evt.type === 'job') {
                setJobs(prev =>
                  prev.map(j =>
                    j.id === evt.id
                      ? { ...j, status: evt.status, summary: evt.summary || j.summary }
                      : j
                  )
                );
              } else if (evt.type === 'log') {
                setLogs(prev => [
                  ...prev,
                  {
                    timestamp: evt.timestamp || new Date().toISOString(),
                    level: evt.level || 'info',
                    message: evt.message
                  }
                ]);
              } else if (evt.type === 'plan') {
                setPlan(evt.plan);
              } else if (evt.type === 'channel_fixes') {
                if (Array.isArray(evt.fixes) && evt.fixes.length > 0) {
                  onApplyChannelFixes?.(evt.fixes);
                  setAppliedTypoFix(true);
                }
              } else if (evt.type === 'gitops') {
                setGitopsRunInfo({
                  commitSha: evt.commitSha,
                  shortSha: evt.shortSha,
                  giteaCommitUrl: evt.giteaCommitUrl,
                  argocdAppUrl: evt.argocdAppUrl,
                  syncStatus: evt.syncStatus,
                  healthStatus: evt.healthStatus
                });
              } else if (evt.type === 'tests') {
                setChecks(evt.checks || []);
              } else if (evt.type === 'done') {
                setFinalStatus(evt.status);
                if (evt.verdict) setFinalVerdict(evt.verdict);
                if (evt.plan) setPlan(evt.plan);
                if (evt.checks) setChecks(evt.checks);
                if (evt.gitops) setGitopsRunInfo(evt.gitops);
                if (evt.rollbackAvailable) setRollbackAvailable(evt.rollbackAvailable);
                if (evt.rollback) setRollbackDone(evt.rollback);
                if (evt.status === 'PASSED') {
                  onPipelineSuccess?.();
                }
                fetchGitopsStatus();
              }
            } catch {}
          }
        }
      } catch (err: any) {
        setLogs(prev => [
          ...prev,
          {
            timestamp: new Date().toISOString(),
            level: 'error',
            message: `Falha de conexão com a pipeline IA: ${err.message}`
          }
        ]);
        setFinalStatus('FAILED');
      } finally {
        setIsRunning(false);
      }
    },
    [isRunning, activeCluster, manifestsYaml, nodes, edges, autoRollback, onPipelineSuccess, onApplyChannelFixes, fetchGitopsStatus]
  );

  const handleManualRollback = async () => {
    if (!activeCluster || !rollbackAvailable?.commitSha || isRollingBack) return;
    try {
      setIsRollingBack(true);
      const res = await fetch(`/api/clusters/${encodeURIComponent(activeCluster)}/gitops/rollback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commitSha: rollbackAvailable.commitSha,
          reason: rollbackAvailable.reason || 'Rollback confirmado pelo operador via Safety Gate'
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Falha no rollback GitOps');
      setRollbackDone({
        shortRevertSha: data.shortRevertSha,
        giteaCommitUrl: data.giteaCommitUrl
      });
      setRollbackAvailable(null);
      setLogs(prev => [
        ...prev,
        {
          timestamp: new Date().toISOString(),
          level: 'success',
          message: `↩️ Rollback GitOps concluído! Revert commit ${data.shortRevertSha} aplicado pelo ArgoCD (${data.syncStatus}/${data.healthStatus}).`
        }
      ]);
      fetchGitopsStatus();
      onPipelineSuccess?.();
    } catch (err: any) {
      setLogs(prev => [
        ...prev,
        {
          timestamp: new Date().toISOString(),
          level: 'error',
          message: `Falha ao executar Rollback GitOps: ${err.message}`
        }
      ]);
    } finally {
      setIsRollingBack(false);
    }
  };

  // Trigger automatically when opened with an initialMode
  useEffect(() => {
    if (isOpen && initialMode && !isRunning) {
      const m = initialMode;
      onClearInitialMode?.();
      runPipeline(m);
    }
  }, [isOpen, initialMode, isRunning, onClearInitialMode, runPipeline]);

  if (!isOpen) return null;

  const handleCopyLogs = () => {
    const text = logs
      .map(l => `[${new Date(l.timestamp).toLocaleTimeString()}] [${l.level.toUpperCase()}] ${l.message}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopiedLogs(true);
    setTimeout(() => setCopiedLogs(false), 1800);
  };

  // Minimized floating pill
  if (minimized) {
    const activeJob = jobs.find(j => j.status === 'running');
    return (
      <div className="fixed right-6 bottom-16 z-40">
        <button
          onClick={() => setMinimized(false)}
          className="flex items-center gap-2.5 px-4 py-2.5 bg-[#0d1c2b] hover:bg-[#13293e] border border-sky-500/50 rounded-full shadow-2xl text-xs text-gray-100 font-bold cursor-pointer transition-all"
        >
          {isRunning ? (
            <Loader2 className="w-4 h-4 text-sky-400 animate-spin" />
          ) : finalStatus === 'PASSED' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          ) : finalStatus === 'FAILED' ? (
            <XCircle className="w-4 h-4 text-rose-400" />
          ) : (
            <Bot className="w-4 h-4 text-sky-400" />
          )}
          <span>
            {isRunning && activeJob
              ? `IA: ${activeJob.name}...`
              : finalStatus === 'PASSED'
              ? 'Pipeline IA Concluída'
              : finalStatus === 'FAILED'
              ? 'Pipeline IA Falhou'
              : 'Agente IA Pipeline'}
          </span>
          <Maximize2 className="w-3.5 h-3.5 text-gray-400" />
        </button>
      </div>
    );
  }

  const getJobIcon = (status: PipelineJob['status']) => {
    switch (status) {
      case 'running':
        return <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin shrink-0" />;
      case 'passed':
        return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
      case 'failed':
        return <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
      case 'skipped':
        return <MinusCircle className="w-3.5 h-3.5 text-gray-500 shrink-0" />;
      default:
        return <Circle className="w-3.5 h-3.5 text-gray-600 shrink-0" />;
    }
  };

  return (
    <div className="fixed right-5 top-20 bottom-14 w-[540px] max-w-[94vw] bg-[#0a1521]/95 backdrop-blur-md border border-sky-500/40 rounded-2xl shadow-2xl z-40 flex flex-col overflow-hidden animate-in fade-in slide-in-from-right duration-200">
      {/* Header */}
      <div className="px-4 py-3 bg-[#0e1e2e] border-b border-[#1c364f] flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 bg-sky-500/15 border border-sky-500/30 rounded-xl text-sky-400 shrink-0">
            <Bot className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="font-bold text-sm text-gray-100 flex items-center gap-2 truncate">
              <span>Agente SRE IA • Pipeline</span>
              {aiStatus && (
                <span
                  className={`text-[9px] font-mono px-1.5 py-0.5 rounded-full border ${
                    aiStatus.online && aiStatus.modelAvailable
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {aiStatus.online && aiStatus.modelAvailable ? 'Ollama Online' : 'Fallback Motor'}
                </span>
              )}
            </h3>
            <p className="text-[10px] text-gray-400 font-mono truncate">
              LangChain ➔ {aiStatus?.model || 'qwen38-davidau-iq2m'} • Cluster:{' '}
              <span className="text-sky-300">{activeCluster || 'nenhum'}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={fetchAiStatus}
            title="Verificar status do Ollama"
            className="p-1.5 hover:bg-[#193047] rounded-lg text-gray-400 hover:text-gray-100 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setMinimized(true)}
            title="Minimizar tela flutuante"
            className="p-1.5 hover:bg-[#193047] rounded-lg text-gray-400 hover:text-gray-100 transition-colors cursor-pointer"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            title="Fechar painel"
            className="p-1.5 hover:bg-[#193047] rounded-lg text-gray-400 hover:text-gray-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="px-4 py-2.5 bg-[#0b1724] border-b border-[#193047] flex flex-wrap items-center gap-2 select-none">
        <button
          onClick={() => runPipeline('plan')}
          disabled={isRunning || !activeCluster || !manifestsYaml.trim()}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-40 text-amber-300 border border-amber-500/40 rounded-lg text-xs font-bold transition-all cursor-pointer"
        >
          <ClipboardCheck className="w-3.5 h-3.5" />
          <span>Gerar Plan (IA)</span>
        </button>

        <button
          onClick={() => runPipeline('full')}
          disabled={isRunning || !activeCluster || !manifestsYaml.trim()}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-all shadow-md cursor-pointer"
        >
          {isRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          <span>Plan + Implantar + Testar</span>
        </button>

        <button
          onClick={() => runPipeline('verify')}
          disabled={isRunning || !activeCluster}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 text-sky-300 border border-sky-500/40 rounded-lg text-xs font-semibold transition-all cursor-pointer"
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Testar Cluster</span>
        </button>

        <div className="ml-auto flex items-center gap-2 flex-wrap">
          {gitopsStatus?.installed ? (
            <>
              <span className="flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px] font-bold">
                <GitBranch className="w-3 h-3" />
                GitOps (Gitea + ArgoCD)
              </span>
              <label
                className="flex items-center gap-1.5 text-[10px] text-gray-300 bg-[#102030] border border-[#1d364d] px-2 py-1 rounded-md cursor-pointer"
                title="Quando desligado (padrão), exige confirmação em 1 clique antes de executar git revert"
              >
                <input
                  type="checkbox"
                  checked={autoRollback}
                  onChange={e => setAutoRollback(e.target.checked)}
                  className="accent-amber-500 cursor-pointer"
                />
                <span>Auto-Rollback</span>
              </label>
            </>
          ) : (
            <span className="px-2 py-1 rounded-md bg-slate-800/70 border border-slate-700 text-slate-400 text-[10px] font-mono">
              Modo Direto (kubectl)
            </span>
          )}
        </div>
      </div>

      {/* GitOps Commit & Safety Rollback Gate Banner */}
      {(gitopsRunInfo || rollbackAvailable || rollbackDone) && (
        <div className="px-4 py-2 bg-[#0c1a28] border-b border-[#193047] flex flex-wrap items-center justify-between gap-2 text-xs">
          {gitopsRunInfo && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-[11px] font-bold flex items-center gap-1">
                <GitBranch className="w-3 h-3" />
                {gitopsRunInfo.shortSha}
              </span>
              {gitopsRunInfo.syncStatus && (
                <span className="text-[11px] text-gray-300 font-mono">
                  ArgoCD: <strong className="text-sky-300">{gitopsRunInfo.syncStatus}</strong> /{' '}
                  <strong className={gitopsRunInfo.healthStatus === 'Healthy' ? 'text-emerald-300' : 'text-amber-300'}>
                    {gitopsRunInfo.healthStatus}
                  </strong>
                </span>
              )}
              {gitopsRunInfo.giteaCommitUrl && (
                <a
                  href={gitopsRunInfo.giteaCommitUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-sky-400 hover:underline flex items-center gap-0.5"
                >
                  Gitea <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {gitopsRunInfo.argocdAppUrl && (
                <a
                  href={gitopsRunInfo.argocdAppUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-cyan-400 hover:underline flex items-center gap-0.5"
                >
                  ArgoCD <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {rollbackAvailable && (
            <button
              onClick={handleManualRollback}
              disabled={isRollingBack}
              className="flex items-center gap-1.5 px-3 py-1 bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white rounded-lg text-[11px] font-bold shadow cursor-pointer"
            >
              {isRollingBack ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
              <span>Executar Rollback GitOps (git revert {rollbackAvailable.shortSha})</span>
            </button>
          )}

          {rollbackDone && (
            <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[11px] font-bold flex items-center gap-1.5">
              <RotateCcw className="w-3.5 h-3.5 text-amber-300" />
              Rollback aplicado: revert {rollbackDone.shortRevertSha}
            </span>
          )}
        </div>
      )}

      {/* Scrollable Middle Area: Jobs + Plan Diff + Integration Tests + Verdict */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Pipeline Jobs Workflow */}
        {jobs.length > 0 && (
          <div className="bg-[#0d1c2b] border border-[#1a334c] rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-gray-300 uppercase tracking-wider">
              <span>Workflow / Jobs da Pipeline</span>
              {finalStatus && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
                    finalStatus === 'PASSED'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : finalStatus === 'PLAN_READY'
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  {finalStatus === 'PASSED'
                    ? 'CONCLUÍDO (100% TESTES OK)'
                    : finalStatus === 'PLAN_READY'
                    ? 'PLAN APROVADO'
                    : 'FALHOU / BLOQUEADO'}
                </span>
              )}
            </div>

            <div className="space-y-1.5">
              {jobs.map(job => (
                <div
                  key={job.id}
                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                    job.status === 'running'
                      ? 'bg-sky-500/10 border-sky-500/40 text-sky-200'
                      : job.status === 'passed'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                      : job.status === 'failed'
                      ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                      : 'bg-[#0a1521] border-[#162b40] text-gray-400'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {getJobIcon(job.status)}
                    <span className="font-semibold truncate">{job.name}</span>
                  </div>
                  {job.summary && (
                    <span className="text-[10px] font-mono opacity-85 truncate max-w-[230px]" title={job.summary}>
                      {job.summary}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Terraform-style Plan Section */}
        {plan && (
          <div className="bg-[#0d1c2b] border border-[#1a334c] rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4" />
                <span>Terraform-Style Plan</span>
              </h4>
              <div className="flex items-center gap-1.5 text-[10px] font-mono">
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                  +{plan.summary.toCreate} criar
                </span>
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                  ~{plan.summary.toUpdate} atualizar
                </span>
                {plan.summary.blockers > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold">
                    !{plan.summary.blockers} bloqueio(s)
                  </span>
                )}
              </div>
            </div>

            {/* Blockers */}
            {plan.blockers.length > 0 && (
              <div className="p-2.5 bg-rose-950/50 border border-rose-500/40 rounded-lg space-y-1">
                <div className="text-[11px] font-bold text-rose-300 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Bloqueios detectados (implantação impedida):</span>
                </div>
                {plan.blockers.map((b, i) => (
                  <p key={i} className="text-[11px] text-rose-200 leading-snug pl-5">
                    • {b}
                  </p>
                ))}
              </div>
            )}

            {/* Warnings */}
            {plan.warnings.length > 0 && (
              <div className="p-2.5 bg-amber-950/40 border border-amber-500/30 rounded-lg space-y-1">
                <div className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Avisos:</span>
                </div>
                {plan.warnings.map((w, i) => (
                  <p key={i} className="text-[11px] text-amber-200 leading-snug pl-5">
                    • {w}
                  </p>
                ))}
              </div>
            )}

            {/* Detailed Audit Checklist (O quê / Como / Por quê) */}
            {plan.validations && plan.validations.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                  Auditoria Detalhada ({plan.validations.filter(v => v.status === 'pass').length}/{plan.validations.length} OK)
                </div>
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                  {plan.validations.map(v => (
                    <div
                      key={v.id}
                      className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${
                        v.status === 'pass'
                          ? 'bg-emerald-950/25 border-emerald-500/25'
                          : v.status === 'warn'
                          ? 'bg-amber-950/30 border-amber-500/35'
                          : 'bg-rose-950/40 border-rose-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-gray-100 flex items-center gap-1.5">
                          {v.status === 'pass' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : v.status === 'warn' ? (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                          )}
                          <span>{v.category}: {v.title}</span>
                        </span>
                      </div>
                      <div className="pl-5 space-y-0.5 text-[10px] leading-snug">
                        <p className="text-gray-200"><b className="text-sky-300">O quê:</b> {v.what}</p>
                        <p className="text-gray-300"><b className="text-amber-300">Como:</b> {v.how}</p>
                        <p className="text-gray-400"><b className="text-emerald-300">Por quê:</b> {v.why}</p>
                        {v.evidence && v.evidence.length > 0 && (
                          <div className="pt-1 mt-1 border-t border-white/10 font-mono text-[10px] text-cyan-200/90 space-y-0.5">
                            {v.evidence.map((ev, i) => (
                              <div key={i}>↳ {ev}</div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* AI Specialist Plan Review */}
            {plan.aiReview && (
              <div className="p-3 bg-sky-950/40 border border-sky-500/30 rounded-lg space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-sky-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Auditoria LangChain ({aiStatus?.model || 'Ollama'})</span>
                  </span>
                  <span
                    className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] ${
                      plan.aiReview.verdict === 'APPROVE'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {plan.aiReview.verdict}
                  </span>
                </div>
                <p className="text-[11px] text-gray-200 leading-relaxed">{plan.aiReview.summary}</p>

                {plan.aiReview.validatedItems && plan.aiReview.validatedItems.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-sky-500/20">
                    <div className="text-[10px] font-bold text-cyan-300 uppercase">Pontos Validados pela IA:</div>
                    {plan.aiReview.validatedItems.map((vi, i) => (
                      <div key={i} className="bg-[#091624] p-2 rounded border border-sky-500/20 text-[10px] space-y-0.5">
                        <div className="font-bold text-gray-100">✓ {vi.item}</div>
                        {vi.how && <div className="text-gray-300"><b className="text-amber-300">Como:</b> {vi.how}</div>}
                        {vi.why && <div className="text-gray-400"><b className="text-emerald-300">Por quê:</b> {vi.why}</div>}
                      </div>
                    ))}
                  </div>
                )}

                {plan.aiReview.risks && plan.aiReview.risks.length > 0 && (
                  <div className="pt-1 border-t border-sky-500/20">
                    <div className="text-[10px] font-bold text-amber-300 uppercase mb-0.5">Riscos Identificados:</div>
                    <ul className="text-[10px] text-amber-200/90 space-y-0.5 pl-3">
                      {plan.aiReview.risks.map((rk, i) => (
                        <li key={i}>⚠ {rk}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {plan.aiReview.recommendations && plan.aiReview.recommendations.length > 0 && (
                  <div className="pt-1 border-t border-sky-500/20">
                    <div className="text-[10px] font-bold text-sky-300 uppercase mb-0.5">Recomendações:</div>
                    <ul className="text-[10px] text-sky-200/90 space-y-0.5 pl-3">
                      {plan.aiReview.recommendations.map((rec, i) => (
                        <li key={i}>• {rec}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Rocket.Chat Alert Channels & Typo Detection */}
            {plan.channelPlan && plan.channelPlan.findings && plan.channelPlan.findings.length > 0 && (
              <div className="p-2.5 bg-[#091624] border border-pink-500/35 rounded-lg space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold text-pink-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Canais Rocket.Chat & Detecção de Typos ({plan.channelPlan.findings.length})</span>
                  </span>
                  {plan.channelPlan.typoFixes.length > 0 && onApplyChannelFixes && (
                    <button
                      onClick={() => {
                        onApplyChannelFixes(plan.channelPlan!.typoFixes);
                        setAppliedTypoFix(true);
                      }}
                      disabled={appliedTypoFix}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold transition-all cursor-pointer ${
                        appliedTypoFix
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                          : 'bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40'
                      }`}
                    >
                      {appliedTypoFix ? '✓ Cards atualizados' : 'Corrigir typos nos cards'}
                    </button>
                  )}
                </div>

                {plan.channelPlan.existingChannels.length > 0 && (
                  <div className="text-[10px] text-gray-400 font-mono">
                    Canais ativos no cluster: <span className="text-gray-200">{plan.channelPlan.existingChannels.join(', ')}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  {plan.channelPlan.findings.map((f, idx) => (
                    <div
                      key={idx}
                      className={`p-2 rounded border text-[10px] space-y-0.5 ${
                        f.status === 'exists'
                          ? 'bg-emerald-950/25 border-emerald-500/25 text-emerald-200'
                          : f.status === 'typo'
                          ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                          : 'bg-sky-950/30 border-sky-500/35 text-sky-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-mono font-bold">
                        <span>
                          {f.status === 'exists'
                            ? `✓ ${f.requested}`
                            : f.status === 'typo'
                            ? `⚠ ${f.requested} ➔ ${f.suggestedExisting} (${f.similarityPct}% similar)`
                            : `+ ${f.requested} (novo canal + webhook)`}
                        </span>
                        <span className="text-[9px] uppercase opacity-80">
                          {f.status === 'exists' ? 'EXISTE' : f.status === 'typo' ? 'AUTO-REMAP' : 'AUTO-CRIAR'}
                        </span>
                      </div>
                      <div className="text-gray-300 leading-snug">{f.message}</div>
                      {f.alerts && f.alerts.length > 0 && (
                        <div className="text-[9px] font-mono text-gray-400">
                          Alertas roteados: {f.alerts.join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Deployment Waves Order */}
            {plan.waves && plan.waves.length > 0 && (
              <div className="p-2.5 bg-[#091522] border border-[#1b3650] rounded-lg space-y-1.5">
                <div className="text-[10px] font-bold text-sky-300 uppercase tracking-wider">
                  Ordem de Instalação por Dependência ({plan.waves.length} ondas)
                </div>
                {plan.waves.map(w => (
                  <div key={w.wave} className="text-[10px] font-mono text-gray-300 leading-snug">
                    <span className="text-amber-300 font-bold">Onda {w.wave}</span> ({w.title}):{' '}
                    <span className="text-gray-400">{w.items.map(i => `${i.kind}/${i.name}`).join(', ')}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Technical Debt Auto-Reconciliation */}
            {plan.techDebt && plan.techDebt.length > 0 && (
              <div className="p-2.5 bg-amber-950/35 border border-amber-500/40 rounded-lg space-y-1.5">
                <div className="text-[10px] font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Pendências Técnicas (Ajuste Automático em Recursos Existentes)</span>
                </div>
                {plan.techDebt.map(td => (
                  <div key={td.id} className="text-[10px] space-y-0.5 pl-4">
                    <div className="text-amber-200 font-semibold">{td.targetNamespace}/{td.targetName} — {td.reason}</div>
                    <div className="text-emerald-300 font-mono">↳ Auto-ajuste: {td.autoFixAction}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Diff Resource List */}
            <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-[11px] bg-[#071019] p-2 rounded-lg border border-[#162b40]">
              {plan.actions.map((a, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`font-bold w-4 text-center ${
                        a.action === 'create'
                          ? 'text-emerald-400'
                          : a.action === 'update'
                          ? 'text-sky-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {a.action === 'create' ? '+' : a.action === 'update' ? '~' : '!'}
                    </span>
                    <span className="text-gray-400">{a.kind}</span>
                    <span className="text-gray-100 truncate">
                      {a.namespace !== '-' ? `${a.namespace}/${a.name}` : a.name}
                    </span>
                  </div>
                  <span className="text-[10px] text-gray-500 shrink-0">{a.action}</span>
                </div>
              ))}
            </div>

            {/* Approve & Apply CTA when Plan Ready */}
            {finalStatus === 'PLAN_READY' && plan.passed && !isRunning && (
              <button
                onClick={() => runPipeline('full')}
                className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-all"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Aprovar Plan ➔ Implantar & Validar Tudo</span>
              </button>
            )}
          </div>
        )}

        {/* Integration Tests Results */}
        {checks.length > 0 && (
          <div className="bg-[#0d1c2b] border border-[#1a334c] rounded-xl p-3.5 space-y-2">
            <h4 className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>
                Testes Funcionais & Integrações ({checks.filter(c => c.passed).length}/{checks.length})
              </span>
            </h4>
            <div className="space-y-1.5">
              {checks.map(c => (
                <div
                  key={c.id}
                  className={`p-2 rounded-lg border text-xs ${
                    c.passed
                      ? 'bg-emerald-950/30 border-emerald-500/30'
                      : 'bg-rose-950/40 border-rose-500/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-gray-100 flex items-center gap-1.5">
                      {c.passed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      )}
                      <span>{c.component}</span>
                      <span className="text-gray-400 font-normal">• {c.name}</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-300 mt-1 pl-5 leading-snug font-mono">
                    {c.details}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Final Verdict Banner */}
        {finalVerdict && (
          <div
            className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
              finalStatus === 'PASSED'
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-100'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-100'
            }`}
          >
            <div className="font-bold flex items-center gap-1.5">
              {finalStatus === 'PASSED' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-400" />
              )}
              <span>
                {finalStatus === 'PASSED'
                  ? 'Parecer Final da IA: Ambiente Aprovado'
                  : 'Parecer Final da IA: Validação Reprovada'}
              </span>
            </div>
            <p className="leading-relaxed whitespace-pre-wrap text-[11px] opacity-95">{finalVerdict}</p>
            {finalStatus !== 'PASSED' && onFixWithAi && (
              <div className="pt-2 flex items-center gap-2">
                <button
                  onClick={onFixWithAi}
                  className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/50 rounded-lg font-bold text-xs transition-all cursor-pointer shadow-lg shadow-emerald-950/40"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                  <span>⚡ Corrigir c/ IA (Avaliar &amp; Resolver Pendências)</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Quick Access Links & Credentials after PASSED pipeline */}
        {finalStatus === 'PASSED' && endpoints.length > 0 && (
          <div className="bg-[#0d1c2b] border border-cyan-500/40 rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                <Globe className="w-4 h-4" />
                <span>Acessos & Credenciais dos Recursos ({endpoints.length})</span>
              </h4>
              {onOpenAccessPortal && (
                <button
                  onClick={onOpenAccessPortal}
                  className="text-[10px] font-bold px-2 py-0.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 rounded cursor-pointer"
                >
                  Abrir Central Completa
                </button>
              )}
            </div>
            <div className="space-y-1.5">
              {endpoints.map(ep => {
                const cred = ep.credentials.find(c => c.username || c.password);
                return (
                  <div
                    key={ep.id}
                    className="p-2 bg-[#08131f] border border-[#18334e] rounded-lg flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-bold text-gray-100 flex items-center gap-1.5 truncate">
                        <span>{ep.displayTitle}</span>
                        {cred && (
                          <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 inline-flex items-center gap-1">
                            <KeyRound className="w-2.5 h-2.5" />
                            {cred.username || '-'}{cred.password ? ` / ${cred.password}` : ''}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-gray-400 truncate">
                        {ep.url || ep.internalDns}
                      </div>
                    </div>
                    {ep.url && (
                      <a
                        href={ep.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold rounded flex items-center gap-1 shrink-0"
                      >
                        <span>Abrir</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Idle Welcome State */}
        {jobs.length === 0 && logs.length === 0 && (
          <div className="p-5 bg-[#0d1c2b] border border-[#1a334c] rounded-xl text-center space-y-2">
            <Bot className="w-8 h-8 text-sky-400 mx-auto" />
            <h4 className="text-xs font-bold text-gray-100">Pipeline Inteligente com LangChain + Ollama</h4>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Use <b>Gerar Plan (IA)</b> para inspecionar duplicatas, dependências e diffs antes de aplicar, ou{' '}
              <b>Plan + Implantar + Testar</b> para executar toda a pipeline com validação real de métricas, APIs e filas RabbitMQ.
            </p>
          </div>
        )}
      </div>

      {/* Persistent Live Streaming Log Box */}
      <div className="h-44 bg-[#050b11] border-t border-[#1a334c] flex flex-col shrink-0">
        <div className="px-3 py-1.5 bg-[#09141f] border-b border-[#162b40] flex items-center justify-between text-[10px] text-gray-400 select-none">
          <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-sky-300">
            <Terminal className="w-3 h-3" />
            <span>Logs em Tempo Real ({logs.length})</span>
            {isRunning && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
          </span>
          <button
            onClick={handleCopyLogs}
            disabled={logs.length === 0}
            className="flex items-center gap-1 px-2 py-0.5 bg-[#122536] hover:bg-[#1a354d] disabled:opacity-40 text-gray-200 rounded border border-[#22425f] cursor-pointer"
          >
            {copiedLogs ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span>{copiedLogs ? 'Copiado' : 'Copiar'}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 font-mono text-[11px] space-y-1 select-text">
          {logs.length === 0 ? (
            <span className="text-gray-600">Aguardando execução da pipeline...</span>
          ) : (
            logs.map((entry, idx) => (
              <div key={idx} className="leading-snug flex gap-2">
                <span className="text-gray-600 shrink-0">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
                <span
                  className={
                    entry.level === 'error'
                      ? 'text-rose-400'
                      : entry.level === 'warn'
                      ? 'text-amber-300'
                      : entry.level === 'success'
                      ? 'text-emerald-400'
                      : entry.level === 'ai'
                      ? 'text-cyan-300'
                      : 'text-gray-300'
                  }
                >
                  {entry.message}
                </span>
              </div>
            ))
          )}
          <div ref={logsEndRef} />
        </div>
      </div>
    </div>
  );
};
