import React from 'react';
import { RefreshCw, Check, Copy, Loader2, Bot, Terminal, Search } from 'lucide-react';

interface LogAnalysisResult {
  status: 'healthy' | 'ok' | 'warning' | 'error';
  summary: string;
  findings: { severity: string; title: string; detail: string }[];
  source?: string;
}

interface LogsTabProps {
  namespace: string;
  name: string;
  isLoadingLogs: boolean;
  logsState: {
    exists: boolean;
    resourceExists?: boolean;
    resourceKind?: string;
    logs: string;
    reason?: string;
  } | null;
  copiedLogs: boolean;
  isAnalyzingLogs: boolean;
  logAnalysis: LogAnalysisResult | null;
  onRefresh: () => void;
  onCopy: () => void;
  onAnalyzeWithAi: () => void;
  onSwitchToDescribe: () => void;
}

export const LogsTab: React.FC<LogsTabProps> = ({
  namespace,
  name,
  isLoadingLogs,
  logsState,
  copiedLogs,
  isAnalyzingLogs,
  logAnalysis,
  onRefresh,
  onCopy,
  onAnalyzeWithAi,
  onSwitchToDescribe
}) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-2 text-[11px] text-gray-400">
      <span>
        Logs em tempo real ({namespace}/{name}):
      </span>
      <div className="flex items-center gap-1.5">
        <button
          onClick={onRefresh}
          disabled={isLoadingLogs}
          className="flex items-center gap-1 px-2 py-1 bg-cyan-500/20 hover:bg-cyan-500/30 disabled:opacity-50 text-cyan-300 border border-cyan-500/40 rounded text-[11px] font-semibold cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isLoadingLogs ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </button>
        {logsState?.exists && logsState.logs && (
          <button
            onClick={onCopy}
            className="flex items-center gap-1 px-2 py-1 bg-[#152a3d] hover:bg-[#1d3953] text-gray-200 border border-[#234563] rounded text-[11px] cursor-pointer"
          >
            {copiedLogs ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-amber-400" />}
            <span>{copiedLogs ? 'Copiado!' : 'Copiar'}</span>
          </button>
        )}
      </div>
    </div>

    {isLoadingLogs ? (
      <div className="p-6 bg-[#070e14] border border-[#172d3e] rounded-xl flex items-center justify-center gap-2 text-cyan-300 text-xs">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Consultando logs no cluster...</span>
      </div>
    ) : logsState?.exists ? (
      <div className="space-y-2.5">
        <button
          onClick={onAnalyzeWithAi}
          disabled={isAnalyzingLogs}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-50 text-sky-200 border border-sky-400/40 rounded-lg font-bold text-[11px] transition-all cursor-pointer"
        >
          {isAnalyzingLogs ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
          <span>{isAnalyzingLogs ? 'Analisando logs com IA...' : '🤖 Avaliar Logs c/ IA (sob demanda)'}</span>
        </button>

        {logAnalysis && (
          <div
            className={`p-3 rounded-xl border text-[11px] space-y-1.5 ${
              logAnalysis.status === 'error'
                ? 'bg-rose-950/40 border-rose-500/50 text-rose-100'
                : logAnalysis.status === 'warning'
                ? 'bg-amber-950/35 border-amber-500/50 text-amber-100'
                : 'bg-emerald-950/35 border-emerald-500/50 text-emerald-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">
                {logAnalysis.status === 'error'
                  ? '✗ Problemas encontrados nos logs'
                  : logAnalysis.status === 'warning'
                  ? '⚠ Atenção nos logs'
                  : '✓ Parecer IA dos Logs'}
              </span>
              {logAnalysis.source && (
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-black/30">
                  {logAnalysis.source === 'ollama' ? 'Ollama IA' : 'Motor'}
                </span>
              )}
            </div>
            <p className="leading-relaxed">{logAnalysis.summary}</p>
            {logAnalysis.findings.length > 0 && (
              <div className="pt-1 space-y-1">
                {logAnalysis.findings.map((f, i) => (
                  <p key={i} className="text-[10px] opacity-90">
                    • <b>{f.title}:</b> {f.detail}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <pre className="p-3 bg-[#050b11] border border-cyan-500/30 rounded-xl font-mono text-[11px] text-emerald-300 leading-relaxed max-h-[360px] overflow-auto select-text whitespace-pre-wrap">
          {logsState.logs}
        </pre>
      </div>
    ) : (
      <div className="p-5 bg-[#0b1622] border border-amber-500/30 rounded-xl text-center space-y-2 text-gray-300">
        <Terminal className="w-6 h-6 text-amber-400 mx-auto" />
        <p className="text-xs font-bold text-amber-200">
          {logsState?.resourceExists
            ? `Recurso ativo (${logsState.resourceKind}) — sem logs de container`
            : 'Logs não disponíveis no cluster'}
        </p>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {logsState?.reason ||
            'Os logs não existem pois este recurso ainda não foi aplicado no cluster.'}
        </p>
        {logsState?.resourceExists && (
          <button
            onClick={onSwitchToDescribe}
            className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-400/40 rounded-lg text-[11px] font-bold cursor-pointer"
          >
            <Search className="w-3 h-3" />
            <span>Abrir aba Describe</span>
          </button>
        )}
      </div>
    )}
  </div>
);
