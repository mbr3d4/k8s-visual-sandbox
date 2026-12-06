import React, { useState } from 'react';
import {
  Search,
  Layers,
  Share2,
  FileText,
  Key,
  Cpu,
  Server,
  Sliders,
  Globe,
  Box,
  Activity,
  BarChart3,
  Bell,
  Sparkles,
  MessageSquare,
  Database,
  Webhook,
  Radio,
  FolderTree,
  GitBranch,
  Inbox,
  Shield,
  UserCheck,
  Plus,
  RefreshCw,
  Maximize2
} from 'lucide-react';
import { ComponentDefinition } from '../types';
import { AVAILABLE_STACKS } from '../engine/stacks';
import catalogRegistry from '../catalog/registry.json';

const baseComponents: ComponentDefinition[] = [
  // Cluster Infra
  {
    type: 'control-plane',
    label: 'Control Plane',
    category: 'cluster',
    description: 'Nó mestre do Kubernetes (API Server, Controller Manager, Scheduler)',
    icon: 'Cpu',
    defaultData: {
      type: 'control-plane',
      name: 'control-plane',
      category: 'KUBERNETES'
    }
  },
  {
    type: 'worker-nodes',
    label: 'Worker Nodes',
    category: 'cluster',
    description: 'Pool de nós trabalhadores do Kubernetes para hospedar containers',
    icon: 'Server',
    defaultData: {
      type: 'worker-nodes',
      name: 'worker-nodes',
      category: 'KUBERNETES',
      nodeCount: 1,
      cpu: '4',
      memory: '8 GiB',
      instanceType: 'kind-node'
    }
  },

  // Observability Stack
  {
    type: 'deployment',
    label: 'Prometheus (Server)',
    category: 'observability',
    description: 'Servidor TSDB e motor de scraping de métricas',
    icon: 'Activity',
    defaultData: {
      type: 'deployment',
      name: 'prometheus',
      namespace: 'monitoring',
      category: 'OBSERVABILITY',
      replicas: 1,
      image: 'prom/prometheus:v2.45.0',
      port: 9090
    }
  },
  {
    type: 'service',
    label: 'Prometheus Service',
    category: 'observability',
    description: 'Service NodePort exposto na porta 9090',
    icon: 'Share2',
    defaultData: {
      type: 'service',
      name: 'prometheus',
      namespace: 'monitoring',
      category: 'NETWORK',
      serviceType: 'NodePort',
      port: 9090,
      targetPort: 9090
    }
  },
  {
    type: 'configmap',
    label: 'Prometheus Config',
    category: 'observability',
    description: 'ConfigMap com scraping e regras de alertas',
    icon: 'FileText',
    defaultData: {
      type: 'configmap',
      name: 'prometheus-config',
      namespace: 'monitoring',
      category: 'CONFIG',
      keys: {
        'prometheus.yml': 'scrape_configs:\n  - job_name: prometheus\n    static_configs:\n      - targets: ["localhost:9090"]',
        'alerts.yml': 'groups:\n  - name: default\n    rules: []'
      }
    }
  },
  {
    type: 'deployment',
    label: 'Grafana (Dashboard)',
    category: 'observability',
    description: 'Interface de visualização e dashboards analíticos',
    icon: 'BarChart3',
    defaultData: {
      type: 'deployment',
      name: 'grafana',
      namespace: 'monitoring',
      category: 'OBSERVABILITY',
      replicas: 1,
      image: 'grafana/grafana:10.1.0',
      port: 3000
    }
  },
  {
    type: 'service',
    label: 'Grafana Service',
    category: 'observability',
    description: 'Service NodePort exposto na porta 3000',
    icon: 'Share2',
    defaultData: {
      type: 'service',
      name: 'grafana',
      namespace: 'monitoring',
      category: 'NETWORK',
      serviceType: 'NodePort',
      port: 3000,
      targetPort: 3000
    }
  },
  {
    type: 'configmap',
    label: 'Grafana Datasource',
    category: 'observability',
    description: 'Datasource Prometheus apontando para o cluster interno',
    icon: 'FileText',
    defaultData: {
      type: 'configmap',
      name: 'grafana-datasources',
      namespace: 'monitoring',
      category: 'CONFIG',
      keys: {
        'prometheus.yaml': 'apiVersion: 1\ndatasources:\n  - name: Prometheus\n    type: prometheus\n    url: http://prometheus:9090'
      }
    }
  },
  {
    type: 'deployment',
    label: 'Alertmanager',
    category: 'observability',
    description: 'Gerenciador de notificações e deduplicação de alertas (conecta ao Rocket.Chat)',
    icon: 'Bell',
    defaultData: {
      type: 'deployment',
      name: 'alertmanager',
      namespace: 'monitoring',
      category: 'OBSERVABILITY',
      replicas: 1,
      image: 'prom/alertmanager:v0.25.0',
      port: 9093
    }
  },
  {
    type: 'service',
    label: 'Alertmanager Service',
    category: 'observability',
    description: 'Service NodePort para Alertmanager na porta 9093',
    icon: 'Share2',
    defaultData: {
      type: 'service',
      name: 'alertmanager',
      namespace: 'monitoring',
      category: 'NETWORK',
      serviceType: 'NodePort',
      port: 9093,
      targetPort: 9093
    }
  },
  {
    type: 'configmap',
    label: 'Alertmanager Config',
    category: 'observability',
    description: 'Rotas, receptores e webhooks do Alertmanager (auto-injeta Rocket.Chat)',
    icon: 'FileText',
    defaultData: {
      type: 'configmap',
      name: 'alertmanager-config',
      namespace: 'monitoring',
      category: 'CONFIG',
      keys: {
        'alertmanager.yml': 'route:\n  receiver: default-webhook\nreceivers:\n  - name: default-webhook'
      }
    }
  },
  {
    type: 'prometheusrule',
    label: 'PrometheusRule (Alertas)',
    category: 'observability',
    description: 'Card único com múltiplos grupos de alertas PromQL e roteamento por canal do Rocket.Chat',
    icon: 'Bell',
    defaultData: {
      type: 'prometheusrule',
      name: 'cluster-alert-rules',
      namespace: 'monitoring',
      category: 'ALERT RULES',
      ruleGroups: [
        {
          id: 'grp-default-alerts',
          name: 'cluster-alerts',
          rules: [
            {
              id: 'alert-high-cpu',
              alert: 'HighCPUUsage',
              expr: 'sum(rate(container_cpu_usage_seconds_total[5m])) > 0.8',
              duration: '2m',
              severity: 'critical',
              summary: 'Uso de CPU acima de 80% no cluster',
              channel: '#alertas-criticos'
            }
          ]
        }
      ],
      useCrd: false
    }
  },
  {
    type: 'recordingrule',
    label: 'RecordingRule (Métricas)',
    category: 'observability',
    description: 'Card único com múltiplos grupos de pré-computação PromQL para acelerar dashboards',
    icon: 'Activity',
    defaultData: {
      type: 'recordingrule',
      name: 'cluster-record-rules',
      namespace: 'monitoring',
      category: 'RECORD RULES',
      ruleGroups: [
        {
          id: 'grp-default-records',
          name: 'http-recording-rules',
          interval: '30s',
          rules: [
            {
              id: 'rec-http-rate5m',
              record: 'job:http_requests:rate5m',
              expr: 'sum by (job) (rate(http_requests_total[5m]))'
            }
          ]
        }
      ],
      useCrd: false
    }
  },

  // ChatOps / Rocket.Chat
  {
    type: 'deployment',
    label: 'Rocket.Chat (Server)',
    category: 'chatops',
    description: 'Plataforma open-source de chat para receber alertas do Alertmanager e equipes',
    icon: 'MessageSquare',
    defaultData: {
      type: 'deployment',
      appKind: 'rocketchat',
      name: 'rocketchat',
      namespace: 'chatops',
      category: 'CHATOPS',
      replicas: 1,
      image: 'registry.rocket.chat/rocketchat/rocket.chat:6.13.0',
      port: 3000,
      rootUrl: 'http://localhost:3000'
    }
  },
  {
    type: 'service',
    label: 'Rocket.Chat Service',
    category: 'chatops',
    description: 'Service NodePort expondo a interface e API do Rocket.Chat na porta 3000',
    icon: 'Share2',
    defaultData: {
      type: 'service',
      name: 'rocketchat',
      namespace: 'chatops',
      category: 'NETWORK',
      serviceType: 'NodePort',
      port: 3000,
      targetPort: 3000
    }
  },
  {
    type: 'deployment',
    label: 'MongoDB (ReplicaSet)',
    category: 'chatops',
    description: 'Banco MongoDB configurado com ReplicaSet rs0 exigido pelo Rocket.Chat',
    icon: 'Database',
    defaultData: {
      type: 'deployment',
      appKind: 'mongodb',
      name: 'mongodb',
      namespace: 'chatops',
      category: 'DATABASE',
      replicas: 1,
      image: 'mongo:6.0',
      port: 27017,
      replicaSet: 'rs0'
    }
  },
  {
    type: 'service',
    label: 'MongoDB Service',
    category: 'chatops',
    description: 'Service interno ClusterIP na porta 27017 para o MongoDB',
    icon: 'Share2',
    defaultData: {
      type: 'service',
      name: 'mongodb',
      namespace: 'chatops',
      category: 'NETWORK',
      serviceType: 'ClusterIP',
      port: 27017,
      targetPort: 27017
    }
  },
  {
    type: 'rocketchat-webhook',
    label: 'Rocket.Chat Webhook',
    category: 'chatops',
    description: 'Canal de Incoming Webhook — conecta Alertmanager ou apps para enviar mensagens no chat',
    icon: 'Webhook',
    defaultData: {
      type: 'rocketchat-webhook',
      name: 'rocketchat-alerts-webhook',
      namespace: 'chatops',
      category: 'CHATOPS WEBHOOK',
      channel: '#alerts',
      botUsername: 'Alertmanager Bot',
      webhookPath: '/hooks/alertmanager-token'
    }
  },

  // Messaging / RabbitMQ
  {
    type: 'rabbitmq-broker',
    label: 'RabbitMQ Broker',
    category: 'messaging',
    description: 'Broker RabbitMQ Management com carregamento automático de VHosts, Exchanges, Filas e Policies',
    icon: 'Radio',
    defaultData: {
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
      erlangCookie: 'k8s-visual-sandbox-cookie'
    }
  },
  {
    type: 'service',
    label: 'RabbitMQ Service',
    category: 'messaging',
    description: 'Service NodePort multi-porta expondo AMQP (5672) e Management UI (15672)',
    icon: 'Share2',
    defaultData: {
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
      ]
    }
  },
  {
    type: 'rabbitmq-vhost',
    label: 'RabbitMQ VHosts',
    category: 'messaging',
    description: 'Card único para gerenciar múltiplos Virtual Hosts dentro do Broker RabbitMQ',
    icon: 'FolderTree',
    defaultData: {
      type: 'rabbitmq-vhost',
      name: 'rabbitmq-vhosts',
      namespace: 'messaging',
      category: 'RABBITMQ VHOSTS',
      vhosts: [
        {
          id: 'vh-app',
          name: '/app',
          description: 'Virtual host dedicado da aplicação',
          defaultQueueType: 'quorum',
          tracing: false
        }
      ]
    }
  },
  {
    type: 'rabbitmq-exchange',
    label: 'RabbitMQ Exchanges',
    category: 'messaging',
    description: 'Card único para gerenciar múltiplas Exchanges (topic, direct, fanout, headers) por VHost',
    icon: 'GitBranch',
    defaultData: {
      type: 'rabbitmq-exchange',
      name: 'rabbitmq-exchanges',
      namespace: 'messaging',
      category: 'RABBITMQ EXCHANGES',
      exchanges: [
        {
          id: 'ex-app-events',
          name: 'app.events',
          vhost: '/app',
          exchangeType: 'topic',
          durable: true,
          autoDelete: false
        }
      ]
    }
  },
  {
    type: 'rabbitmq-queue',
    label: 'RabbitMQ Filas & Bindings',
    category: 'messaging',
    description: 'Card único para gerenciar múltiplas Filas, vínculos (Exchanges + Routing Keys), TTL e DLX',
    icon: 'Inbox',
    defaultData: {
      type: 'rabbitmq-queue',
      name: 'rabbitmq-queues',
      namespace: 'messaging',
      category: 'RABBITMQ QUEUES',
      queues: [
        {
          id: 'q-app-events',
          name: 'app.events.queue',
          vhost: '/app',
          queueType: 'quorum',
          durable: true,
          bindings: [
            { id: 'b-app-1', exchange: 'app.events', routingKey: 'app.events.#' }
          ],
          deadLetterExchange: '',
          messageTtl: 0
        }
      ]
    }
  },
  {
    type: 'rabbitmq-policy',
    label: 'RabbitMQ Policies',
    category: 'messaging',
    description: 'Card único para gerenciar múltiplas Políticas (TTL, DLX, max-length, HA) por VHost e regex',
    icon: 'Shield',
    defaultData: {
      type: 'rabbitmq-policy',
      name: 'rabbitmq-policies',
      namespace: 'messaging',
      category: 'RABBITMQ POLICIES',
      policies: [
        {
          id: 'pol-app-default',
          name: 'app-default-policy',
          vhost: '/app',
          pattern: '^app\\.',
          applyTo: 'queues',
          priority: 1,
          definition: {
            'message-ttl': 60000,
            'max-length': 10000
          }
        }
      ]
    }
  },
  {
    type: 'rabbitmq-user',
    label: 'RabbitMQ Usuários',
    category: 'messaging',
    description: 'Card único para gerenciar usuários de App, Monitoramento, Management e Admin por VHost',
    icon: 'UserCheck',
    defaultData: {
      type: 'rabbitmq-user',
      name: 'rabbitmq-users',
      namespace: 'messaging',
      category: 'RABBITMQ USERS',
      users: [
        {
          id: 'u-app-default',
          username: 'app-user',
          password: 'app-password-123',
          role: 'app',
          tags: 'management',
          vhosts: ['/app'],
          configure: '.*',
          write: '.*',
          read: '.*'
        }
      ]
    }
  },

  // Generic Workloads
  {
    type: 'deployment',
    label: 'Deployment Genérico',
    category: 'workload',
    description: 'Gerenciador declarativo de réplicas de pods com rolling updates',
    icon: 'Layers',
    defaultData: {
      type: 'deployment',
      name: 'web-app',
      namespace: 'default',
      category: 'KUBERNETES',
      replicas: 2,
      image: 'nginx:alpine',
      port: 80
    }
  },
  {
    type: 'service',
    label: 'Service Genérico',
    category: 'network',
    description: 'Expõe uma aplicação em execução num conjunto de Pods',
    icon: 'Share2',
    defaultData: {
      type: 'service',
      name: 'web-service',
      namespace: 'default',
      category: 'KUBERNETES',
      serviceType: 'ClusterIP',
      port: 80,
      targetPort: 80
    }
  },
  {
    type: 'headless-service',
    label: 'Headless Service',
    category: 'network',
    description: 'Service sem IP de cluster próprio, para descoberta via DNS',
    icon: 'Share2',
    defaultData: {
      type: 'headless-service',
      name: 'db-headless',
      namespace: 'default',
      category: 'KUBERNETES',
      serviceType: 'Headless',
      port: 5432,
      targetPort: 5432
    }
  },
  {
    type: 'configmap',
    label: 'ConfigMap Genérico',
    category: 'config',
    description: 'Armazena pares de chave-valor para injeção',
    icon: 'FileText',
    defaultData: {
      type: 'configmap',
      name: 'app-config',
      namespace: 'default',
      category: 'KUBERNETES',
      keys: {
        APP_ENV: 'production',
        LOG_LEVEL: 'info'
      }
    }
  },
  {
    type: 'secret',
    label: 'Secret Genérico',
    category: 'config',
    description: 'Armazena credenciais confidenciais, chaves e tokens',
    icon: 'Key',
    defaultData: {
      type: 'secret',
      name: 'app-secret',
      namespace: 'default',
      category: 'KUBERNETES',
      keys: {
        DATABASE_PASSWORD: 'supersecretpassword123'
      }
    }
  },
  {
    type: 'gateway',
    label: 'Gateway (kgateway)',
    category: 'network',
    description: 'Ponto de entrada nativo Kubernetes Gateway API gerenciado pelo kgateway (Envoy)',
    icon: 'Globe',
    defaultData: {
      type: 'gateway',
      name: 'sandbox-gateway',
      namespace: 'kgateway-system',
      category: 'GATEWAY API',
      gatewayClassName: 'kgateway',
      protocol: 'HTTP',
      port: 80
    }
  },
  {
    type: 'httproute',
    label: 'HTTPRoute (Gateway API)',
    category: 'network',
    description: 'Roteia tráfego HTTP do kgateway (Gateway) para um Service do cluster',
    icon: 'Share2',
    defaultData: {
      type: 'httproute',
      name: 'app-route',
      namespace: 'default',
      category: 'GATEWAY API',
      parentGateway: 'sandbox-gateway',
      parentNamespace: 'kgateway-system',
      hostname: 'app.local',
      path: '/',
      backendService: '',
      backendPort: 80
    }
  },
  {
    type: 'httproute',
    label: 'HTTPRoute Cross-Cluster (kgateway)',
    category: 'network',
    description: 'Encaminha tráfego HTTP do sandbox-gateway para um Backend remoto de outro cluster via kgateway',
    icon: 'Share2',
    defaultData: {
      type: 'httproute',
      name: 'cross-cluster-route',
      namespace: 'kgateway-system',
      category: 'CROSS-CLUSTER → remoto',
      parentGateway: 'sandbox-gateway',
      parentNamespace: 'kgateway-system',
      hostname: 'rmq.teste-app2.local',
      path: '/',
      backendService: 'remote-teste-app2',
      backendGroup: 'gateway.kgateway.dev',
      backendKind: 'Backend',
      isCrossCluster: true,
      targetCluster: 'teste-app2'
    }
  },
  {
    type: 'ingress',
    label: 'Ingress HTTP',
    category: 'network',
    description: 'Roteamento HTTP/HTTPS externo para services do cluster',
    icon: 'Globe',
    defaultData: {
      type: 'ingress',
      name: 'main-ingress',
      namespace: 'default',
      category: 'KUBERNETES',
      host: 'app.local',
      path: '/'
    }
  },
  {
    type: 'test-pod',
    label: 'Suite de Testes (All-in-One)',
    category: 'testing',
    description: 'Pod HTTP (:8080) com endpoints /health, /metrics, /test/rabbitmq, /test/alertmanager e /test/rocketchat — conectável ao kgateway',
    icon: 'Activity',
    defaultData: {
      type: 'test-pod',
      testTarget: 'all',
      name: 'sandbox-test-suite',
      namespace: 'testing',
      category: 'TESTING',
      image: 'python:3.12-alpine',
      port: 8080,
      replicas: 1
    }
  },
  {
    type: 'test-pod',
    label: 'Test Pod — RabbitMQ',
    category: 'testing',
    description: 'Testa conexão AMQP/HTTP API, filas e publicação de mensagens no RabbitMQ Broker',
    icon: 'Radio',
    defaultData: {
      type: 'test-pod',
      testTarget: 'rabbitmq',
      name: 'test-rabbitmq',
      namespace: 'messaging',
      category: 'TESTING',
      image: 'python:3.12-alpine',
      port: 8080,
      replicas: 1
    }
  },
  {
    type: 'test-pod',
    label: 'Test Pod — Alertas & Rocket.Chat',
    category: 'testing',
    description: 'Dispara alerta sintético no Alertmanager (/api/v2/alerts) e valida entrega no Rocket.Chat',
    icon: 'Bell',
    defaultData: {
      type: 'test-pod',
      testTarget: 'alertmanager',
      name: 'test-alerts',
      namespace: 'monitoring',
      category: 'TESTING',
      image: 'python:3.12-alpine',
      port: 8080,
      replicas: 1
    }
  },
  {
    type: 'test-pod',
    label: 'Test Pod — Gerador de Métricas',
    category: 'testing',
    description: 'Expõe /metrics em formato Prometheus (prometheus.io/scrape=true) para validar coleta e dashboards',
    icon: 'BarChart3',
    defaultData: {
      type: 'test-pod',
      testTarget: 'metrics',
      name: 'test-metrics-gen',
      namespace: 'monitoring',
      category: 'TESTING',
      image: 'python:3.12-alpine',
      port: 8080,
      replicas: 1
    }
  },
  {
    type: 'test-pod',
    label: 'Producer — RabbitMQ Cross-Cluster',
    category: 'testing',
    description: 'Publica mensagens JSON contínuas via kgateway (Host Header) na fila de outro cluster com logs em tempo real',
    icon: 'Radio',
    defaultData: {
      type: 'test-pod',
      testTarget: 'rmq-producer',
      name: 'msg-producer',
      namespace: 'messaging',
      category: 'WORKER',
      image: 'python:3.12-alpine',
      port: null,
      hasExposedPort: false,
      workloadRole: 'worker',
      replicas: 1,
      targetHost: 'rmq.teste-app2.local',
      queueName: 'cross-cluster-events',
      intervalSec: 5,
      envMap: {
        TARGET_HOST: 'rmq.teste-app2.local',
        QUEUE_NAME: 'cross-cluster-events'
      },
      runtimeText: 'sandbox-gateway.kgateway-system.svc.cluster.local rmq.teste-app2.local cross-cluster-events'
    }
  },
  {
    type: 'test-pod',
    label: 'Consumer — RabbitMQ Queue',
    category: 'testing',
    description: 'Garante a fila no RabbitMQ local e consome mensagens em tempo real gravando logs estruturados',
    icon: 'Activity',
    defaultData: {
      type: 'test-pod',
      testTarget: 'rmq-consumer',
      name: 'msg-consumer',
      namespace: 'messaging',
      category: 'WORKER',
      image: 'python:3.12-alpine',
      port: null,
      hasExposedPort: false,
      workloadRole: 'worker',
      replicas: 1,
      queueName: 'cross-cluster-events',
      envMap: {
        QUEUE_NAME: 'cross-cluster-events'
      },
      runtimeText: 'rabbitmq-broker.messaging.svc.cluster.local /get cross-cluster-events'
    }
  },
  {
    type: 'test-pod',
    label: 'Echo API — Multi-Cluster Probe',
    category: 'testing',
    description: 'API HTTP JSON (:8080) que retorna pod, host e path — ideal para testar rotas locais e cross-cluster no kgateway',
    icon: 'Globe',
    defaultData: {
      type: 'test-pod',
      testTarget: 'echo-api',
      name: 'echo-api',
      namespace: 'default',
      category: 'TESTING',
      image: 'python:3.12-alpine',
      port: 8080,
      replicas: 1
    }
  },
  {
    type: 'pod',
    label: 'Pod Isolado',
    category: 'workload',
    description: 'Menor unidade executável no Kubernetes',
    icon: 'Box',
    defaultData: {
      type: 'pod',
      name: 'standalone-pod',
      namespace: 'default',
      category: 'KUBERNETES',
      image: 'busybox',
      command: 'sleep 3600'
    }
  }
];

const iconComponentMap: Record<string, React.ReactNode> = {
  Cpu: <Cpu className="w-4 h-4 text-cyan-400" />,
  Server: <Server className="w-4 h-4 text-emerald-400" />,
  Layers: <Layers className="w-4 h-4 text-purple-400" />,
  Share2: <Share2 className="w-4 h-4 text-sky-400" />,
  Sliders: <Sliders className="w-4 h-4 text-teal-400" />,
  FileText: <FileText className="w-4 h-4 text-amber-400" />,
  Key: <Key className="w-4 h-4 text-rose-400" />,
  Globe: <Globe className="w-4 h-4 text-emerald-400" />,
  Box: <Box className="w-4 h-4 text-blue-400" />,
  Activity: <Activity className="w-4 h-4 text-amber-400" />,
  BarChart3: <BarChart3 className="w-4 h-4 text-orange-400" />,
  Bell: <Bell className="w-4 h-4 text-rose-400" />,
  MessageSquare: <MessageSquare className="w-4 h-4 text-rose-400" />,
  Database: <Database className="w-4 h-4 text-emerald-400" />,
  Webhook: <Webhook className="w-4 h-4 text-pink-400" />,
  Radio: <Radio className="w-4 h-4 text-orange-400" />,
  FolderTree: <FolderTree className="w-4 h-4 text-amber-400" />,
  GitBranch: <GitBranch className="w-4 h-4 text-orange-300" />,
  Inbox: <Inbox className="w-4 h-4 text-cyan-400" />,
  Shield: <Shield className="w-4 h-4 text-rose-400" />,
  UserCheck: <UserCheck className="w-4 h-4 text-emerald-400" />,
  RefreshCw: <RefreshCw className="w-4 h-4 text-cyan-400" />
};

export const availableComponents: ComponentDefinition[] = [
  ...baseComponents,
  ...((catalogRegistry.components || []) as ComponentDefinition[])
];

interface SidebarProps {
  onApplyStack: (stackId: string, mode: 'add' | 'replace') => void;
  onOpenStacksModal: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ onApplyStack, onOpenStacksModal }) => {
  const [sidebarMode, setSidebarMode] = useState<'components' | 'stacks'>('components');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const onDragStart = (event: React.DragEvent, componentDef: ComponentDefinition) => {
    event.dataTransfer.setData('application/reactflow', JSON.stringify(componentDef));
    event.dataTransfer.effectAllowed = 'move';
  };

  const filteredComponents = availableComponents.filter(c => {
    const matchesSearch =
      c.label.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesCategory = selectedCategory === 'all' || c.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <aside className="w-80 bg-[#0c1622] border-r border-[#192b3c] flex flex-col h-full select-none">
      {/* Mode Switcher: Components vs Dedicated Stacks Space */}
      <div className="p-3 border-b border-[#182b3d] bg-[#0a131d]">
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#112030] rounded-xl border border-[#1d344b]">
          <button
            onClick={() => setSidebarMode('components')}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              sidebarMode === 'components'
                ? 'bg-sky-500 text-gray-950 shadow-sm'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Componentes</span>
          </button>

          <button
            onClick={() => setSidebarMode('stacks')}
            className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              sidebarMode === 'stacks'
                ? 'bg-indigo-500 text-white shadow-sm'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Stacks</span>
            <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-mono ${
              sidebarMode === 'stacks' ? 'bg-white/20 text-white' : 'bg-indigo-500/20 text-indigo-300'
            }`}>
              {AVAILABLE_STACKS.length}
            </span>
          </button>
        </div>
      </div>

      {sidebarMode === 'stacks' ? (
        /* DEDICATED STACKS CATALOG SPACE */
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[#182b3d] flex items-center justify-between">
            <div>
              <h3 className="font-bold text-xs text-gray-100">Atalhos de Stacks Completas</h3>
              <p className="text-[10px] text-gray-400 mt-0.5">
                Instale ou combine arquiteturas prontas em 1 clique
              </p>
            </div>
            <button
              onClick={onOpenStacksModal}
              title="Expandir catálogo de Stacks"
              className="p-1.5 bg-[#132536] hover:bg-[#1b354d] text-gray-300 rounded-lg border border-[#223f5b] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {AVAILABLE_STACKS.map(stack => (
              <div
                key={stack.id}
                className="p-3.5 bg-[#102030] border border-[#1d3852] hover:border-sky-500/50 rounded-xl transition-all shadow-sm space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
                      {stack.badge}
                    </span>
                    <h4 className="font-bold text-xs text-gray-100 mt-1.5">{stack.name}</h4>
                    <p className="text-[10px] text-gray-400 mt-0.5 leading-relaxed">
                      {stack.subtitle}
                    </p>
                  </div>
                  <span className="text-[10px] font-mono text-gray-400 bg-[#0b1622] px-1.5 py-0.5 rounded border border-[#1c354c] shrink-0">
                    {stack.resourceCount}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1">
                  {stack.highlights.map(tag => (
                    <span
                      key={tag}
                      className="text-[9px] font-mono px-1.5 py-0.5 bg-[#0b1622] text-gray-300 rounded border border-[#1b3248]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                <div className="flex gap-1.5 pt-1">
                  <button
                    onClick={() => onApplyStack(stack.id, 'add')}
                    className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 bg-emerald-600/90 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-bold transition-colors cursor-pointer"
                    title="Adicionar esta stack ao canvas mantendo os recursos existentes"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Adicionar</span>
                  </button>
                  <button
                    onClick={() => onApplyStack(stack.id, 'replace')}
                    className="flex items-center justify-center gap-1 py-1.5 px-2.5 bg-[#162b3e] hover:bg-[#1e3a52] text-gray-300 border border-[#244461] rounded-lg text-[11px] font-semibold transition-colors cursor-pointer"
                    title="Carregar substituindo os workloads atuais (mantém nós do cluster)"
                  >
                    <RefreshCw className="w-3 h-3 text-amber-400" />
                    <span>Carregar</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* INDIVIDUAL COMPONENTS PALETTE */
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Category Tabs */}
          <div className="px-3 pt-2.5 pb-2 flex flex-wrap gap-1 border-b border-[#182b3d]">
            {[
              { id: 'all', label: 'Todos' },
              { id: 'observability', label: '📊 Observab.' },
              { id: 'chatops', label: '💬 ChatOps' },
              { id: 'messaging', label: '🐇 RabbitMQ' },
              ...(catalogRegistry.categories || []),
              { id: 'testing', label: '🧪 Testes' },
              { id: 'cluster', label: 'Cluster' },
              { id: 'workload', label: 'Workloads' },
              { id: 'network', label: 'Rede' },
              { id: 'config', label: 'Configs' }
            ].map(cat => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-2 py-1 rounded-md text-[10px] font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  selectedCategory === cat.id
                    ? 'bg-sky-500 text-gray-950 shadow-sm font-bold'
                    : 'text-gray-400 hover:text-gray-200 hover:bg-[#122334]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="p-3 border-b border-[#182b3d]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="Pesquisar componentes..."
                className="w-full bg-[#111f2d] border border-[#20364c] rounded-lg py-1.5 pl-9 pr-3 text-xs text-gray-200 placeholder-gray-500 outline-none focus:border-sky-500 transition-colors"
              />
            </div>
            <div className="mt-2 flex items-center justify-between px-1">
              <span className="text-[10px] text-gray-500 flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-400" />
                Arraste para o canvas
              </span>
              <span className="text-[10px] text-gray-500 font-mono">
                {filteredComponents.length} itens
              </span>
            </div>
          </div>

          {/* Components List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {filteredComponents.map(comp => (
              <div
                key={comp.label}
                draggable
                onDragStart={e => onDragStart(e, comp)}
                className="p-3 bg-[#112130] hover:bg-[#162c40] border border-[#1b344c] hover:border-sky-500/50 rounded-xl cursor-grab active:cursor-grabbing transition-all group shadow-sm hover:shadow-md"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 bg-[#172e42] rounded-lg border border-[#234563] group-hover:border-sky-400/50 transition-colors">
                      {iconComponentMap[comp.icon] || <Box className="w-4 h-4 text-sky-400" />}
                    </div>
                    <div>
                      <h5 className="font-semibold text-xs text-gray-200 group-hover:text-white transition-colors">
                        {comp.label}
                      </h5>
                      <span className="text-[9px] text-gray-500 uppercase font-mono tracking-wider">
                        {comp.category}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-[10px] text-gray-400 mt-2 line-clamp-2 leading-relaxed">
                  {comp.description}
                </p>
              </div>
            ))}

            {filteredComponents.length === 0 && (
              <div className="text-center py-8 text-gray-500 text-xs">
                Nenhum componente encontrado nesta categoria.
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
