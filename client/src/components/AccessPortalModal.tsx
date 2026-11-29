import React, { useState, useMemo } from 'react';
import {
  X,
  Globe,
  ExternalLink,
  Copy,
  Check,
  KeyRound,
  Eye,
  EyeOff,
  RefreshCw,
  Search,
  Plug,
  Square,
  Terminal,
  Server,
  ShieldCheck,
  Loader2,
  FileText
} from 'lucide-react';
import { ClusterEndpoint } from '../types';

interface AccessPortalModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeCluster: string | null;
  nodeIp: string | null;
  endpoints: ClusterEndpoint[];
  isLoading: boolean;
  focusServiceId?: string | null;
  onRefresh: () => void;
}

export const AccessPortalModal: React.FC<AccessPortalModalProps> = ({
  isOpen,
  onClose,
  activeCluster,
  nodeIp,
  endpoints,
  isLoading,
  focusServiceId,
  onRefresh
}) => {
  const [search, setSearch] = useState('');
  const [revealedPass, setRevealedPass] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [pfBusyKey, setPfBusyKey] = useState<string | null>(null);
  const [pfError, setPfError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? endpoints.filter(
          e =>
            e.displayTitle.toLowerCase().includes(q) ||
            e.name.toLowerCase().includes(q) ||
            e.namespace.toLowerCase().includes(q) ||
            e.category.toLowerCase().includes(q) ||
            (e.url || '').toLowerCase().includes(q)
        )
      : endpoints;

    if (!focusServiceId) return list;
    return [...list].sort((a, b) => (a.id === focusServiceId ? -1 : b.id === focusServiceId ? 1 : 0));
  }, [endpoints, search, focusServiceId]);

  if (!isOpen) return null;

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(prev => (prev === key ? null : prev)), 1600);
  };

  const handleCopyAllMarkdown = () => {
    const lines: string[] = [
      `# Acessos & Credenciais — Cluster \`${activeCluster || 'N/A'}\` (Node IP: ${nodeIp || 'N/A'})`,
      ''
    ];
    endpoints.forEach(ep => {
      lines.push(`## ${ep.displayTitle} (\`${ep.namespace}/${ep.name}\`)`);
      if (ep.url) lines.push(`- **URL:** ${ep.url}`);
      lines.push(`- **DNS Interno:** \`${ep.internalDns}\``);
      ep.credentials.forEach(c => {
        if (c.username || c.password) {
          lines.push(`- **${c.label}:** usuário \`${c.username || '-'}\` | senha \`${c.password || '-'}\`${c.note ? ` (${c.note})` : ''}`);
        } else if (c.note) {
          lines.push(`- **${c.label}:** ${c.note}`);
        }
      });
      if (ep.extraLinks.length > 0) {
        ep.extraLinks.forEach(l => lines.push(`- **${l.label}:** ${l.url}`));
      }
      lines.push(`- **Port-Forward:** \`${ep.portForwardCmd}\``);
      lines.push('');
    });
    copyText('all-md', lines.join('\n'));
  };

  const togglePortForward = async (ep: ClusterEndpoint) => {
    if (!activeCluster) return;
    setPfError(null);
    setPfBusyKey(ep.portForwardKey);
    try {
      if (ep.portForwardActive) {
        await fetch(`/api/clusters/${encodeURIComponent(activeCluster)}/port-forward`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: ep.portForwardKey })
        });
      } else {
        const res = await fetch(`/api/clusters/${encodeURIComponent(activeCluster)}/port-forward`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            namespace: ep.namespace,
            service: ep.name,
            targetPort: ep.port,
            localPort: ep.portForwardLocalPort
          })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `HTTP ${res.status}`);
        }
      }
      onRefresh();
    } catch (err: any) {
      setPfError(`Falha no port-forward de ${ep.name}: ${err.message}`);
    } finally {
      setPfBusyKey(null);
    }
  };

  const onlineCount = endpoints.filter(e => e.reachable === true).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[88vh] bg-[#091420] border border-cyan-500/35 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-[#0d1c2b] border-b border-[#1b3550] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-cyan-500/15 border border-cyan-500/35 rounded-xl text-cyan-400 shrink-0">
              <Globe className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-gray-100 flex items-center gap-2 flex-wrap">
                <span>Central de Acessos, URLs & Credenciais</span>
                {activeCluster && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                    cluster: {activeCluster}
                  </span>
                )}
                {onlineCount > 0 && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {onlineCount} online
                  </span>
                )}
              </h2>
              <p className="text-xs text-gray-400 truncate">
                Links diretos dos serviços implantados no cluster{nodeIp ? ` (Kind Node IP: ${nodeIp})` : ''}, logins, webhooks e túneis localhost.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleCopyAllMarkdown}
              disabled={endpoints.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#12263a] hover:bg-[#193450] disabled:opacity-40 text-gray-200 border border-[#244566] rounded-lg text-xs font-semibold transition-all cursor-pointer"
              title="Copiar resumo de todas as URLs e senhas em Markdown"
            >
              {copiedKey === 'all-md' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <FileText className="w-3.5 h-3.5 text-cyan-400" />}
              <span>{copiedKey === 'all-md' ? 'Copiado!' : 'Copiar Resumo'}</span>
            </button>
            <button
              onClick={onRefresh}
              disabled={isLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/35 rounded-lg text-xs font-semibold transition-all cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            <button
              onClick={onClose}
              className="p-1.5 hover:bg-[#193047] rounded-lg text-gray-400 hover:text-gray-100 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div className="px-5 py-2.5 bg-[#0b1724] border-b border-[#162b40] flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filtrar serviço, namespace, categoria ou porta..."
              className="w-full pl-8 pr-3 py-1.5 bg-[#07111b] border border-[#1c3550] focus:border-cyan-500/60 rounded-lg text-xs text-gray-100 outline-none"
            />
          </div>
          <div className="text-[11px] text-gray-400 font-mono">
            {filtered.length} de {endpoints.length} serviço(s)
          </div>
        </div>

        {pfError && (
          <div className="mx-5 mt-3 px-3 py-2 bg-rose-950/50 border border-rose-500/40 rounded-lg text-xs text-rose-200 flex items-center justify-between">
            <span>{pfError}</span>
            <button onClick={() => setPfError(null)} className="text-rose-400 hover:text-rose-200 cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Services Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          {!activeCluster ? (
            <div className="text-center py-14 text-gray-400 text-sm">
              Selecione ou crie um cluster Kind para visualizar os links e credenciais.
            </div>
          ) : isLoading && endpoints.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-gray-400">
              <Loader2 className="w-7 h-7 text-cyan-400 animate-spin" />
              <span className="text-xs font-mono">Descobrindo serviços, portas NodePort e credenciais em kind-{activeCluster}...</span>
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-14 text-gray-400 text-sm">
              Nenhum serviço implantado encontrado neste filtro. Faça o deploy de uma stack para ver os acessos aqui.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filtered.map(ep => {
                const isFocused = focusServiceId === ep.id;
                const isPfBusy = pfBusyKey === ep.portForwardKey;
                return (
                  <div
                    key={ep.id}
                    className={`bg-[#0d1c2b] rounded-xl border p-4 flex flex-col gap-3 transition-all ${
                      isFocused
                        ? 'border-cyan-400/80 ring-2 ring-cyan-500/25'
                        : 'border-[#1b3550] hover:border-cyan-500/40'
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-sm text-gray-100">{ep.displayTitle}</span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#142a40] text-cyan-300 border border-cyan-500/25">
                            {ep.namespace}/{ep.name}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-gray-300">
                            {ep.category}
                          </span>
                        </div>
                        {ep.image && (
                          <div className="text-[10px] font-mono text-gray-500 mt-0.5 truncate" title={ep.image}>
                            {ep.image}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {ep.reachable === true ? (
                          <span className="flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            ONLINE
                          </span>
                        ) : ep.reachable === false ? (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35">
                            INICIANDO
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-700/60 text-gray-300 border border-slate-600/50">
                            {ep.serviceType}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Primary Clickable URL */}
                    {ep.url ? (
                      <div className="p-2.5 bg-[#07111b] border border-emerald-500/30 rounded-lg flex items-center justify-between gap-2">
                        <a
                          href={ep.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-mono text-emerald-300 hover:text-emerald-200 underline underline-offset-2 truncate flex items-center gap-1.5"
                          title={`Abrir ${ep.url} em nova aba`}
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{ep.url}</span>
                        </a>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => copyText(`url-${ep.id}`, ep.url!)}
                            className="p-1.5 hover:bg-[#142a40] rounded text-gray-400 hover:text-gray-100 cursor-pointer"
                            title="Copiar URL"
                          >
                            {copiedKey === `url-${ep.id}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <a
                            href={ep.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold rounded-md flex items-center gap-1 transition-all"
                          >
                            <span>Abrir</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="p-2.5 bg-[#07111b] border border-[#19324b] rounded-lg flex items-center justify-between gap-2 text-xs text-gray-400">
                        <span className="flex items-center gap-1.5 font-mono truncate">
                          <Server className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                          <span className="truncate">{ep.internalDns}</span>
                        </span>
                        <button
                          onClick={() => copyText(`dns-${ep.id}`, ep.internalDns)}
                          className="px-2 py-1 bg-[#13283d] hover:bg-[#1a3552] rounded text-[10px] text-gray-200 flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          {copiedKey === `dns-${ep.id}` ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                          <span>DNS</span>
                        </button>
                      </div>
                    )}

                    {/* Credentials Section */}
                    {ep.credentials.length > 0 && (
                      <div className="space-y-1.5">
                        {ep.credentials.map((cred, idx) => {
                          const pKey = `${ep.id}-cred-${idx}`;
                          const isShown = Boolean(revealedPass[pKey]);
                          return (
                            <div
                              key={idx}
                              className="p-2.5 bg-[#0a1623] border border-[#19334d] rounded-lg space-y-1.5 text-xs"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1">
                                  <KeyRound className="w-3 h-3" />
                                  <span>{cred.label}</span>
                                </span>
                                {cred.note && !cred.username && !cred.password && (
                                  <span className="text-[10px] text-emerald-300/90 flex items-center gap-1">
                                    <ShieldCheck className="w-3 h-3" />
                                    <span>Livre</span>
                                  </span>
                                )}
                              </div>

                              {(cred.username || cred.password) && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {cred.username && (
                                    <div className="flex items-center justify-between bg-[#071019] px-2 py-1 rounded border border-[#152a3f] font-mono text-[11px]">
                                      <span className="truncate">
                                        <span className="text-gray-500 mr-1">user:</span>
                                        <span className="text-cyan-200">{cred.username}</span>
                                      </span>
                                      <button
                                        onClick={() => copyText(`${pKey}-u`, cred.username!)}
                                        className="p-0.5 text-gray-400 hover:text-white cursor-pointer shrink-0"
                                        title="Copiar usuário"
                                      >
                                        {copiedKey === `${pKey}-u` ? (
                                          <Check className="w-3 h-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="w-3 h-3" />
                                        )}
                                      </button>
                                    </div>
                                  )}

                                  {cred.password && (
                                    <div className="flex items-center justify-between bg-[#071019] px-2 py-1 rounded border border-[#152a3f] font-mono text-[11px] gap-1">
                                      <span className="truncate">
                                        <span className="text-gray-500 mr-1">pass:</span>
                                        <span className="text-amber-200">
                                          {isShown ? cred.password : '••••••••'}
                                        </span>
                                      </span>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          onClick={() =>
                                            setRevealedPass(prev => ({ ...prev, [pKey]: !prev[pKey] }))
                                          }
                                          className="p-0.5 text-gray-400 hover:text-white cursor-pointer"
                                          title={isShown ? 'Ocultar senha' : 'Mostrar senha'}
                                        >
                                          {isShown ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                        </button>
                                        <button
                                          onClick={() => copyText(`${pKey}-p`, cred.password!)}
                                          className="p-0.5 text-gray-400 hover:text-white cursor-pointer"
                                          title="Copiar senha"
                                        >
                                          {copiedKey === `${pKey}-p` ? (
                                            <Check className="w-3 h-3 text-emerald-400" />
                                          ) : (
                                            <Copy className="w-3 h-3" />
                                          )}
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              )}

                              {cred.note && (
                                <p className="text-[10px] text-gray-400 leading-snug break-all">{cred.note}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Quick Deep Links & Webhooks */}
                    {ep.extraLinks.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {ep.extraLinks.map((lnk, idx) =>
                          lnk.copyOnly ? (
                            <button
                              key={idx}
                              onClick={() => copyText(`ext-${ep.id}-${idx}`, lnk.url)}
                              title={lnk.url}
                              className="px-2 py-1 bg-[#102234] hover:bg-[#17314a] border border-[#214261] rounded-md text-[10px] font-mono text-pink-200 flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              {copiedKey === `ext-${ep.id}-${idx}` ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3 text-pink-400" />
                              )}
                              <span>{lnk.label}</span>
                            </button>
                          ) : (
                            <a
                              key={idx}
                              href={lnk.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 bg-[#102234] hover:bg-[#17314a] border border-[#214261] rounded-md text-[10px] font-mono text-cyan-200 flex items-center gap-1 transition-colors"
                            >
                              <span>{lnk.label}</span>
                              <ExternalLink className="w-2.5 h-2.5 text-cyan-400" />
                            </a>
                          )
                        )}
                      </div>
                    )}

                    {/* Footer: Localhost Tunnel + Port-Forward Command */}
                    <div className="pt-2 mt-auto border-t border-[#183049] flex items-center justify-between gap-2 flex-wrap">
                      <button
                        onClick={() => togglePortForward(ep)}
                        disabled={isPfBusy}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-bold flex items-center gap-1.5 border transition-all cursor-pointer ${
                          ep.portForwardActive
                            ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/40'
                            : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border-sky-500/35'
                        }`}
                        title={
                          ep.portForwardActive
                            ? 'Encerrar túnel kubectl port-forward'
                            : `Criar túnel automático em localhost:${ep.portForwardLocalPort}`
                        }
                      >
                        {isPfBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : ep.portForwardActive ? (
                          <Square className="w-3 h-3" />
                        ) : (
                          <Plug className="w-3 h-3" />
                        )}
                        <span>
                          {ep.portForwardActive
                            ? `Parar localhost:${ep.portForwardLocalPort}`
                            : `Túnel localhost:${ep.portForwardLocalPort}`}
                        </span>
                      </button>

                      <button
                        onClick={() => copyText(`pf-${ep.id}`, ep.portForwardCmd)}
                        className="px-2 py-1 bg-[#07111b] hover:bg-[#12263a] border border-[#1a334d] rounded-md text-[10px] font-mono text-gray-400 hover:text-gray-200 flex items-center gap-1 cursor-pointer"
                        title={ep.portForwardCmd}
                      >
                        {copiedKey === `pf-${ep.id}` ? (
                          <Check className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Terminal className="w-3 h-3" />
                        )}
                        <span>Copiar port-forward</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
