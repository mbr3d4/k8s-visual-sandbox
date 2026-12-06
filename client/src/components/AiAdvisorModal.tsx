import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Sparkles,
  Bot,
  Wrench,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  Loader2,
  CheckCircle2,
  XCircle,
  Circle,
  MinusCircle,
  ExternalLink,
  Terminal,
  Copy,
  Check
} from 'lucide-react';
import { Node } from 'reactflow';
import { CardAdvisory, CardAdvisoryAction } from '../types';

export interface AiAdvisorReport {
  summary: string;
  installOrder: string[];
  reasoning?: string[];
  model?: string;
  updatedAt: string;
}

export interface AdvisorStep {
  id: string;
  name: string;
  status: 'pending' | 'running' | 'passed' | 'failed' | 'skipped';
  summary?: string;
}

export interface AdvisorLog {
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error' | 'ai';
  message: string;
}

export interface LiveAiStream {
  tokens: number;
  elapsedSec: number;
  preview: string;
}

interface AiAdvisorModalProps {
  isOpen: boolean;
  onClose: () => void;
  isEvaluating: boolean;
  activeCluster: string | null;
  report: AiAdvisorReport | null;
  steps: AdvisorStep[];
  logs: AdvisorLog[];
  liveStream: LiveAiStream | null;
  advisoriesByNode: Record<string, CardAdvisory[]>;
  nodes: Node[];
  onReEvaluate: () => void;
  onSelectCard: (nodeId: string) => void;
  onApplyAdvisoryAction?: (nodeId: string, action: CardAdvisoryAction) => void;
  onResolveAllAdvisories?: () => void;
  onOpenPlanPipeline: () => void;
}

export const AiAdvisorModal: React.FC<AiAdvisorModalProps> = ({
  isOpen,
  onClose,
  isEvaluating,
  activeCluster,
  report,
  steps,
  logs,
  liveStream,
  advisoriesByNode,
  nodes,
  onReEvaluate,
  onSelectCard,
  onApplyAdvisoryAction,
  onResolveAllAdvisories,
  onOpenPlanPipeline
}) => {
  const [copiedLogs, setCopiedLogs] = useState(false);
  const logsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, isOpen]);

  if (!isOpen) return null;

  const nodeMap = new Map(nodes.map(n => [n.id, n]));
  const groupedEntries = Object.entries(advisoriesByNode).filter(
    ([nodeId, list]) => nodeMap.has(nodeId) && list.length > 0
  );
  const totalAdvisories = groupedEntries.reduce((acc, [, list]) => acc + list.length, 0);
  const techDebtCount = groupedEntries.reduce(
    (acc, [, list]) => acc + list.filter(a => a.kind === 'tech-debt' || a.severity === 'error').length,
    0
  );

  const handleCopyLogs = () => {
    const text = logs
      .map(l => `[${new Date(l.timestamp).toLocaleTimeString()}] [${l.level.toUpperCase()}] ${l.message}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopiedLogs(true);
    setTimeout(() => setCopiedLogs(false), 1800);
  };

  const getStepIcon = (status: AdvisorStep['status']) => {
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
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-[#0b1520] border border-sky-500/40 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-3.5 bg-[#0e1d2c] border-b border-[#1b344d] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-500/15 border border-amber-500/30 rounded-xl text-amber-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-100 flex items-center gap-2">
                <span>Avaliação de Integrações & Arquitetura IA</span>
                {report?.model && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    {report.model}
                  </span>
                )}
              </h3>
              <p className="text-xs text-gray-400">
                Cluster: <span className="font-mono text-sky-300">{activeCluster || 'standalone'}</span>
                {report?.updatedAt && (
                  <span className="ml-2 text-gray-500">
                    • Última conclusão às {new Date(report.updatedAt).toLocaleTimeString()}
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={onReEvaluate}
              disabled={isEvaluating}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-50 text-sky-300 border border-sky-500/40 rounded-lg text-xs font-bold transition-all cursor-pointer"
            >
              {isEvaluating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{isEvaluating ? 'Avaliando...' : 'Reavaliar'}</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-[#1a334b] rounded-lg text-gray-400 hover:text-gray-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Main Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#070f17] select-text">
          {/* 5-Stage Live Stepper */}
          {steps.length > 0 && (
            <div className="p-3.5 bg-[#0d1c2b] border border-[#1a334c] rounded-xl space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-gray-300 uppercase tracking-wider">
                <span>Etapas do Processamento IA</span>
                {isEvaluating && (
                  <span className="text-sky-300 font-mono text-[10px] flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Em execução...
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                {steps.map(step => (
                  <div
                    key={step.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
                      step.status === 'running'
                        ? 'bg-sky-500/10 border-sky-500/40 text-sky-200'
                        : step.status === 'passed'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        : step.status === 'failed'
                        ? 'bg-rose-500/10 border-rose-500/40 text-rose-200'
                        : 'bg-[#0a1521] border-[#162b40] text-gray-400'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {getStepIcon(step.status)}
                      <span className="font-semibold truncate">{step.name}</span>
                    </div>
                    {step.summary && (
                      <span className="text-[10px] font-mono opacity-85 truncate max-w-[175px]" title={step.summary}>
                        {step.summary}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Ollama Token Stream Preview (while generating) */}
          {isEvaluating && liveStream && (
            <div className="p-3 bg-[#091522] border border-cyan-500/35 rounded-xl space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono text-cyan-300">
                <span className="flex items-center gap-1.5 font-bold">
                  <Bot className="w-3.5 h-3.5 animate-pulse" />
                  <span>Stream ao vivo do Agente Ollama</span>
                </span>
                <span>
                  {liveStream.tokens} tokens • {liveStream.elapsedSec}s
                </span>
              </div>
              <pre className="text-[10px] font-mono text-cyan-100/80 whitespace-pre-wrap max-h-24 overflow-y-auto bg-[#050c14] p-2 rounded border border-cyan-500/20 leading-relaxed">
                {liveStream.preview}
              </pre>
            </div>
          )}

          {/* Full AI Summary & Reasoning */}
          {report?.summary && (
            <div className="p-4 bg-sky-950/35 border border-sky-500/35 rounded-xl space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-sky-300 flex items-center gap-1.5">
                  <Bot className="w-4 h-4" />
                  <span>Conclusão & Parecer do Arquiteto IA</span>
                </span>
              </div>
              <p className="text-xs text-gray-100 leading-relaxed whitespace-pre-wrap">
                {report.summary}
              </p>

              {report.reasoning && report.reasoning.length > 0 && (
                <div className="pt-2 border-t border-sky-500/20 space-y-1">
                  <div className="text-[10px] font-bold text-cyan-300 uppercase">
                    O que a IA avaliou & Por quê:
                  </div>
                  {report.reasoning.map((r, i) => (
                    <p key={i} className="text-[11px] text-gray-300 leading-snug">
                      {i + 1}. {r}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Recommended Install Order */}
          {report?.installOrder && report.installOrder.length > 0 && (
            <div className="p-3.5 bg-[#0d1c2b] border border-[#1b3650] rounded-xl space-y-2">
              <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                Ordem Recomendada de Instalação
              </h4>
              <div className="flex flex-wrap items-center gap-2">
                {report.installOrder.map((step, idx) => (
                  <React.Fragment key={`${step}-${idx}`}>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#13293f] border border-sky-500/30 rounded-lg font-mono text-xs text-gray-100">
                      <span className="text-[10px] font-bold text-amber-400">{idx + 1}.</span>
                      <span>{step}</span>
                    </span>
                    {idx < report.installOrder.length - 1 && (
                      <ArrowRight className="w-3.5 h-3.5 text-gray-500 shrink-0" />
                    )}
                  </React.Fragment>
                ))}
              </div>
            </div>
          )}

          {/* Per-Card Advisories & Technical Debt */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-gray-200 uppercase tracking-wider">
                Sugestões, Integrações & Pendências por Card ({totalAdvisories})
              </h4>
              {techDebtCount > 0 && (
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/35">
                  {techDebtCount} pendência(s) técnica(s)
                </span>
              )}
            </div>

            {groupedEntries.length === 0 ? (
              <div className="p-4 bg-[#0d1c2b] border border-[#1a334c] rounded-xl text-center space-y-1">
                {isEvaluating ? (
                  <p className="text-xs text-gray-400">
                    Coletando sugestões e avaliando os cards em tempo real... acompanhe nos logs abaixo.
                  </p>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
                    <p className="text-xs font-bold text-gray-200">Nenhuma pendência encontrada nos cards</p>
                  </>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                {groupedEntries.map(([nodeId, list]) => {
                  const node = nodeMap.get(nodeId)!;
                  return (
                    <div
                      key={nodeId}
                      className="p-3.5 bg-[#0d1c2b] border border-[#1b3650] rounded-xl space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#162d42]">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-gray-100">
                            {node.data?.name || nodeId}
                          </span>
                          <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#142b40] text-sky-300">
                            {node.data?.type}
                          </span>
                          {node.data?.namespace && (
                            <span className="text-[10px] font-mono text-gray-400">
                              ns: {node.data.namespace}
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() => {
                            onClose();
                            onSelectCard(nodeId);
                          }}
                          className="flex items-center gap-1 text-[10px] font-semibold text-sky-300 hover:text-sky-200 bg-sky-500/10 hover:bg-sky-500/20 px-2 py-0.5 rounded border border-sky-500/30 transition-colors cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Abrir Card</span>
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {list.map((adv, idx) => (
                          <div
                            key={idx}
                            className={`p-2.5 rounded-lg border text-xs space-y-1 ${
                              adv.severity === 'error'
                                ? 'bg-rose-950/40 border-rose-500/40'
                                : adv.kind === 'tech-debt' || adv.severity === 'warn'
                                ? 'bg-amber-950/35 border-amber-500/35'
                                : 'bg-[#091522] border-[#19324a]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-gray-100 flex items-center gap-1.5">
                                {adv.kind === 'tech-debt' ? (
                                  <Wrench className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                ) : adv.severity === 'error' ? (
                                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                )}
                                <span>{adv.title}</span>
                              </span>
                              <span
                                className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                  adv.source === 'ollama'
                                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                                    : adv.kind === 'tech-debt'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-sky-500/15 text-sky-300'
                                }`}
                              >
                                {adv.source === 'ollama'
                                  ? 'Ollama IA'
                                  : adv.kind === 'tech-debt'
                                  ? 'Pendência Técnica'
                                  : adv.kind === 'integration'
                                  ? 'Integração'
                                  : 'Recomendação'}
                              </span>
                            </div>
                            <p className="text-[11px] text-gray-300 leading-relaxed">{adv.detail}</p>
                            {adv.action && onApplyAdvisoryAction && (
                              <div className="pt-1">
                                <button
                                  onClick={() => onApplyAdvisoryAction(nodeId, adv.action!)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-md text-[10px] font-bold transition-all cursor-pointer"
                                >
                                  <span>{adv.action.label}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Always-Visible Real-Time Execution Log Box */}
        <div className="h-44 bg-[#040a10] border-t border-[#1b344d] flex flex-col shrink-0">
          <div className="px-4 py-1.5 bg-[#09141f] border-b border-[#162b40] flex items-center justify-between text-[10px] text-gray-400">
            <span className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-sky-300">
              <Terminal className="w-3.5 h-3.5" />
              <span>Logs da Avaliação IA em Tempo Real ({logs.length})</span>
              {isEvaluating && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />}
            </span>
            <button
              onClick={handleCopyLogs}
              disabled={logs.length === 0}
              className="flex items-center gap-1 px-2 py-0.5 bg-[#122536] hover:bg-[#1a354d] disabled:opacity-40 text-gray-200 rounded border border-[#22425f] cursor-pointer"
            >
              {copiedLogs ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copiedLogs ? 'Copiado' : 'Copiar Logs'}</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 font-mono text-[11px] space-y-1 select-text">
            {logs.length === 0 ? (
              <span className="text-gray-600">Clique em Reavaliar para iniciar o streaming de logs da IA...</span>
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

        {/* Footer */}
        <div className="px-6 py-3 bg-[#0d1a27] border-t border-[#1b3247] flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {(() => {
              const actionableCount = Object.values(advisoriesByNode).reduce(
                (acc, list) => acc + (list || []).filter(a => Boolean(a.action)).length,
                0
              );
              if (actionableCount === 0 || !onResolveAllAdvisories) return null;
              return (
                <button
                  onClick={onResolveAllAdvisories}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/50 rounded-lg text-xs font-bold transition-all cursor-pointer shadow-lg shadow-emerald-950/40"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                  <span>⚡ Resolver Todas as Pendências ({actionableCount})</span>
                </button>
              );
            })()}
            <button
              onClick={() => {
                onClose();
                onOpenPlanPipeline();
              }}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-lg text-xs font-bold transition-all cursor-pointer"
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Abrir Plan & Pipeline IA</span>
            </button>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-gray-700 hover:bg-gray-600 text-white rounded-lg font-semibold text-xs transition-colors cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
