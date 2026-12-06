import { describe, it, expect } from 'vitest';
import { Node, Edge } from 'reactflow';
import { compileTopology } from '../compiler';
import { generateSmartEdges } from '../autoConnector';
import { computeAutoLayout } from '../autoLayout';

describe('compiler.ts — Invariantes Críticos', () => {
  it('preserva backendPort real do HTTPRoute sem sobrescrever silenciosamente', () => {
    const nodes: Node[] = [
      {
        id: 'svc-1',
        type: 'custom',
        position: { x: 0, y: 0 },
        data: {
          type: 'service',
          name: 'api-svc',
          namespace: 'default',
          port: 8080,
          targetPort: 8080
        }
      },
      {
        id: 'route-1',
        type: 'custom',
        position: { x: 200, y: 0 },
        data: {
          type: 'httproute',
          name: 'api-route',
          namespace: 'default',
          gatewayName: 'sandbox-gateway',
          gatewayNamespace: 'kgateway-system',
          hostname: 'api.sandbox.local',
          pathPrefix: '/',
          backendService: 'api-svc',
          backendPort: 9999,
          syncedFromCluster: true
        }
      }
    ];
    const edges: Edge[] = [{ id: 'e1', source: 'route-1', target: 'svc-1' }];

    const result = compileTopology(nodes, edges);
    expect(result.yaml).toContain('kind: HTTPRoute');
    expect(result.yaml).toContain('port: 9999');
  });

  it('preserva group gateway.kgateway.dev e kind Backend em HTTPRoute cross-cluster', () => {
    const nodes: Node[] = [
      {
        id: 'xc-route',
        type: 'custom',
        position: { x: 0, y: 0 },
        data: {
          type: 'httproute',
          name: 'mc-to-app2',
          namespace: 'kgateway-system',
          gatewayName: 'sandbox-gateway',
          gatewayNamespace: 'kgateway-system',
          hostname: 'app2.cross.local',
          pathPrefix: '/',
          backendService: 'remote-app2-backend',
          backendGroup: 'gateway.kgateway.dev',
          backendKind: 'Backend',
          isCrossCluster: true
        }
      }
    ];

    const result = compileTopology(nodes, []);
    expect(result.yaml).toContain('group: gateway.kgateway.dev');
    expect(result.yaml).toContain('kind: Backend');
    expect(result.yaml).toContain('name: remote-app2-backend');
  });
});

describe('autoConnector.ts — Paridade Semântica', () => {
  it('conecta Prometheus ao RabbitMQ na porta de métricas :15692', () => {
    const nodes: Node[] = [
      {
        id: 'prom-1',
        type: 'custom',
        position: { x: 0, y: 0 },
        data: { type: 'deployment', name: 'prometheus', namespace: 'monitoring' }
      },
      {
        id: 'rmq-1',
        type: 'custom',
        position: { x: 200, y: 0 },
        data: { type: 'rabbitmq-broker', name: 'rabbitmq-broker', namespace: 'messaging' }
      }
    ];

    const edges = generateSmartEdges(nodes);
    const promToRmq = edges.find(e => e.source === 'prom-1' && e.target === 'rmq-1');
    expect(promToRmq).toBeDefined();
    expect(String(promToRmq?.label || '')).toContain('15692');
  });

  it('conecta HTTPRoute diretamente ao Deployment nativo (gitea-http -> gitea) quando Service está oculto', () => {
    const nodes: Node[] = [
      {
        id: 'gw-1',
        type: 'custom',
        position: { x: 0, y: 0 },
        data: { type: 'gateway', name: 'sandbox-gateway', namespace: 'kgateway-system' }
      },
      {
        id: 'route-gitea',
        type: 'custom',
        position: { x: 100, y: 200 },
        data: {
          type: 'httproute',
          name: 'gitea-http-route',
          namespace: 'gitops-system',
          parentGateway: 'sandbox-gateway',
          backendService: 'gitea-http',
          backendPort: 3000,
          path: '/'
        }
      },
      {
        id: 'dep-gitea',
        type: 'custom',
        position: { x: 300, y: 0 },
        data: { type: 'deployment', name: 'gitea', namespace: 'gitops-system', port: 3000 }
      }
    ];

    const edges = generateSmartEdges(nodes);
    expect(edges.some(e => e.source === 'gw-1' && e.target === 'route-gitea')).toBe(true);
    expect(edges.some(e => e.source === 'route-gitea' && e.target === 'dep-gitea')).toBe(true);
  });

  it('conecta Prometheus a ArgoCD e Gitea automaticamente em combinação Observabilidade + GitOps', () => {
    const nodes: Node[] = [
      { id: 'prom-1', type: 'custom', position: { x: 0, y: 0 }, data: { type: 'deployment', name: 'prometheus', namespace: 'monitoring' } },
      { id: 'gitea-1', type: 'custom', position: { x: 200, y: 0 }, data: { type: 'deployment', name: 'gitea', namespace: 'gitops-system' } },
      { id: 'argo-1', type: 'custom', position: { x: 400, y: 0 }, data: { type: 'deployment', name: 'argocd-server', namespace: 'argocd' } }
    ];
    const edges = generateSmartEdges(nodes);
    expect(edges.some(e => e.source === 'gitea-1' && e.target === 'argo-1')).toBe(true);
    expect(edges.some(e => e.source === 'prom-1' && e.target === 'argo-1')).toBe(true);
    expect(edges.some(e => e.source === 'prom-1' && e.target === 'gitea-1')).toBe(true);
  });
});

describe('autoLayout.ts — Organização Semântica sem Colisão', () => {
  it('separa stacks em faixas distintas, alinha Gateway -> HTTPRoute -> Workload sem sobreposição', () => {
    const nodes: Node[] = [
      { id: 'cp', type: 'custom', position: { x: 0, y: 0 }, data: { type: 'control-plane', name: 'cp' } },
      { id: 'gw', type: 'custom', position: { x: 0, y: 0 }, data: { type: 'gateway', name: 'sandbox-gateway', namespace: 'kgateway-system' } },
      { id: 'r1', type: 'custom', position: { x: 0, y: 0 }, data: { type: 'httproute', name: 'gitea-http-route', namespace: 'gitops-system' } },
      { id: 'gitea', type: 'custom', position: { x: 0, y: 0 }, data: { type: 'deployment', name: 'gitea', namespace: 'gitops-system' } },
      { id: 'rc', type: 'custom', position: { x: 0, y: 0 }, data: { type: 'deployment', name: 'rocketchat', namespace: 'chatops' } },
      { id: 'mongo', type: 'custom', position: { x: 0, y: 0 }, data: { type: 'deployment', name: 'mongodb', namespace: 'chatops' } }
    ];
    const edges: Edge[] = [
      { id: 'e1', source: 'gw', target: 'r1' },
      { id: 'e2', source: 'r1', target: 'gitea' }
    ];

    const laidOut = computeAutoLayout(nodes, edges);
    const byId = Object.fromEntries(laidOut.map(n => [n.id, n.position]));

    // Gateway à esquerda da HTTPRoute, HTTPRoute à esquerda do Deployment
    expect(byId.gw.x).toBeLessThan(byId.r1.x);
    expect(byId.r1.x).toBeLessThan(byId.gitea.x);
    // Stack ChatOps separada verticalmente da Stack GitOps
    expect(byId.rc.y).toBeGreaterThan(byId.gitea.y);
    // Zero colisão exata entre quaisquer 2 cards
    const coords = laidOut.map(n => `${n.position.x},${n.position.y}`);
    expect(new Set(coords).size).toBe(laidOut.length);
  });
});
