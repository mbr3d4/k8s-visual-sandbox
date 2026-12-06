import React from 'react';
import { Bot, Loader2, Sparkles, Link2, Wrench, AlertTriangle } from 'lucide-react';
import { CardAdvisory, CardAdvisoryAction } from '../../types';
import { ConnectionSuggestion } from '../../engine/autoConnector';

interface SuggestionsTabProps {
  nodeId: string;
  suggestions: ConnectionSuggestion[];
  advisories: CardAdvisory[];
  isEvaluatingAi: boolean;
  onRunAiAdvisor?: (nodeId: string) => void;
  onApplySuggestion: (suggestion: ConnectionSuggestion) => void;
  onApplyAdvisoryAction?: (nodeId: string, action: CardAdvisoryAction) => void;
  onResolveAllCardAdvisories?: (nodeId: string) => void;
}

export const SuggestionsTab: React.FC<SuggestionsTabProps> = ({
  nodeId,
  suggestions,
  advisories,
  isEvaluatingAi,
  onRunAiAdvisor,
  onApplySuggestion,
  onApplyAdvisoryAction,
  onResolveAllCardAdvisories
}) => {
  const cardActionCount = advisories.filter(a => Boolean(a.action)).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-gray-400">Integrações, pendências e ajustes IA:</span>
        {onRunAiAdvisor && (
          <button
            onClick={() => onRunAiAdvisor(nodeId)}
            disabled={isEvaluatingAi}
            className="flex items-center gap-1 px-2 py-1 bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-50 text-sky-300 border border-sky-500/40 rounded text-[10px] font-bold transition-all cursor-pointer"
          >
            {isEvaluatingAi ? <Loader2 className="w-3 h-3 animate-spin" /> : <Bot className="w-3 h-3" />}
            <span>{isEvaluatingAi ? 'Analisando...' : 'Avaliar c/ IA'}</span>
          </button>
        )}
      </div>

      {suggestions.length > 0 && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Sugestões de Conexão ({suggestions.length})</span>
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

      {advisories.length > 0 && (
        <div className="space-y-2">
          {cardActionCount >= 1 && onResolveAllCardAdvisories && (
            <button
              onClick={() => onResolveAllCardAdvisories(nodeId)}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/50 rounded-lg text-[11px] font-bold transition-all cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
              <span>⚡ Resolver Pendências deste Card ({cardActionCount})</span>
            </button>
          )}
          {advisories.map((adv, idx) => (
            <div
              key={idx}
              className={`p-3 rounded-xl border text-[11px] space-y-1.5 ${
                adv.severity === 'error'
                  ? 'bg-rose-950/40 border-rose-500/40'
                  : adv.kind === 'tech-debt' || adv.severity === 'warn'
                  ? 'bg-amber-950/35 border-amber-500/35'
                  : 'bg-sky-950/35 border-sky-500/30'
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
                  {adv.source === 'ollama' ? 'Ollama IA' : adv.kind === 'tech-debt' ? 'Pendência' : 'Integração'}
                </span>
              </div>
              <p className="text-gray-300 leading-relaxed">{adv.detail}</p>
              {adv.action && onApplyAdvisoryAction && (
                <button
                  onClick={() => onApplyAdvisoryAction(nodeId, adv.action!)}
                  className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-lg font-bold text-[10px] transition-all cursor-pointer"
                >
                  <span>{adv.action.label}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {suggestions.length === 0 && advisories.length === 0 && (
        <div className="p-5 bg-[#0b1622] border border-[#193047] rounded-xl text-center space-y-2 text-gray-400">
          <Sparkles className="w-6 h-6 text-emerald-400 mx-auto" />
          <p className="text-xs font-semibold text-gray-200">Nenhuma pendência neste card</p>
          <p className="text-[11px]">
            Clique em <b>Avaliar c/ IA</b> acima para uma revisão detalhada pelo Ollama.
          </p>
        </div>
      )}
    </div>
  );
};
