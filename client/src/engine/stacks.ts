import { Node } from 'reactflow';
import { StackTemplate } from '../types';
import { TriggerType } from '../components/TriggerModal';
import catalogRegistry from '../catalog/registry.json';

const BASE_STACKS: StackTemplate[] = [
  {
    id: 'observability-full',
    name: 'Observabilidade Completa',
    subtitle: 'Prometheus + Alertmanager + Grafana + Rules',
    category: 'observability',
    namespace: 'monitoring',
    badge: 'OBSERVABILIDADE',
    accentColor: 'amber',
    description:
      'Stack completa de métricas, dashboards e alertas com Prometheus, Alertmanager, Grafana, regras PromQL e Recording Rules.',
    highlights: ['Prometheus :9090', 'Grafana :3000', 'Alertmanager :9093', 'Alert & Record Rules'],
    ports: ['9090', '9093', '3000'],
    resourceCount: 11
  },
  {
    id: 'rocketchat-chatops',
    name: 'Rocket.Chat + MongoDB',
    subtitle: 'Chat Corporativo & Canal de Alertas (ChatOps)',
    category: 'chatops',
    namespace: 'chatops',
    badge: 'CHATOPS',
    accentColor: 'rose',
    description:
      'Instala o Rocket.Chat com MongoDB ReplicaSet (rs0) e card de Incoming Webhook pronto para receber alertas do Alertmanager e outras apps.',
    highlights: ['Rocket.Chat :3000', 'MongoDB rs0 :27017', 'Webhook #alerts', 'Auto-integra Alertmanager'],
    ports: ['3000', '27017'],
    resourceCount: 5
  },
  {
    id: 'rabbitmq-messaging',
    name: 'RabbitMQ Mensageria Completa',
    subtitle: 'Broker + VHosts + Exchanges + Filas/Bindings + Policies + Usuários',
    category: 'messaging',
    namespace: 'messaging',
    badge: 'MENSAGERIA',
    accentColor: 'orange',
    description:
      'Provisiona um Broker RabbitMQ Management com cards agrupados (múltiplos VHosts, Usuários App/Monitor, Exchanges, Filas com Bindings e Policies) compilados em definitions.json.',
    highlights: ['Broker AMQP :5672', 'UI Management :15672', 'Multi-VHost & Usuários', 'Filas, Bindings & Policies'],
    ports: ['5672', '15672'],
    resourceCount: 7
  },
  {
    id: 'observability-rocketchat',
    name: 'Observabilidade + Rocket.Chat',
    subtitle: 'Alertmanager disparando direto no canal #alerts',
    category: 'combo',
    namespace: 'monitoring + chatops',
    badge: 'COMBO COMPLETO',
    accentColor: 'sky',
    description:
      'Une a stack de observabilidade ao Rocket.Chat já com o Alertmanager configurado para enviar notificações via Incoming Webhook no canal #alerts.',
    highlights: ['Prometheus + Grafana', 'Alertmanager ➔ Webhook', 'Rocket.Chat + MongoDB'],
    ports: ['9090', '9093', '3000'],
    resourceCount: 16
  }
];

export const AVAILABLE_STACKS: StackTemplate[] = [
  ...BASE_STACKS,
  ...((catalogRegistry.stacks || []).map(s => s.template) as StackTemplate[])
];

interface BuildCallbacks {
  onTrigger: (type: TriggerType, data: any) => void;
  onViewYaml: (nodeId: string) => void;
}

const buildObservabilityNodes = (
  callbacks: BuildCallbacks,
  offsetX = 0,
  offsetY = 0,
  prefix = 'obs'
): Node[] => {
  const { onTrigger, onViewYaml } = callbacks;
  return [
    {
      id: `${prefix}-cm-alertmanager`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 60 + offsetY },
      data: {
        type: 'configmap',
        name: 'alertmanager-config',
        namespace: 'monitoring',
        category: 'CONFIG',
        keys: {
          'alertmanager.yml': 'global:\n  resolve_timeout: 5m\nroute:\n  receiver: default-webhook\nreceivers:\n  - name: default-webhook'
        },
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-deploy-alertmanager`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 290 + offsetY },
      data: {
        type: 'deployment',
        name: 'alertmanager',
        namespace: 'monitoring',
        category: 'WORKLOAD',
        replicas: 1,
        image: 'prom/alertmanager:v0.25.0',
        port: 9093,
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-svc-alertmanager`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 520 + offsetY },
      data: {
        type: 'service',
        name: 'alertmanager',
        namespace: 'monitoring',
        category: 'NETWORK',
        serviceType: 'NodePort',
        port: 9093,
        targetPort: 9093,
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-rule-prometheus`,
      type: 'custom',
      position: { x: 700 + offsetX, y: -150 + offsetY },
      data: {
        type: 'prometheusrule',
        name: 'cluster-alert-rules',
        namespace: 'monitoring',
        category: 'ALERT RULES',
        ruleGroups: [
          {
            id: 'grp-cluster-health',
            name: 'cluster-health-alerts',
            rules: [
              {
                id: 'alert-high-cpu',
                alert: 'HighCPUUsage',
                expr: 'sum(rate(container_cpu_usage_seconds_total[5m])) > 0.8',
                duration: '2m',
                severity: 'critical',
                summary: 'Uso de CPU acima de 80% detectado no cluster',
                channel: '#alertas-criticos'
              },
              {
                id: 'alert-high-mem',
                alert: 'HighMemoryUsage',
                expr: 'sum(container_memory_working_set_bytes) / sum(machine_memory_bytes) > 0.8',
                duration: '5m',
                severity: 'warning',
                summary: 'Consumo de memória acima de 80% no cluster',
                channel: '#alertas-warning'
              }
            ]
          }
        ],
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-record-prometheus`,
      type: 'custom',
      position: { x: 1020 + offsetX, y: -150 + offsetY },
      data: {
        type: 'recordingrule',
        name: 'cluster-record-rules',
        namespace: 'monitoring',
        category: 'RECORD RULES',
        ruleGroups: [
          {
            id: 'grp-http-recording',
            name: 'http-recording-rules',
            interval: '30s',
            rules: [
              {
                id: 'rec-http-rate5m',
                record: 'job:http_requests:rate5m',
                expr: 'sum by (job) (rate(http_requests_total[5m]))'
              },
              {
                id: 'rec-up-ratio',
                record: 'job:up:avg',
                expr: 'avg by (job) (up)'
              }
            ]
          }
        ],
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-cm-prometheus`,
      type: 'custom',
      position: { x: 700 + offsetX, y: 60 + offsetY },
      data: {
        type: 'configmap',
        name: 'prometheus-config',
        namespace: 'monitoring',
        category: 'CONFIG',
        keys: {
          'prometheus.yml': 'scrape_configs:\n  - job_name: prometheus\n    static_configs:\n      - targets: ["localhost:9090"]',
          'alerts.yml': 'groups:\n  - name: default\n    rules: []'
        },
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-deploy-prometheus`,
      type: 'custom',
      position: { x: 700 + offsetX, y: 290 + offsetY },
      data: {
        type: 'deployment',
        name: 'prometheus',
        namespace: 'monitoring',
        category: 'WORKLOAD',
        replicas: 1,
        image: 'prom/prometheus:v2.45.0',
        port: 9090,
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-svc-prometheus`,
      type: 'custom',
      position: { x: 700 + offsetX, y: 520 + offsetY },
      data: {
        type: 'service',
        name: 'prometheus',
        namespace: 'monitoring',
        category: 'NETWORK',
        serviceType: 'NodePort',
        port: 9090,
        targetPort: 9090,
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-cm-grafana`,
      type: 'custom',
      position: { x: 1020 + offsetX, y: 60 + offsetY },
      data: {
        type: 'configmap',
        name: 'grafana-datasources',
        namespace: 'monitoring',
        category: 'CONFIG',
        keys: {
          'prometheus.yaml': 'apiVersion: 1\ndatasources:\n  - name: Prometheus\n    type: prometheus\n    url: http://prometheus:9090'
        },
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-deploy-grafana`,
      type: 'custom',
      position: { x: 1020 + offsetX, y: 290 + offsetY },
      data: {
        type: 'deployment',
        name: 'grafana',
        namespace: 'monitoring',
        category: 'WORKLOAD',
        replicas: 1,
        image: 'grafana/grafana:10.1.0',
        port: 3000,
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-svc-grafana`,
      type: 'custom',
      position: { x: 1020 + offsetX, y: 520 + offsetY },
      data: {
        type: 'service',
        name: 'grafana',
        namespace: 'monitoring',
        category: 'NETWORK',
        serviceType: 'NodePort',
        port: 3000,
        targetPort: 3000,
        onTrigger,
        onViewYaml
      }
    }
  ];
};

const buildRocketChatNodes = (
  callbacks: BuildCallbacks,
  offsetX = 0,
  offsetY = 0,
  prefix = 'rc'
): Node[] => {
  const { onTrigger, onViewYaml } = callbacks;
  return [
    {
      id: `${prefix}-webhook-alerts`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 60 + offsetY },
      data: {
        type: 'rocketchat-webhook',
        name: 'rocketchat-alerts-webhook',
        namespace: 'chatops',
        category: 'CHATOPS WEBHOOK',
        channel: '#alerts',
        botUsername: 'Alertmanager Bot',
        webhookPath: '/hooks/alertmanager-token',
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-deploy-rocketchat`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 290 + offsetY },
      data: {
        type: 'deployment',
        appKind: 'rocketchat',
        name: 'rocketchat',
        namespace: 'chatops',
        category: 'CHATOPS',
        replicas: 1,
        image: 'registry.rocket.chat/rocketchat/rocket.chat:6.13.0',
        port: 3000,
        rootUrl: 'http://localhost:3000',
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-svc-rocketchat`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 520 + offsetY },
      data: {
        type: 'service',
        name: 'rocketchat',
        namespace: 'chatops',
        category: 'NETWORK',
        serviceType: 'NodePort',
        port: 3000,
        targetPort: 3000,
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-deploy-mongodb`,
      type: 'custom',
      position: { x: 700 + offsetX, y: 290 + offsetY },
      data: {
        type: 'deployment',
        appKind: 'mongodb',
        name: 'mongodb',
        namespace: 'chatops',
        category: 'DATABASE',
        replicas: 1,
        image: 'mongo:6.0',
        port: 27017,
        replicaSet: 'rs0',
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-svc-mongodb`,
      type: 'custom',
      position: { x: 700 + offsetX, y: 520 + offsetY },
      data: {
        type: 'service',
        name: 'mongodb',
        namespace: 'chatops',
        category: 'NETWORK',
        serviceType: 'ClusterIP',
        port: 27017,
        targetPort: 27017,
        onTrigger,
        onViewYaml
      }
    }
  ];
};

const buildRabbitMQNodes = (
  callbacks: BuildCallbacks,
  offsetX = 0,
  offsetY = 0,
  prefix = 'rmq'
): Node[] => {
  const { onTrigger, onViewYaml } = callbacks;
  return [
    {
      id: `${prefix}-broker`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 260 + offsetY },
      data: {
        type: 'rabbitmq-broker',
        name: 'rabbitmq-broker',
        namespace: 'messaging',
        category: 'RABBITMQ BROKER',
        replicas: 1,
        image: 'rabbitmq:3.13-management-alpine',
        amqpPort: 5672,
        managementPort: 15672,
        defaultUser: 'admin',
        defaultPass: 'admin123',
        erlangCookie: 'k8s-visual-sandbox-cookie',
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-svc`,
      type: 'custom',
      position: { x: 380 + offsetX, y: 520 + offsetY },
      data: {
        type: 'service',
        name: 'rabbitmq-broker',
        namespace: 'messaging',
        category: 'NETWORK',
        serviceType: 'NodePort',
        port: 5672,
        targetPort: 5672,
        extraPorts: [
          { name: 'amqp', port: 5672, targetPort: 5672, protocol: 'TCP' },
          { name: 'management', port: 15672, targetPort: 15672, protocol: 'TCP' },
          { name: 'metrics', port: 15692, targetPort: 15692, protocol: 'TCP' }
        ],
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-vhosts`,
      type: 'custom',
      position: { x: 700 + offsetX, y: 120 + offsetY },
      data: {
        type: 'rabbitmq-vhost',
        name: 'rabbitmq-vhosts',
        namespace: 'messaging',
        category: 'RABBITMQ VHOSTS',
        vhosts: [
          {
            id: 'vh-orders',
            name: '/orders',
            description: 'Virtual host para eventos de pedidos',
            defaultQueueType: 'quorum',
            tracing: false
          },
          {
            id: 'vh-payments',
            name: '/payments',
            description: 'Virtual host dedicado a pagamentos',
            defaultQueueType: 'quorum',
            tracing: false
          }
        ],
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-users`,
      type: 'custom',
      position: { x: 700 + offsetX, y: -120 + offsetY },
      data: {
        type: 'rabbitmq-user',
        name: 'rabbitmq-users',
        namespace: 'messaging',
        category: 'RABBITMQ USERS',
        users: [
          {
            id: 'u-orders-app',
            username: 'orders-app',
            password: 'orders-secret-123',
            role: 'app',
            tags: 'management',
            vhosts: ['/orders'],
            configure: '.*',
            write: '.*',
            read: '.*'
          },
          {
            id: 'u-monitoring',
            username: 'rmq-monitor',
            password: 'monitor-secret-123',
            role: 'monitoring',
            tags: 'monitoring',
            vhosts: ['/', '/orders', '/payments'],
            configure: '^$',
            write: '^$',
            read: '.*'
          }
        ],
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-policies`,
      type: 'custom',
      position: { x: 700 + offsetX, y: 380 + offsetY },
      data: {
        type: 'rabbitmq-policy',
        name: 'rabbitmq-policies',
        namespace: 'messaging',
        category: 'RABBITMQ POLICIES',
        policies: [
          {
            id: 'pol-orders-dlx',
            name: 'orders-dlx-ttl',
            vhost: '/orders',
            pattern: '^orders\\.',
            applyTo: 'queues',
            priority: 1,
            definition: {
              'dead-letter-exchange': 'orders.dlx',
              'message-ttl': 60000,
              'max-length': 10000
            }
          }
        ],
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-exchanges`,
      type: 'custom',
      position: { x: 1040 + offsetX, y: 120 + offsetY },
      data: {
        type: 'rabbitmq-exchange',
        name: 'rabbitmq-exchanges',
        namespace: 'messaging',
        category: 'RABBITMQ EXCHANGES',
        exchanges: [
          {
            id: 'ex-orders-events',
            name: 'orders.events',
            vhost: '/orders',
            exchangeType: 'topic',
            durable: true,
            autoDelete: false
          },
          {
            id: 'ex-orders-dlx',
            name: 'orders.dlx',
            vhost: '/orders',
            exchangeType: 'direct',
            durable: true,
            autoDelete: false
          }
        ],
        onTrigger,
        onViewYaml
      }
    },
    {
      id: `${prefix}-queues`,
      type: 'custom',
      position: { x: 1380 + offsetX, y: 120 + offsetY },
      data: {
        type: 'rabbitmq-queue',
        name: 'rabbitmq-queues',
        namespace: 'messaging',
        category: 'RABBITMQ QUEUES',
        queues: [
          {
            id: 'q-orders-created',
            name: 'orders.created',
            vhost: '/orders',
            queueType: 'quorum',
            durable: true,
            bindings: [
              { id: 'b-created-1', exchange: 'orders.events', routingKey: 'orders.created.#' }
            ],
            deadLetterExchange: 'orders.dlx',
            deadLetterRoutingKey: 'orders.dead',
            messageTtl: 60000
          },
          {
            id: 'q-orders-dlq',
            name: 'orders.dlq',
            vhost: '/orders',
            queueType: 'classic',
            durable: true,
            bindings: [
              { id: 'b-dlq-1', exchange: 'orders.dlx', routingKey: 'orders.dead' }
            ]
          }
        ],
        onTrigger,
        onViewYaml
      }
    }
  ];
};

export function buildStackNodes(
  stackId: string,
  callbacks: BuildCallbacks,
  offsetX = 0,
  offsetY = 0
): Node[] {
  const uniqueSuffix = Date.now().toString(36).slice(-4);
  switch (stackId) {
    case 'observability-full':
      return buildObservabilityNodes(callbacks, offsetX, offsetY, `obs-${uniqueSuffix}`);
    case 'rocketchat-chatops':
      return buildRocketChatNodes(callbacks, offsetX, offsetY, `rc-${uniqueSuffix}`);
    case 'rabbitmq-messaging':
      return buildRabbitMQNodes(callbacks, offsetX, offsetY, `rmq-${uniqueSuffix}`);
    case 'observability-rocketchat':
      return [
        ...buildObservabilityNodes(callbacks, offsetX, offsetY, `obs-${uniqueSuffix}`),
        ...buildRocketChatNodes(callbacks, offsetX + 980, offsetY, `rc-${uniqueSuffix}`)
      ];
    default: {
      const dynamicStack = (catalogRegistry.stacks || []).find(s => s.template?.id === stackId);
      if (dynamicStack && Array.isArray(dynamicStack.nodes)) {
        const { onTrigger, onViewYaml } = callbacks;
        return dynamicStack.nodes.map((n: any, idx: number) => ({
          id: `${stackId}-${uniqueSuffix}-${n.idSuffix || idx}`,
          type: 'custom',
          position: { x: (n.x ?? 380 + idx * 320) + offsetX, y: (n.y ?? 140) + offsetY },
          data: {
            ...n.data,
            onTrigger,
            onViewYaml
          }
        }));
      }
      return [];
    }
  }
}
