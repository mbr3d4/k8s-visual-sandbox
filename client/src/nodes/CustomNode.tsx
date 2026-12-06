import React, { memo } from 'react';
import { Handle, Position, NodeProps } from 'reactflow';
import {
  Server,
  Cpu,
  FileText,
  Key,
  Globe,
  Layers,
  Share2,
  Sliders,
  Box,
  HardDrive,
  Bell,
  Activity,
  FileCode,
  MessageSquare,
  Database,
  Webhook,
  Radio,
  FolderTree,
  GitBranch,
  Inbox,
  Shield,
  UserCheck,
  Sparkles,
  ExternalLink,
  KeyRound
} from 'lucide-react';

const getNodeIcon = (nodeType: string, data: any): React.ReactNode => {
  if (nodeType === 'deployment') {
    const nameLower = (data.name || '').toLowerCase();
    if (data.appKind === 'rocketchat' || nameLower.includes('rocketchat') || nameLower.includes('rocket-chat')) {
      return <MessageSquare className="w-4 h-4 text-rose-400" />;
    }
    if (data.appKind === 'mongodb' || nameLower.includes('mongo')) {
      return <Database className="w-4 h-4 text-emerald-400" />;
    }
    if (nameLower.includes('rabbit')) {
      return <Radio className="w-4 h-4 text-orange-400" />;
    }
  }

  const iconMap: Record<string, React.ReactNode> = {
    'control-plane': <Cpu className="w-4 h-4 text-cyan-400" />,
    'worker-nodes': <Server className="w-4 h-4 text-emerald-400" />,
    'configmap': <FileText className="w-4 h-4 text-amber-400" />,
    'secret': <Key className="w-4 h-4 text-rose-400" />,
    'service': <Share2 className="w-4 h-4 text-sky-400" />,
    'headless-service': <Share2 className="w-4 h-4 text-indigo-400" />,
    'deployment': <Layers className="w-4 h-4 text-purple-400" />,
    'pod': <Box className="w-4 h-4 text-blue-400" />,
    'ingress': <Globe className="w-4 h-4 text-emerald-400" />,
    'gateway': <Globe className="w-4 h-4 text-cyan-400" />,
    'httproute': <GitBranch className="w-4 h-4 text-teal-400" />,
    'test-pod': <Activity className="w-4 h-4 text-lime-400" />,
    'endpoints': <Sliders className="w-4 h-4 text-teal-400" />,
    'pvc': <HardDrive className="w-4 h-4 text-yellow-400" />,
    'prometheusrule': <Bell className="w-4 h-4 text-rose-400" />,
    'recordingrule': <Activity className="w-4 h-4 text-amber-400" />,
    'rocketchat-webhook': <Webhook className="w-4 h-4 text-rose-400" />,
    'rabbitmq-broker': <Radio className="w-4 h-4 text-orange-400" />,
    'rabbitmq-vhost': <FolderTree className="w-4 h-4 text-amber-400" />,
    'rabbitmq-exchange': <GitBranch className="w-4 h-4 text-orange-300" />,
    'rabbitmq-queue': <Inbox className="w-4 h-4 text-cyan-400" />,
    'rabbitmq-policy': <Shield className="w-4 h-4 text-rose-400" />,
    'rabbitmq-user': <UserCheck className="w-4 h-4 text-emerald-400" />
  };

  return iconMap[nodeType] || <Box className="w-4 h-4 text-cyan-400" />;
};

const getAccentBorder = (nodeType: string, selected: boolean, isBroken: boolean): string => {
  if (isBroken) return 'border-rose-500 shadow-rose-900/70 ring-2 ring-rose-500/40 animate-pulse';
  if (selected) return 'border-sky-400 shadow-sky-900/50 scale-[1.02]';
  if (nodeType === 'test-pod') return 'border-lime-500/50 hover:border-lime-400/90';
  if (nodeType === 'gateway' || nodeType === 'httproute') return 'border-cyan-500/50 hover:border-cyan-400/90';
  if (nodeType.startsWith('rabbitmq-')) return 'border-orange-500/40 hover:border-orange-400/80';
  if (nodeType === 'rocketchat-webhook') return 'border-rose-500/40 hover:border-rose-400/80';
  return 'border-[#1e3a4b] hover:border-[#2e5770]';
};

export const CustomNode = memo(({ id, data, selected }: NodeProps) => {
  const nodeType = data.type || 'deployment';
  const isBroken = data.clusterHealth === 'error';
  const icon = getNodeIcon(nodeType, data);
  const borderClass = getAccentBorder(nodeType, !!selected, isBroken);

  const portsDisplay =
    Array.isArray(data.extraPorts) && data.extraPorts.length > 0
      ? data.extraPorts.map((p: any) => p.port).join(', ')
      : data.port;

  return (
    <div
      className={`min-w-[228px] max-w-[288px] ${isBroken ? 'bg-[#1d0b12]' : 'bg-[#0c1e28]'} border-2 rounded-xl text-xs text-gray-200 shadow-2xl transition-all duration-200 ${borderClass}`}
    >
      {isBroken && (
        <div className="px-2.5 py-1 bg-rose-600/30 border-b border-rose-500/50 rounded-t-[10px] text-[10px] font-bold text-rose-200 flex items-center gap-1.5">
          <span>🔴 QUEBRADO NO CLUSTER</span>
        </div>
      )}
      {/* Top Connection Handles */}
      <div className="flex justify-around items-center px-4 -mt-2">
        <div className="relative group">
          <Handle
            type="target"
            position={Position.Top}
            id="config-in"
            className="!bg-amber-400 !border-gray-900"
            style={{ left: '25%' }}
          />
          <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[9px] text-amber-400 opacity-0 group-hover:opacity-100 transition-opacity">
            Config
          </span>
        </div>

        <div className="relative group">
          <Handle
            type="target"
            position={Position.Top}
            id="network-in"
            className="!bg-purple-400 !border-gray-900"
            style={{ left: '75%' }}
          />
          <span className="absolute -top-4 left-1/2 -translate-x-1/2 text-[9px] text-purple-400 opacity-0 group-hover:opacity-100 transition-opacity">
            Network
          </span>
        </div>
      </div>

      {/* Header */}
      <div className="p-3 border-b border-[#162e3d] flex items-center justify-between gap-2 bg-[#0e2430]/60 rounded-t-xl">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 bg-[#143242] rounded-lg border border-[#1e445a] shrink-0">
            {icon}
          </div>
          <div className="min-w-0">
            <h4 className="font-semibold text-gray-100 text-sm leading-tight tracking-wide truncate" title={data.name || data.label}>
              {data.name || data.label || 'Component'}
            </h4>
            <div className="flex items-center gap-1.5">
              <span className={`text-[10px] font-mono uppercase tracking-wider ${
                nodeType.startsWith('rabbitmq-')
                  ? 'text-orange-400'
                  : nodeType === 'rocketchat-webhook'
                  ? 'text-rose-400'
                  : 'text-sky-400'
              }`}>
                {data.category || 'KUBERNETES'}
              </span>
              {data.clusterStatus && (
                <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">
                  {data.clusterStatus}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {(data.suggestionCount || 0) > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                data.onViewSuggestions?.(id);
              }}
              className={`flex items-center gap-1 px-1.5 py-1 rounded-md border text-[10px] font-bold transition-all cursor-pointer ${
                data.hasCriticalAdvice
                  ? 'bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 border-rose-500/50 animate-pulse'
                  : 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 border-amber-500/50'
              }`}
              title={
                data.topAdviceTitle
                  ? `${data.suggestionCount} sugestão(ões)/ajuste(s): ${data.topAdviceTitle}`
                  : `${data.suggestionCount} sugestão(ões) de integração e recomendações IA`
              }
            >
              <Sparkles className="w-3 h-3" />
              <span>{data.suggestionCount}</span>
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              data.onViewYaml?.(id);
            }}
            className="p-1.5 bg-[#122a3a] hover:bg-amber-500/20 text-gray-400 hover:text-amber-300 rounded-md border border-[#1d3f54] hover:border-amber-500/40 transition-all cursor-pointer"
            title="Ver YAML individual deste recurso"
          >
            <FileCode className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Attributes Content */}
      <div className="p-3 space-y-1.5 font-mono text-[11px] bg-[#0a1820]/70">
        {data.namespace && (
          <div className="flex justify-between text-gray-400">
            <span>Namespace:</span>
            <span className="text-gray-200">{data.namespace}</span>
          </div>
        )}

        {data.replicas !== undefined && (
          <div className="flex justify-between text-gray-400">
            <span>Replicas:</span>
            <span className="text-emerald-400 font-bold">{data.replicas}</span>
          </div>
        )}

        {data.image && (
          <div className="flex justify-between text-gray-400 truncate">
            <span>Image:</span>
            <span className="text-gray-200 truncate ml-2 max-w-[130px]" title={data.image}>
              {data.image}
            </span>
          </div>
        )}

        {portsDisplay && !nodeType.startsWith('rabbitmq-') && (
          <div className="flex justify-between text-gray-400">
            <span>{Array.isArray(data.extraPorts) && data.extraPorts.length > 0 ? 'Ports:' : 'Port:'}</span>
            <span className="text-sky-400">{portsDisplay}</span>
          </div>
        )}

        {data.serviceType && (
          <div className="flex justify-between text-gray-400">
            <span>Type:</span>
            <span className="text-purple-300">{data.serviceType}</span>
          </div>
        )}

        {data.replicaSet && (
          <div className="flex justify-between text-gray-400">
            <span>ReplicaSet:</span>
            <span className="text-emerald-300">{data.replicaSet}</span>
          </div>
        )}

        {/* Rocket.Chat Webhook fields */}
        {nodeType === 'rocketchat-webhook' && (
          <>
            <div className="flex justify-between text-gray-400">
              <span>Channel:</span>
              <span className="text-rose-300 font-semibold">{data.channel || '#alerts'}</span>
            </div>
            <div className="flex justify-between text-gray-400 truncate">
              <span>Bot:</span>
              <span className="text-gray-200 truncate ml-2">{data.botUsername || 'Alertmanager'}</span>
            </div>
            <div className="pt-1 border-t border-[#162c3a] text-[10px] text-amber-300 truncate" title={data.webhookPath}>
              {data.webhookPath || '/hooks/alertmanager'}
            </div>
          </>
        )}

        {/* RabbitMQ Broker fields */}
        {nodeType === 'rabbitmq-broker' && (
          <>
            <div className="flex justify-between text-gray-400">
              <span>AMQP / UI:</span>
              <span className="text-orange-300">{data.amqpPort || 5672} / {data.managementPort || 15672}</span>
            </div>
            <div className="flex justify-between text-gray-400">
              <span>Default User:</span>
              <span className="text-amber-300">{data.defaultUser || 'admin'}</span>
            </div>
          </>
        )}

        {/* RabbitMQ VHosts (Multi-VHost) */}
        {nodeType === 'rabbitmq-vhost' && (() => {
          const list: any[] = Array.isArray(data.vhosts) && data.vhosts.length > 0
            ? data.vhosts
            : [{ name: data.vhostName || '/app', defaultQueueType: data.defaultQueueType || 'quorum' }];
          return (
            <div className="space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>VHosts:</span>
                <span className="text-orange-300 font-bold">{list.length} ativo(s)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {list.slice(0, 3).map((v: any, idx: number) => (
                  <span key={v.id || idx} className="text-[9px] px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-300 border border-orange-500/30 font-mono">
                    {v.name}
                  </span>
                ))}
                {list.length > 3 && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#13293d] text-gray-300">+{list.length - 3}</span>
                )}
              </div>
            </div>
          );
        })()}

        {/* RabbitMQ Exchanges (Multi-Exchange) */}
        {nodeType === 'rabbitmq-exchange' && (() => {
          const list: any[] = Array.isArray(data.exchanges) && data.exchanges.length > 0
            ? data.exchanges
            : [{ name: data.exchangeName || data.name, vhost: data.vhost || '/app', exchangeType: data.exchangeType || 'topic' }];
          const vhosts = Array.from(new Set(list.map(e => e.vhost || '/app')));
          return (
            <div className="space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>Exchanges:</span>
                <span className="text-orange-300 font-bold">{list.length} • {vhosts.length} vhost(s)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {list.slice(0, 3).map((ex: any, idx: number) => (
                  <span
                    key={ex.id || idx}
                    className="text-[9px] px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-200 border border-orange-500/30 font-mono truncate max-w-[130px]"
                    title={`${ex.vhost} • ${ex.name} (${ex.exchangeType})`}
                  >
                    {ex.name} <span className="text-amber-300 uppercase">[{ex.exchangeType}]</span>
                  </span>
                ))}
                {list.length > 3 && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#13293d] text-gray-300">+{list.length - 3}</span>
                )}
              </div>
            </div>
          );
        })()}

        {/* RabbitMQ Queues & Bindings (Multi-Queue) */}
        {nodeType === 'rabbitmq-queue' && (() => {
          const list: any[] = Array.isArray(data.queues) && data.queues.length > 0
            ? data.queues
            : [{
                name: data.queueName || data.name,
                vhost: data.vhost || '/app',
                queueType: data.queueType || 'quorum',
                bindings: data.routingKey ? [{ exchange: data.bindExchange || '', routingKey: data.routingKey }] : []
              }];
          const totalBindings = list.reduce((acc, q) => acc + (Array.isArray(q.bindings) ? q.bindings.length : 0), 0);
          return (
            <div className="space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>Filas / Links:</span>
                <span className="text-cyan-300 font-bold">{list.length} fila(s) • {totalBindings} link(s)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {list.slice(0, 3).map((q: any, idx: number) => (
                  <span
                    key={q.id || idx}
                    className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-200 border border-cyan-500/30 font-mono truncate max-w-[140px]"
                    title={`${q.vhost}/${q.name} (${q.queueType})`}
                  >
                    {q.name}
                  </span>
                ))}
                {list.length > 3 && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#13293d] text-gray-300">+{list.length - 3}</span>
                )}
              </div>
              {list[0]?.bindings?.[0]?.exchange && (
                <div className="pt-1 border-t border-[#162c3a] text-[9px] text-emerald-300 truncate font-mono">
                  ↳ {list[0].bindings[0].exchange} ➔ {list[0].bindings[0].routingKey || '#'}
                </div>
              )}
            </div>
          );
        })()}

        {/* RabbitMQ Policies (Multi-Policy) */}
        {nodeType === 'rabbitmq-policy' && (() => {
          const list: any[] = Array.isArray(data.policies) && data.policies.length > 0
            ? data.policies
            : [{ name: data.policyName || data.name, vhost: data.vhost || '/app', pattern: data.pattern || '^orders\\.', applyTo: data.applyTo || 'queues' }];
          return (
            <div className="space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>Policies:</span>
                <span className="text-rose-300 font-bold">{list.length} regra(s)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {list.slice(0, 3).map((p: any, idx: number) => (
                  <span
                    key={p.id || idx}
                    className="text-[9px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-200 border border-rose-500/30 font-mono truncate max-w-[140px]"
                    title={`${p.vhost} • ${p.pattern} (${p.applyTo})`}
                  >
                    {p.name}
                  </span>
                ))}
                {list.length > 3 && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#13293d] text-gray-300">+{list.length - 3}</span>
                )}
              </div>
            </div>
          );
        })()}

        {/* RabbitMQ Users (Multi-User: App, Monitoring, Management, Admin) */}
        {nodeType === 'rabbitmq-user' && (() => {
          const list: any[] = Array.isArray(data.users) && data.users.length > 0
            ? data.users
            : [{ username: data.username || 'app-user', role: data.tags || 'app', vhosts: [data.vhost || '/app'] }];
          return (
            <div className="space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>Usuários:</span>
                <span className="text-emerald-300 font-bold">{list.length} conta(s)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {list.slice(0, 3).map((u: any, idx: number) => (
                  <span
                    key={u.id || idx}
                    className={`text-[9px] px-1.5 py-0.5 rounded border font-mono truncate max-w-[140px] ${
                      u.role === 'monitoring'
                        ? 'bg-sky-500/15 text-sky-200 border-sky-500/30'
                        : 'bg-emerald-500/15 text-emerald-200 border-emerald-500/30'
                    }`}
                    title={`${u.username} (${u.role}) • VHosts: ${(u.vhosts || []).join(', ')}`}
                  >
                    {u.username} <span className="opacity-75">[{u.role || 'app'}]</span>
                  </span>
                ))}
                {list.length > 3 && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#13293d] text-gray-300">+{list.length - 3}</span>
                )}
              </div>
            </div>
          );
        })()}

        {data.nodeCount !== undefined && (
          <div className="flex justify-between text-gray-400">
            <span>Node Count:</span>
            <span className="text-emerald-400">{data.nodeCount}</span>
          </div>
        )}

        {data.cpu && (
          <div className="flex justify-between text-gray-400">
            <span>CPU Per Node:</span>
            <span className="text-gray-200">{data.cpu}</span>
          </div>
        )}

        {data.memory && (
          <div className="flex justify-between text-gray-400">
            <span>Memory:</span>
            <span className="text-gray-200">{data.memory}</span>
          </div>
        )}

        {data.keys && (
          <div className="flex justify-between text-gray-400">
            <span>Keys:</span>
            <span className="text-amber-400">{Object.keys(data.keys).length} entries</span>
          </div>
        )}

        {data.host && (
          <div className="flex justify-between text-gray-400 truncate">
            <span>Host:</span>
            <span className="text-emerald-300 truncate ml-2">{data.host}</span>
          </div>
        )}

        {/* Multi-Group PrometheusRule / RecordingRule Summary */}
        {(nodeType === 'prometheusrule' || nodeType === 'recordingrule') && (() => {
          const groups: any[] = Array.isArray(data.ruleGroups) && data.ruleGroups.length > 0
            ? data.ruleGroups
            : data.ruleName
            ? [{
                name: data.ruleGroup || 'default',
                rules: [{
                  alert: data.ruleName,
                  record: data.ruleName,
                  expr: data.expr,
                  severity: data.severity,
                  channel: data.channel
                }]
              }]
            : [];
          const allRules = groups.flatMap(g => g.rules || []);
          const distinctChannels = Array.from(
            new Set(
              allRules
                .map((r: any) => (r.channel || '').trim())
                .filter(Boolean)
            )
          );

          return (
            <div className="space-y-1.5">
              <div className="flex justify-between text-gray-400">
                <span>Grupos / Regras:</span>
                <span className="text-sky-300 font-bold">
                  {groups.length} grp • {allRules.length} {nodeType === 'prometheusrule' ? 'alertas' : 'records'}
                </span>
              </div>

              {allRules.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {allRules.slice(0, 3).map((r: any, idx: number) => (
                    <span
                      key={r.id || idx}
                      className={`text-[9px] px-1.5 py-0.5 rounded border truncate max-w-[115px] ${
                        nodeType === 'prometheusrule'
                          ? r.severity === 'critical'
                            ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                      }`}
                      title={r.alert || r.record}
                    >
                      {r.alert || r.record}
                    </span>
                  ))}
                  {allRules.length > 3 && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#13293d] text-gray-300 border border-[#224666]">
                      +{allRules.length - 3}
                    </span>
                  )}
                </div>
              )}

              {nodeType === 'prometheusrule' && distinctChannels.length > 0 && (
                <div className="pt-1 border-t border-[#162c3a] flex flex-wrap items-center gap-1">
                  <span className="text-[9px] text-gray-500">Canais:</span>
                  {distinctChannels.slice(0, 3).map((ch: string) => (
                    <span
                      key={ch}
                      className="text-[9px] px-1.5 py-0.2 rounded bg-pink-500/15 text-pink-300 border border-pink-500/30"
                    >
                      {ch.startsWith('#') ? ch : `#${ch}`}
                    </span>
                  ))}
                  {distinctChannels.length > 3 && (
                    <span className="text-[9px] text-gray-400">+{distinctChannels.length - 3}</span>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Live Clickable Access URL & Credentials Strip */}
        {data.accessEndpoint && (() => {
          const ep = data.accessEndpoint;
          const firstCred = (ep.credentials || []).find((c: any) => c.username || c.password);
          return (
            <div
              className="mt-1.5 pt-1.5 border-t border-[#162c3a] flex items-center justify-between gap-1.5"
              onClick={e => e.stopPropagation()}
            >
              {ep.url ? (
                <a
                  href={ep.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Abrir ${ep.displayTitle}: ${ep.url}`}
                  className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[9px] font-bold truncate max-w-[140px] transition-colors"
                >
                  {ep.reachable === true && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0 animate-pulse" />
                  )}
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{ep.url.replace(/^https?:\/\//, '')}</span>
                </a>
              ) : (
                <span
                  className="text-[9px] text-gray-400 truncate max-w-[130px]"
                  title={ep.internalDns}
                >
                  {ep.internalDns}
                </span>
              )}

              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  data.onOpenAccess?.(ep.id);
                }}
                title={
                  firstCred
                    ? `Usuário: ${firstCred.username || '-'} • Clique para ver/copiar senha e acessos`
                    : 'Abrir central de acessos, webhooks e port-forward'
                }
                className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 text-[9px] font-bold shrink-0 cursor-pointer transition-colors"
              >
                <KeyRound className="w-2.5 h-2.5" />
                <span>{firstCred?.username ? firstCred.username.slice(0, 8) : 'Acesso'}</span>
              </button>
            </div>
          );
        })()}
      </div>

      {/* Footer / Port Indicators (Interactive Triggers) */}
      <div className="px-3 py-1.5 bg-[#08151c] rounded-b-xl flex justify-between items-center text-[9px] text-gray-400 border-t border-[#142834]">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onTrigger?.('config', data);
          }}
          className="flex items-center gap-1 text-amber-400 hover:text-amber-300 hover:bg-amber-400/10 px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold"
          title="Ver configurações e variáveis injetadas"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block"></span> Config
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onTrigger?.('net', data);
          }}
          className="flex items-center gap-1 text-purple-400 hover:text-purple-300 hover:bg-purple-400/10 px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold"
          title="Ver detalhes de rede, IP, portas e endpoints"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-purple-400 inline-block"></span> Net
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onTrigger?.('scale', data);
          }}
          className="flex items-center gap-1 text-rose-400 hover:text-rose-300 hover:bg-rose-400/10 px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold"
          title="Ajustar e escalar réplicas em tempo real"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-rose-400 inline-block"></span> Scale
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            data.onTrigger?.('logs', data);
          }}
          className="flex items-center gap-1 text-orange-400 hover:text-orange-300 hover:bg-orange-400/10 px-1.5 py-0.5 rounded transition-all cursor-pointer font-bold"
          title="Ver logs em tempo real (kubectl logs)"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-orange-400 inline-block"></span> Logs
        </button>
      </div>

      {/* Bottom Connection Handles */}
      <div className="flex justify-around items-center px-4 -mb-2">
        <div className="relative group">
          <Handle
            type="source"
            position={Position.Bottom}
            id="config-out"
            className="!bg-amber-400 !border-gray-900"
            style={{ left: '25%' }}
          />
          <span className="absolute -bottom-4 left-1/2 -translate-x-1/2 text-[9px] text-amber-400 opacity-0 group-hover:opacity-100 transition-opacity">
            Config
          </span>
        </div>

        <div className="relative group">
          <Handle
            type="source"
            position={Position.Bottom}
            id="network-out"
            className="!bg-purple-400 !border-gray-900"
            style={{ left: '75%' }}
          />
          <span className="absolute -bottom-4 left-1/2 -translate-x-1/2 text-[9px] text-purple-400 opacity-0 group-hover:opacity-100 transition-opacity">
            Network
          </span>
        </div>
      </div>
    </div>
  );
});

CustomNode.displayName = 'CustomNode';
