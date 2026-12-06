import React from 'react';
import { RefreshCw, Check, Copy, Loader2, Bot, Search } from 'lucide-react';

interface DescribeAnalysisResult {
  status: 'healthy' | 'ok' | 'warning' | 'error';
  summary: string;
  findings: { severity: string; title: string; detail: string }[];
  source?: string;
}

interface DescribeTabProps {
  namespace: string;
  name: string;
  isLoadingDescribe: boolean;
  describeState: {
    exists: boolean;
    kind?: string;
    describe: string;
    reason?: string;
  } | null;
  copiedDescribe: boolean;
  isAnalyzingDescribe: boolean;
  describeAnalysis: DescribeAnalysisResult | null;
  onRefresh: () => void;
  onCopy: () => void;
  onAnalyzeWithAi: () => void;
}

export const DescribeTab: React.FC<DescribeTabProps> = ({
  namespace,
  name,
  isLoadingDescribe,
  describeState,
  copiedDescribe,
  isAnalyzingDescribe,
  describeAnalysis,
  onRefresh,
  onCopy,
  onAnalyzeWithAi
}) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-2 text-[11px] text-gray-400">
      <span>
        Describe ({namespace}/{name}):
      </span>
      <div className="flex items-center gap-1.5">
        <button
          onClick={onRefresh}
          disabled={isLoadingDescribe}
          className="flex items-center gap-1 px-2 py-1 bg-violet-500/20 hover:bg-violet-500/30 disabled:opacity-50 text-violet-300 border border-violet-500/40 rounded text-[11px] font-semibold cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isLoadingDescribe ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </button>
        {describeState?.exists && describeState.describe && (
          <button
            onClick={onCopy}
            className="flex items-center gap-1 px-2 py-1 bg-[#152a3d] hover:bg-[#1d3953] text-gray-200 border border-[#234563] rounded text-[11px] cursor-pointer"
          >
            {copiedDescribe ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3 text-amber-400" />}
            <span>{copiedDescribe ? 'Copiado!' : 'Copiar'}</span>
          </button>
        )}
      </div>
    </div>

    {isLoadingDescribe ? (
      <div className="p-6 bg-[#070e14] border border-[#172d3e] rounded-xl flex items-center justify-center gap-2 text-violet-300 text-xs">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Executando kubectl describe no cluster...</span>
      </div>
    ) : describeState?.exists ? (
      <div className="space-y-2.5">
        <button
          onClick={onAnalyzeWithAi}
          disabled={isAnalyzingDescribe}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-violet-500/20 hover:bg-violet-500/30 disabled:opacity-50 text-violet-200 border border-violet-400/40 rounded-lg font-bold text-[11px] transition-all cursor-pointer"
        >
          {isAnalyzingDescribe ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bot className="w-3.5 h-3.5" />}
          <span>{isAnalyzingDescribe ? 'Analisando describe com IA...' : '🤖 Avaliar Describe c/ IA (sob demanda)'}</span>
        </button>

        {describeAnalysis && (
          <div
            className={`p-3 rounded-xl border text-[11px] space-y-1.5 ${
              describeAnalysis.status === 'error'
                ? 'bg-rose-950/40 border-rose-500/50 text-rose-100'
                : describeAnalysis.status === 'warning'
                ? 'bg-amber-950/35 border-amber-500/50 text-amber-100'
                : 'bg-emerald-950/35 border-emerald-500/50 text-emerald-100'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">
                {describeAnalysis.status === 'error'
                  ? '✗ Problemas encontrados no Describe'
                  : describeAnalysis.status === 'warning'
                  ? '⚠ Atenção no Describe'
                  : '✓ Parecer IA do Describe'}
              </span>
              {describeAnalysis.source && (
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-black/30">
                  {describeAnalysis.source === 'ollama' ? 'Ollama IA' : 'Motor'}
                </span>
              )}
            </div>
            <p className="leading-relaxed">{describeAnalysis.summary}</p>
            {describeAnalysis.findings.length > 0 && (
              <div className="pt-1 space-y-1">
                {describeAnalysis.findings.map((f, i) => (
                  <p key={i} className="text-[10px] opacity-90">
                    • <b>{f.title}:</b> {f.detail}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <pre className="p-3 bg-[#050b11] border border-violet-500/30 rounded-xl font-mono text-[11px] text-violet-200 leading-relaxed max-h-[360px] overflow-auto select-text whitespace-pre-wrap">
          {describeState.describe}
        </pre>
      </div>
    ) : (
      <div className="p-5 bg-[#0b1622] border border-amber-500/30 rounded-xl text-center space-y-2 text-gray-300">
        <Search className="w-6 h-6 text-amber-400 mx-auto" />
        <p className="text-xs font-bold text-amber-200">Recurso ainda não existe no cluster</p>
        <p className="text-[11px] text-gray-400 leading-relaxed">
          {describeState?.reason || 'Aplique o recurso no cluster primeiro para inspecionar o kubectl describe.'}
        </p>
      </div>
    )}
  </div>
);
