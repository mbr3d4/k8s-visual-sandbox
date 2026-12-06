import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  History,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Database,
  FileJson,
  Download,
  Copy,
  Check,
  Terminal,
  Bot,
  ArrowRight,
  AlertTriangle,
  ShieldCheck,
  Loader2
} from 'lucide-react';

interface AuditListItem {
  id: string;
  cluster: string;
  type: string;
  status: string;
  model: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  beforeCount: number;
  afterCount: number;
  changesCount: number;
  techDebtCount: number;
  testsTotal: number;
  testsPassed: number;
  logsCount: number;
  verdictPreview: string;
  inCluster: boolean;
  namespace: string;
  configMapName: string;
}

interface AuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCluster: string | null;
}

export const AuditModal: React.FC<AuditModalProps> = ({ isOpen, onClose, activeCluster }) => {
  const [items, setItems] = useState<AuditListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<any>(null);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'summary' | 'diff' | 'checks' | 'logs'>('summary');
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchList = useCallback(async () => {
    if (!activeCluster) return;
    setIsLoadingList(true);
    try {
      const res = await fetch(`/api/audits?cluster=${encodeURIComponent(activeCluster)}`);
      if (res.ok) {
        const data = await res.json();
        const list: AuditListItem[] = data.items || [];
        setItems(list);
        if (list.length > 0 && !selectedId) {
          setSelectedId(list[0].id);
        }
      }
    } catch {}
    finally {
      setIsLoadingList(false);
    }
  }, [activeCluster, selectedId]);

  const fetchDetail = useCallback(
    async (id: string) => {
      if (!activeCluster || !id) return;
      setIsLoadingDetail(true);
      try {
        const res = await fetch(
          `/api/audits/${encodeURIComponent(id)}?cluster=${encodeURIComponent(activeCluster)}`
        );
        if (res.ok) {
          const data = await res.json();
          setSelectedRecord(data);
        }
      } catch {}
      finally {
        setIsLoadingDetail(false);
      }
    },
    [activeCluster]
  );

  useEffect(() => {
    if (isOpen) {
      fetchList();
    }
  }, [isOpen, fetchList]);

  useEffect(() => {
    if (isOpen && selectedId) {
      fetchDetail(selectedId);
    }
  }, [isOpen, selectedId, fetchDetail]);

  if (!isOpen) return null;

  const matchesTypeFilter = (item: AuditListItem, filter: string) => {
    if (filter === 'all') return true;
    if (filter === 'plan') return item.type === 'plan' || item.type === 'full';
    if (filter === 'deploy') return item.type === 'deploy' || item.type === 'full';
    if (filter === 'verify') return item.type === 'verify' || item.type === 'full';
    return item.type === filter;
  };

  const filteredItems = items.filter(i => matchesTypeFilter(i, typeFilter));

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleDownload = (filename: string, content: string, mime = 'application/json') => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const statusBadge = (status: string) => {
    if (status === 'PASSED' || status === 'COMPLETED') {
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    }
    if (status === 'PLAN_READY') {
      return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
    }
    return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
  };

  const kubectlCmd = selectedRecord
    ? `kubectl get cm ${selectedRecord.id} -n sandbox-audit --context kind-${selectedRecord.cluster} -o jsonpath='{.data.summary\\.txt}'`
    : '';

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-[#0b1520] border border-[#1d3852] rounded-2xl w-full max-w-6xl h-[88vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-[#0e1d2c] border-b border-[#1b344d] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-emerald-400">
              <History className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-100 flex items-center gap-2">
                <span>Auditoria & Histórico de Execuções</span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  namespace: sandbox-audit
                </span>
              </h3>
              <p className="text-xs text-gray-400">
                Gravado diretamente no cluster <b className="text-sky-300 font-mono">{activeCluster || '-'}</b> (ConfigMaps em <code className="text-emerald-300">sandbox-audit</code>) + espelho JSON local.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={fetchList}
              disabled={isLoadingList}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14283b] hover:bg-[#1c3852] text-gray-200 border border-[#234563] rounded-lg text-xs font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-[#1a334b] rounded-lg text-gray-400 hover:text-gray-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Split Content */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Sidebar: Audit Timeline List */}
          <div className="w-80 bg-[#09131d] border-r border-[#182e42] flex flex-col">
            {/* Filters */}
            <div className="p-2.5 border-b border-[#182e42] flex flex-wrap gap-1">
              {[
                { id: 'all', label: `Todos (${items.length})` },
                { id: 'full', label: 'Full' },
                { id: 'plan', label: 'Plan' },
                { id: 'verify', label: 'Verify' },
                { id: 'advise', label: 'Advise' },
                { id: 'deploy', label: 'Deploy' }
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setTypeFilter(tab.id)}
                  className={`px-2 py-1 rounded text-[10px] font-semibold transition-all cursor-pointer ${
                    typeFilter === tab.id
                      ? 'bg-sky-500 text-gray-950 font-bold'
                      : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Records List */}
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {filteredItems.length === 0 ? (
                <div className="text-center py-10 px-4 text-xs text-gray-500 space-y-2">
                  <Database className="w-6 h-6 mx-auto text-gray-600" />
                  <p>Nenhum registro de auditoria encontrado neste cluster.</p>
                  <p className="text-[11px]">
                    Execute um <b>Plan IA</b>, <b>Avaliar Integrações</b> ou <b>Deploy</b> para gravar automaticamente em <code>sandbox-audit</code>.
                  </p>
                </div>
              ) : (
                filteredItems.map(item => (
                  <button
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      selectedId === item.id
                        ? 'bg-[#12263a] border-sky-400/70 shadow-md'
                        : 'bg-[#0d1a27] border-[#193047] hover:border-[#294c6e]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[10px] font-mono uppercase font-bold text-sky-300">
                        {item.type}
                      </span>
                      <span
                        className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${statusBadge(
                          item.status
                        )}`}
                      >
                        {item.status}
                      </span>
                    </div>

                    <div className="text-[11px] font-mono text-gray-200 truncate" title={item.id}>
                      {item.id}
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-gray-400 font-mono">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(item.startedAt).toLocaleString()}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap text-[9px] font-mono">
                      <span className="px-1.5 py-0.5 rounded bg-[#08121c] text-gray-300 border border-[#193047]">
                        {item.beforeCount} ➔ {item.afterCount} rec.
                      </span>
                      {item.testsTotal > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
                          Testes {item.testsPassed}/{item.testsTotal}
                        </span>
                      )}
                      {item.inCluster && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/25">
                          No Cluster
                        </span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right Pane: Full Audit Inspection */}
          <div className="flex-1 flex flex-col min-w-0 bg-[#070f17]">
            {isLoadingDetail ? (
              <div className="flex-1 flex items-center justify-center text-gray-400 gap-2 text-xs">
                <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                <span>Carregando registro do cluster...</span>
              </div>
            ) : !selectedRecord ? (
              <div className="flex-1 flex items-center justify-center text-gray-500 text-xs">
                Selecione um registro de auditoria à esquerda para inspecionar.
              </div>
            ) : (
              <>
                {/* Detail Tabs */}
                <div className="px-5 py-2.5 bg-[#0a1521] border-b border-[#182e42] flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex gap-1.5">
                    {[
                      { id: 'summary', label: 'Resumo & Decisão IA' },
                      { id: 'diff', label: 'Antes vs Depois' },
                      { id: 'checks', label: 'Validações & Testes' },
                      { id: 'logs', label: `Logs (${(selectedRecord.logs || []).length}) & JSON` }
                    ].map(tab => (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as any)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                          activeTab === tab.id
                            ? 'bg-sky-500 text-gray-950 font-bold'
                            : 'text-gray-400 hover:text-gray-200 hover:bg-[#132536]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() =>
                        handleDownload(
                          `${selectedRecord.id}.json`,
                          JSON.stringify(selectedRecord, null, 2)
                        )
                      }
                      className="flex items-center gap-1 px-2.5 py-1 bg-[#14283b] hover:bg-[#1c3852] text-gray-200 border border-[#234563] rounded text-[11px] font-semibold cursor-pointer"
                    >
                      <FileJson className="w-3.5 h-3.5 text-amber-400" />
                      <span>Baixar JSON</span>
                    </button>
                    {selectedRecord.summaryText && (
                      <button
                        onClick={() =>
                          handleDownload(
                            `${selectedRecord.id}.txt`,
                            selectedRecord.summaryText,
                            'text/plain'
                          )
                        }
                        className="flex items-center gap-1 px-2.5 py-1 bg-[#14283b] hover:bg-[#1c3852] text-gray-200 border border-[#234563] rounded text-[11px] font-semibold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-sky-400" />
                        <span>Baixar Relatório .txt</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Detail Body */}
                <div className="flex-1 overflow-y-auto p-5 space-y-4 select-text">
                  {/* TAB 1: SUMMARY & AI DECISIONS */}
                  {activeTab === 'summary' && (
                    <>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="p-3 bg-[#0d1c2b] border border-[#1a334c] rounded-xl">
                          <span className="text-[10px] text-gray-400 uppercase font-bold">Status</span>
                          <div className="mt-1">
                            <span
                              className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${statusBadge(
                                selectedRecord.status
                              )}`}
                            >
                              {selectedRecord.status}
                            </span>
                          </div>
                        </div>
                        <div className="p-3 bg-[#0d1c2b] border border-[#1a334c] rounded-xl">
                          <span className="text-[10px] text-gray-400 uppercase font-bold">Operação</span>
                          <p className="text-sm font-mono font-bold text-sky-300 mt-0.5 uppercase">
                            {selectedRecord.type}
                          </p>
                        </div>
                        <div className="p-3 bg-[#0d1c2b] border border-[#1a334c] rounded-xl">
                          <span className="text-[10px] text-gray-400 uppercase font-bold">Modelo IA</span>
                          <p className="text-xs font-mono text-cyan-300 mt-1 truncate">
                            {selectedRecord.model || '-'}
                          </p>
                        </div>
                        <div className="p-3 bg-[#0d1c2b] border border-[#1a334c] rounded-xl">
                          <span className="text-[10px] text-gray-400 uppercase font-bold">Duração</span>
                          <p className="text-sm font-mono font-bold text-gray-100 mt-0.5">
                            {((selectedRecord.durationMs || 0) / 1000).toFixed(1)}s
                          </p>
                        </div>
                      </div>

                      {/* In-Cluster Access Command */}
                      <div className="p-3.5 bg-[#091522] border border-emerald-500/30 rounded-xl space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                            <Database className="w-3.5 h-3.5" />
                            <span>Armazenado no Cluster: ConfigMap sandbox-audit/{selectedRecord.id}</span>
                          </span>
                          <button
                            onClick={() => handleCopy('kubectl', kubectlCmd)}
                            className="flex items-center gap-1 px-2 py-0.5 bg-[#122638] hover:bg-[#1a3650] text-gray-200 rounded border border-[#244666] text-[10px] cursor-pointer"
                          >
                            {copiedKey === 'kubectl' ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedKey === 'kubectl' ? 'Copiado' : 'Copiar kubectl'}</span>
                          </button>
                        </div>
                        <code className="block font-mono text-[11px] text-emerald-200 bg-[#050b11] p-2 rounded border border-[#152a3e] break-all">
                          {kubectlCmd}
                        </code>
                      </div>

                      {/* GitOps Commit & ArgoCD Sync Info */}
                      {(selectedRecord as any).gitops && (
                        <div className="p-3.5 bg-emerald-950/25 border border-emerald-500/35 rounded-xl space-y-1.5 text-xs">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <span className="font-bold text-emerald-300">
                              🔀 GitOps (Gitea + ArgoCD + Kustomize) — Commit {(selectedRecord as any).gitops.shortSha}
                            </span>
                            <span className="text-[10px] font-mono text-emerald-200 bg-emerald-500/20 px-2 py-0.5 rounded">
                              ArgoCD: {(selectedRecord as any).gitops.syncStatus} / {(selectedRecord as any).gitops.healthStatus}
                            </span>
                          </div>
                          {Array.isArray((selectedRecord as any).gitops.files) && (selectedRecord as any).gitops.files.length > 0 && (
                            <p className="text-[11px] font-mono text-gray-300">
                              Arquivos: {(selectedRecord as any).gitops.files.join(', ')}
                            </p>
                          )}
                          {(selectedRecord as any).rollback && (
                            <p className="text-[11px] text-amber-300 font-mono">
                              ↩️ Rollback aplicado: revert {(selectedRecord as any).rollback.shortRevertSha}
                            </p>
                          )}
                        </div>
                      )}

                      {/* LLMOps Telemetry & Model Invocation Audit */}
                      {(selectedRecord as any).llmTelemetry && (() => {
                        const t = (selectedRecord as any).llmTelemetry;
                        return (
                          <div className="p-4 bg-[#0a1624] border border-violet-500/35 rounded-xl space-y-3">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                              <span className="text-xs font-bold text-violet-300 flex items-center gap-1.5">
                                <Bot className="w-4 h-4 text-violet-400" />
                                <span>Auditoria LLMOps — Interações com o Modelo ({t.model || selectedRecord.model})</span>
                              </span>
                              <span className="text-[10px] font-mono text-gray-400">
                                {t.totalCalls || 0} chamada(s) • {((t.totalLatencyMs || 0) / 1000).toFixed(1)}s • ~{t.totalEstimatedInputTokens || 0} in / ~{t.totalEstimatedOutputTokens || 0} out tokens
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                              <div className="p-2 rounded-lg bg-[#0d1d2e] border border-[#1a334c]">
                                <span className="text-[9px] text-gray-400 uppercase block">Invocado</span>
                                <span className={`font-mono font-bold ${t.invoked ? 'text-emerald-300' : 'text-amber-300'}`}>
                                  {t.invoked ? 'SIM' : 'NÃO'}
                                </span>
                              </div>
                              <div className="p-2 rounded-lg bg-[#0d1d2e] border border-[#1a334c]">
                                <span className="text-[9px] text-gray-400 uppercase block">Respondeu</span>
                                <span className={`font-mono font-bold ${t.responded ? 'text-emerald-300' : 'text-rose-300'}`}>
                                  {t.responded ? 'SIM' : 'NÃO'}
                                </span>
                              </div>
                              <div className="p-2 rounded-lg bg-[#0d1d2e] border border-[#1a334c]">
                                <span className="text-[9px] text-gray-400 uppercase block">JSON Válido</span>
                                <span className={`font-mono font-bold ${t.validJson ? 'text-emerald-300' : 'text-amber-300'}`}>
                                  {t.validJson ? 'SIM' : 'NÃO'}
                                </span>
                              </div>
                              <div className="p-2 rounded-lg bg-[#0d1d2e] border border-[#1a334c]">
                                <span className="text-[9px] text-gray-400 uppercase block">Timeout</span>
                                <span className={`font-mono font-bold ${t.timedOut ? 'text-rose-400' : 'text-emerald-300'}`}>
                                  {t.timedOut ? 'SIM' : 'NÃO'}
                                </span>
                              </div>
                              <div className="p-2 rounded-lg bg-[#0d1d2e] border border-[#1a334c]">
                                <span className="text-[9px] text-gray-400 uppercase block">Fallback</span>
                                <span className={`font-mono font-bold ${t.fallbackTriggered ? 'text-amber-300' : 'text-emerald-300'}`}>
                                  {t.fallbackTriggered ? 'SIM' : 'NÃO'}
                                </span>
                              </div>
                            </div>

                            {t.fallbackTriggered && t.fallbackReason && (
                              <div className="px-3 py-1.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-[11px] text-amber-200">
                                <strong>Condição que acionou Fallback:</strong> {t.fallbackReason}
                              </div>
                            )}

                            {t.suggestionOrigin && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="text-gray-400 font-semibold">Origem das Sugestões:</span>
                                <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-300 font-mono">
                                  Ollama IA: {t.suggestionOrigin.ollama ?? 0}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-mono">
                                  Determinístico: {t.suggestionOrigin.deterministic ?? 0}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-rose-300 font-mono">
                                  Guardrails: {t.suggestionOrigin.hardGuardrails ?? 0}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-purple-500/15 border border-purple-500/35 text-purple-300 font-mono">
                                  Conexões IA: {t.suggestionOrigin.recommendedEdgesByAi ?? 0}
                                </span>
                              </div>
                            )}

                            {Array.isArray(t.interactions) && t.interactions.length > 0 && (
                              <div className="space-y-1.5 pt-1">
                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                                  Interações Registradas com o Modelo
                                </span>
                                {t.interactions.map((ix: any, i: number) => (
                                  <div
                                    key={i}
                                    className="p-2.5 rounded-lg bg-[#08121d] border border-[#162b40] text-[11px] font-mono space-y-1"
                                  >
                                    <div className="flex items-center justify-between flex-wrap gap-2 text-gray-200">
                                      <span className="font-bold text-violet-300">
                                        #{i + 1} {ix.stage}
                                      </span>
                                      <span className="text-[10px] text-gray-400">
                                        {ix.latencyMs}ms • ~{ix.estimatedInputTokens}in / ~{ix.estimatedOutputTokens}out •{' '}
                                        {ix.timedOut ? 'TIMEOUT' : ix.responded ? 'OK' : 'SEM RESPOSTA'}
                                      </span>
                                    </div>
                                    {ix.fallbackReason && (
                                      <div className="text-[10px] text-amber-300">↳ Fallback: {ix.fallbackReason}</div>
                                    )}
                                    {(ix.rawStreamOutput || ix.responsePreview || ix.promptFull || ix.promptPreview) && (
                                      <details className="pt-1">
                                        <summary className="text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer select-none font-semibold">
                                          Ver Stream Completo / Prompt & Resposta ({ix.streamChunks ? `${ix.streamChunks} chunks • ` : ''}{ix.responseChars || 0} chars)
                                        </summary>
                                        <div className="mt-2 space-y-2">
                                          {(ix.promptFull || ix.promptPreview) && (
                                            <div>
                                              <div className="text-[9px] uppercase text-gray-400 mb-0.5">Prompt Enviado ao Modelo</div>
                                              <pre className="p-2 rounded bg-[#050b11] border border-[#1a334c] text-[10px] text-gray-300 max-h-48 overflow-auto whitespace-pre-wrap break-words">
                                                {ix.promptFull || ix.promptPreview}
                                              </pre>
                                            </div>
                                          )}
                                          {(ix.rawStreamOutput || ix.responsePreview) && (
                                            <div>
                                              <div className="text-[9px] uppercase text-cyan-400 mb-0.5">Stream Bruto / Resposta do Modelo</div>
                                              <pre className="p-2 rounded bg-[#050b11] border border-cyan-500/30 text-[10px] text-cyan-200 max-h-64 overflow-auto whitespace-pre-wrap break-words">
                                                {ix.rawStreamOutput || ix.responsePreview}
                                              </pre>
                                            </div>
                                          )}
                                        </div>
                                      </details>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* AI Decisions */}
                      {selectedRecord.aiDecisions?.planReview && (
                        <div className="p-4 bg-sky-950/35 border border-sky-500/35 rounded-xl space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                              <Bot className="w-4 h-4" />
                              <span>Decisão da IA no Plan</span>
                            </span>
                            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                              {selectedRecord.aiDecisions.planReview.verdict}
                            </span>
                          </div>
                          <p className="text-xs text-gray-100 leading-relaxed">
                            {selectedRecord.aiDecisions.planReview.summary}
                          </p>
                          {(selectedRecord.aiDecisions.planReview.recommendations || []).length > 0 && (
                            <ul className="text-[11px] text-sky-200/90 space-y-0.5 pl-4 list-disc">
                              {selectedRecord.aiDecisions.planReview.recommendations.map((r: string, i: number) => (
                                <li key={i}>{r}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {selectedRecord.aiDecisions?.advisorSummary && (
                        <div className="p-4 bg-cyan-950/30 border border-cyan-500/30 rounded-xl space-y-2">
                          <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                            <Bot className="w-4 h-4" />
                            <span>Decisão da IA (Avaliação de Integrações)</span>
                          </span>
                          <p className="text-xs text-gray-100 leading-relaxed">
                            {selectedRecord.aiDecisions.advisorSummary.summary}
                          </p>
                          {(selectedRecord.aiDecisions.advisorSummary.installOrder || []).length > 0 && (
                            <div className="text-[11px] font-mono text-amber-300">
                              Ordem recomendada: {selectedRecord.aiDecisions.advisorSummary.installOrder.join(' ➔ ')}
                            </div>
                          )}
                        </div>
                      )}

                      {selectedRecord.aiDecisions?.finalVerdict && (
                        <div className="p-4 bg-[#0d1c2b] border border-emerald-500/35 rounded-xl space-y-1.5">
                          <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                            <ShieldCheck className="w-4 h-4" />
                            <span>Parecer Final da IA</span>
                          </span>
                          <p className="text-xs text-gray-100 leading-relaxed whitespace-pre-wrap">
                            {selectedRecord.aiDecisions.finalVerdict}
                          </p>
                        </div>
                      )}
                    </>
                  )}

                  {/* TAB 2: BEFORE VS AFTER & CHANGES */}
                  {activeTab === 'diff' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* BEFORE */}
                        <div className="p-4 bg-[#0d1c2b] border border-[#1a334c] rounded-xl space-y-2">
                          <h4 className="text-xs font-bold text-amber-300 uppercase">
                            Como estava ANTES ({selectedRecord.beforeState?.resourceCount ?? 0} recursos)
                          </h4>
                          <p className="text-[11px] text-gray-400 font-mono">
                            Namespaces: {(selectedRecord.beforeState?.namespaces || []).join(', ') || '-'}
                          </p>
                          <div className="space-y-1 max-h-56 overflow-y-auto font-mono text-[11px]">
                            {(selectedRecord.beforeState?.resources || []).length === 0 ? (
                              <span className="text-gray-500">Cluster limpo (nenhum workload antes).</span>
                            ) : (
                              (selectedRecord.beforeState?.resources || []).map((r: any, idx: number) => (
                                <div key={idx} className="flex justify-between gap-2 bg-[#08131e] px-2 py-1 rounded">
                                  <span className="text-gray-200 truncate">
                                    <b className="text-sky-300">{r.kind}</b> {r.namespace}/{r.name}
                                  </span>
                                  <span className="text-gray-400 shrink-0">{r.status}</span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        {/* AFTER */}
                        <div className="p-4 bg-[#0d1c2b] border border-emerald-500/30 rounded-xl space-y-2">
                          <h4 className="text-xs font-bold text-emerald-300 uppercase">
                            Como ficou DEPOIS ({selectedRecord.afterState?.resourceCount ?? 0} recursos)
                          </h4>
                          <p className="text-[11px] text-gray-400 font-mono">
                            Namespaces: {(selectedRecord.afterState?.namespaces || []).join(', ') || '-'}
                          </p>
                          <div className="space-y-1 max-h-56 overflow-y-auto font-mono text-[11px]">
                            {(selectedRecord.afterState?.resources || []).length === 0 ? (
                              <span className="text-gray-500">Nenhum recurso após a operação.</span>
                            ) : (
                              (selectedRecord.afterState?.resources || []).map((r: any, idx: number) => (
                                <div key={idx} className="flex justify-between gap-2 bg-[#08131e] px-2 py-1 rounded">
                                  <span className="text-gray-200 truncate">
                                    <b className="text-emerald-300">{r.kind}</b> {r.namespace}/{r.name}
                                  </span>
                                  <span className="text-gray-400 shrink-0">{r.status}</span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Changes / Actions / Waves / Tech Debt */}
                      <div className="p-4 bg-[#0d1c2b] border border-[#1a334c] rounded-xl space-y-3">
                        <h4 className="text-xs font-bold text-sky-300 uppercase flex items-center gap-1.5">
                          <ArrowRight className="w-4 h-4" />
                          <span>O que foi alterado / planejado</span>
                        </h4>

                        {(selectedRecord.changes?.actions || []).length > 0 && (
                          <div className="space-y-1 font-mono text-[11px]">
                            {selectedRecord.changes.actions.map((a: any, i: number) => (
                              <div key={i} className="flex items-center gap-2 bg-[#08131e] px-2.5 py-1 rounded">
                                <span
                                  className={`font-bold ${
                                    a.action === 'create'
                                      ? 'text-emerald-400'
                                      : a.action === 'update'
                                      ? 'text-sky-400'
                                      : 'text-rose-400'
                                  }`}
                                >
                                  {a.action === 'create' ? '+' : a.action === 'update' ? '~' : '!'}
                                </span>
                                <span className="text-gray-200">
                                  {a.kind} {a.namespace !== '-' ? `${a.namespace}/${a.name}` : a.name}
                                </span>
                                <span className="text-gray-500 text-[10px] ml-auto">{a.reason}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {(selectedRecord.changes?.techDebt || []).length > 0 && (
                          <div className="p-3 bg-amber-950/35 border border-amber-500/35 rounded-lg space-y-1 text-xs">
                            <div className="font-bold text-amber-300 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>Pendências Técnicas Reconciliadas:</span>
                            </div>
                            {selectedRecord.changes.techDebt.map((td: any, i: number) => (
                              <div key={i} className="text-[11px] text-amber-100 pl-4">
                                • <b>{td.targetNamespace}/{td.targetName}</b>: {td.reason} ➔{' '}
                                <span className="text-emerald-300 font-mono">{td.autoFixAction}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {(selectedRecord.changes?.appliedLines || []).length > 0 && (
                          <div className="space-y-1">
                            <span className="text-[10px] uppercase font-bold text-gray-400">Saída kubectl apply:</span>
                            <pre className="p-2.5 bg-[#050b11] rounded border border-[#162b40] font-mono text-[11px] text-emerald-300">
                              {selectedRecord.changes.appliedLines.join('\n')}
                            </pre>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 3: VALIDATIONS & TESTS */}
                  {activeTab === 'checks' && (
                    <div className="space-y-4">
                      {(selectedRecord.validations || []).length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-xs font-bold text-amber-300 uppercase">
                            Validações do Plan (O quê / Como / Por quê)
                          </h4>
                          {selectedRecord.validations.map((v: any, idx: number) => (
                            <div
                              key={idx}
                              className="p-3 bg-[#0d1c2b] border border-[#1a334c] rounded-xl text-xs space-y-1"
                            >
                              <div className="font-bold text-gray-100 flex items-center gap-1.5">
                                {v.status === 'pass' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-rose-400" />
                                )}
                                <span>{v.category}: {v.title}</span>
                              </div>
                              <p className="text-[11px] text-gray-200"><b className="text-sky-300">O quê:</b> {v.what}</p>
                              <p className="text-[11px] text-gray-300"><b className="text-amber-300">Como:</b> {v.how}</p>
                              <p className="text-[11px] text-gray-400"><b className="text-emerald-300">Por quê:</b> {v.why}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {(selectedRecord.tests || []).length > 0 && (
                        <div className="space-y-2">
                          <h4 className="text-xs font-bold text-emerald-300 uppercase">
                            Testes de Integração & E2E
                          </h4>
                          {selectedRecord.tests.map((t: any, idx: number) => (
                            <div
                              key={idx}
                              className={`p-3 rounded-xl border text-xs ${
                                t.passed
                                  ? 'bg-emerald-950/25 border-emerald-500/30'
                                  : 'bg-rose-950/35 border-rose-500/40'
                              }`}
                            >
                              <div className="font-bold text-gray-100 flex items-center gap-1.5">
                                {t.passed ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                                ) : (
                                  <XCircle className="w-3.5 h-3.5 text-rose-400" />
                                )}
                                <span>{t.component} • {t.name}</span>
                              </div>
                              <p className="text-[11px] text-gray-300 mt-1 font-mono">{t.details}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {(selectedRecord.validations || []).length === 0 && (selectedRecord.tests || []).length === 0 && (
                        <div className="text-xs text-gray-500 p-6 text-center">
                          Nenhuma validação ou teste registrado neste evento.
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: LOGS & RAW JSON */}
                  {activeTab === 'logs' && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                            <Terminal className="w-3.5 h-3.5" />
                            <span>Log Completo da Execução ({(selectedRecord.logs || []).length} linhas)</span>
                          </span>
                          <button
                            onClick={() =>
                              handleCopy(
                                'json',
                                JSON.stringify(selectedRecord, null, 2)
                              )
                            }
                            className="flex items-center gap-1 px-2.5 py-1 bg-[#14283b] hover:bg-[#1c3852] text-gray-200 border border-[#234563] rounded text-[11px] cursor-pointer"
                          >
                            {copiedKey === 'json' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'json' ? 'JSON Copiado!' : 'Copiar JSON Completo'}</span>
                          </button>
                        </div>

                        <div className="p-3 bg-[#04090f] border border-[#162b40] rounded-xl font-mono text-[11px] space-y-1 max-h-[52vh] overflow-y-auto">
                          {(selectedRecord.logs || []).map((l: any, idx: number) => (
                            <div key={idx} className="flex gap-2 leading-snug">
                              <span className="text-gray-600 shrink-0">
                                {new Date(l.timestamp).toLocaleTimeString()}
                              </span>
                              <span
                                className={
                                  l.level === 'error'
                                    ? 'text-rose-400'
                                    : l.level === 'warn'
                                    ? 'text-amber-300'
                                    : l.level === 'success'
                                    ? 'text-emerald-400'
                                    : l.level === 'ai'
                                    ? 'text-cyan-300'
                                    : 'text-gray-300'
                                }
                              >
                                {l.message}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
