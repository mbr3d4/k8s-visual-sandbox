export type ComponentCategory =
  | 'workload'
  | 'network'
  | 'config'
  | 'cluster'
  | 'observability'
  | 'chatops'
  | 'messaging'
  | 'testing'
  | 'gitops';

export interface ComponentDefinition {
  type: string;
  label: string;
  category: ComponentCategory;
  description: string;
  defaultData: Record<string, any>;
  icon: string;
}

export interface StackTemplate {
  id: string;
  name: string;
  subtitle: string;
  category: 'observability' | 'chatops' | 'messaging' | 'combo' | 'gitops';
  namespace: string;
  badge: string;
  accentColor: 'amber' | 'emerald' | 'orange' | 'sky' | 'rose';
  description: string;
  highlights: string[];
  ports: string[];
  resourceCount: number;
}

export interface ClusterInfo {
  name: string;
  context: string;
  status: string;
  nodes: {
    name: string;
    status: string;
    roles: string[];
    kubeletVersion?: string;
  }[];
  kgatewayInstalled?: boolean;
  gitopsInstalled?: boolean;
  isActive: boolean;
}

export interface NodePort {
  id: string;
  type: 'config' | 'network' | 'scaling' | 'logs';
  label: string;
  position: 'top' | 'bottom' | 'left' | 'right';
  isSource?: boolean;
  isTarget?: boolean;
}

export interface CardAdvisoryAction {
  id: string;
  label: string;
  type:
    | 'create-httproute'
    | 'connect-gateway'
    | 'connect-service'
    | 'create-service'
    | 'add-stack'
    | 'add-test-pod'
    | 'ensure-service-config'
    | 'auto-connect-all'
    | 'repair-cluster-resource';
  payload: Record<string, any>;
}

export interface CardAdvisory {
  kind: 'integration' | 'tech-debt' | 'recommendation';
  severity: 'info' | 'warn' | 'error';
  title: string;
  detail: string;
  source?: 'motor' | 'ollama';
  action?: CardAdvisoryAction;
}

export interface AlertRuleItem {
  id: string;
  alert: string;
  expr: string;
  duration: string;
  severity: 'critical' | 'warning' | 'info';
  summary: string;
  channel: string;
}

export interface AlertRuleGroup {
  id: string;
  name: string;
  rules: AlertRuleItem[];
}

export interface RecordingRuleItem {
  id: string;
  record: string;
  expr: string;
}

export interface RecordingRuleGroup {
  id: string;
  name: string;
  interval: string;
  rules: RecordingRuleItem[];
}

export interface EndpointCredential {
  label: string;
  username: string | null;
  password: string | null;
  note?: string;
}

export interface EndpointExtraLink {
  label: string;
  url: string;
  copyOnly?: boolean;
}

export interface ClusterEndpoint {
  id: string;
  cluster: string;
  name: string;
  displayTitle: string;
  namespace: string;
  kind: string;
  category: string;
  serviceType: string;
  isHttp: boolean;
  port: number;
  nodePort: number | null;
  ports: { name: string; port: number; nodePort: number | null }[];
  url: string | null;
  nodePortUrl: string | null;
  localhostUrl: string | null;
  internalDns: string;
  portForwardKey: string;
  portForwardActive: boolean;
  portForwardLocalPort: number;
  portForwardCmd: string;
  ready: boolean;
  readyReplicas: number;
  desiredReplicas: number;
  image: string;
  reachable: boolean | null;
  credentials: EndpointCredential[];
  extraLinks: EndpointExtraLink[];
}

export interface RabbitVhostItem {
  id: string;
  name: string;
  description?: string;
  defaultQueueType: 'quorum' | 'classic';
  tracing: boolean;
}

export interface RabbitUserItem {
  id: string;
  username: string;
  password: string;
  role: 'app' | 'monitoring' | 'management' | 'policymaker' | 'administrator';
  tags: string;
  vhosts: string[];
  configure?: string;
  write?: string;
  read?: string;
}

export interface RabbitExchangeItem {
  id: string;
  name: string;
  vhost: string;
  exchangeType: 'topic' | 'direct' | 'fanout' | 'headers';
  durable: boolean;
  autoDelete: boolean;
}

export interface RabbitQueueBinding {
  id: string;
  exchange: string;
  routingKey: string;
}

export interface RabbitQueueItem {
  id: string;
  name: string;
  vhost: string;
  queueType: 'quorum' | 'classic';
  durable: boolean;
  bindings: RabbitQueueBinding[];
  deadLetterExchange?: string;
  deadLetterRoutingKey?: string;
  messageTtl?: number;
}

export interface RabbitPolicyItem {
  id: string;
  name: string;
  vhost: string;
  pattern: string;
  applyTo: 'queues' | 'exchanges' | 'all';
  priority: number;
  definition: Record<string, any>;
}
