import { Node, Edge } from 'reactflow';

const COL_GAP = 330;
const ROW_GAP = 195;
const STACK_GAP = 135;

const getStackKey = (node: Node): string => {
  const type = String(node.data?.type || '').toLowerCase();
  const ns = String(node.data?.namespace || 'default').toLowerCase();
  const name = String(node.data?.name || '').toLowerCase();

  if (type === 'control-plane' || type === 'worker-nodes' || type === 'gateway') {
    return '__cluster_core__';
  }
  if (ns === 'gitops-system' || ns === 'argocd' || name === 'gitea' || name === 'argocd-server') {
    return 'gitops';
  }
  if (ns === 'chatops' || name.includes('rocketchat') || name.includes('mongo')) {
    return 'chatops';
  }
  if (
    ns === 'monitoring' ||
    type === 'prometheusrule' ||
    type === 'recordingrule' ||
    name.includes('prometheus') ||
    name.includes('grafana') ||
    name.includes('alertmanager')
  ) {
    return 'observability';
  }
  if (ns === 'messaging' || type.startsWith('rabbitmq-') || name.includes('rabbit')) {
    return 'messaging';
  }
  if (ns !== 'default') {
    return `ns:${ns}`;
  }
  return 'independent';
};

const getStackOrder = (stackKey: string): number => {
  switch (stackKey) {
    case 'gitops':
      return 1;
    case 'chatops':
      return 2;
    case 'observability':
      return 3;
    case 'messaging':
      return 4;
    case 'independent':
      return 99;
    default:
      return 50;
  }
};

/**
 * Column layer inside a stack (left -> right data flow to minimize edge crossings):
 * 0: Entry / Routing (HTTPRoute, Ingress)
 * 1: Services (Service, Headless Service)
 * 2: Workloads (Deployment, StatefulSet, Pod, RabbitMQ Broker, Test Pod)
 * 3: Configs & Auxiliary Entities (ConfigMap, Secret, Rules, Webhooks, RabbitMQ VHosts/Users/Exchanges/Queues/Policies)
 */
const getLayerColumn = (node: Node): number => {
  const type = String(node.data?.type || '').toLowerCase();
  if (type === 'httproute' || type === 'ingress') return 0;
  if (type === 'service' || type === 'headless-service') return 1;
  if (
    type === 'deployment' ||
    type === 'statefulset' ||
    type === 'pod' ||
    type === 'rabbitmq-broker' ||
    type === 'test-pod'
  ) {
    return 2;
  }
  return 3;
};

/**
 * Pure semantic swimlane + barycentric layered layout engine:
 * - Groups cards into clean horizontal swimlanes per Stack (with generous spacing between stacks and independent resources)
 * - Orders cards left-to-right by Kubernetes data flow (Gateway -> HTTPRoute -> Service -> Workload -> Configs)
 * - Uses barycentric neighbor sorting within each column to minimize edge crossings
 * - Guarantees zero card overlap
 */
export function computeAutoLayout(nodes: Node[], edges: Edge[]): Node[] {
  if (!nodes || nodes.length === 0) return [];

  // Build undirected adjacency map for barycentric alignment
  const neighbors = new Map<string, Set<string>>();
  nodes.forEach(n => neighbors.set(n.id, new Set()));
  edges.forEach(e => {
    neighbors.get(e.source)?.add(e.target);
    neighbors.get(e.target)?.add(e.source);
  });

  const positions = new Map<string, { x: number; y: number }>();

  // 1. Separate Cluster Core (left anchor column) from Stack swimlanes
  const coreNodes = nodes.filter(n => getStackKey(n) === '__cluster_core__');
  const nonCoreNodes = nodes.filter(n => getStackKey(n) !== '__cluster_core__');

  // Group non-core nodes by stack
  const stackMap = new Map<string, Node[]>();
  nonCoreNodes.forEach(n => {
    const key = getStackKey(n);
    if (!stackMap.has(key)) stackMap.set(key, []);
    stackMap.get(key)!.push(n);
  });

  const sortedStacks = Array.from(stackMap.entries()).sort(([a], [b]) => {
    const diff = getStackOrder(a) - getStackOrder(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });

  // 2. Layout each Stack swimlane top-to-bottom with generous STACK_GAP
  const stackStartX = coreNodes.length > 0 ? 400 : 60;
  let currentY = 60;

  sortedStacks.forEach(([, stackNodes]) => {
    // Partition stack nodes into non-empty layer columns
    const colBuckets = new Map<number, Node[]>();
    stackNodes.forEach(n => {
      const col = getLayerColumn(n);
      if (!colBuckets.has(col)) colBuckets.set(col, []);
      colBuckets.get(col)!.push(n);
    });

    const activeCols = Array.from(colBuckets.keys()).sort((a, b) => a - b);
    const localY = new Map<string, number>();
    let maxColHeight = 0;

    activeCols.forEach((colKey, visualColIdx) => {
      const colNodes = colBuckets.get(colKey)!;

      // Barycentric sort: align each node near the average Y of already-placed neighbors!
      colNodes.sort((a, b) => {
        const avgNeighborY = (id: string): number => {
          const placedYs: number[] = [];
          neighbors.get(id)?.forEach(nid => {
            if (localY.has(nid)) placedYs.push(localY.get(nid)!);
          });
          if (placedYs.length === 0) return Number.POSITIVE_INFINITY;
          return placedYs.reduce((acc, v) => acc + v, 0) / placedYs.length;
        };
        const ay = avgNeighborY(a.id);
        const by = avgNeighborY(b.id);
        if (ay !== by) return ay - by;
        return String(a.data?.name || a.id).localeCompare(String(b.data?.name || b.id));
      });

      const x = stackStartX + visualColIdx * COL_GAP;
      let prevY = currentY - ROW_GAP;

      colNodes.forEach((node, rowIdx) => {
        // Try to match neighbor's Y if it doesn't collide with previous node in this column
        const placedYs: number[] = [];
        neighbors.get(node.id)?.forEach(nid => {
          if (localY.has(nid)) placedYs.push(localY.get(nid)!);
        });
        const idealY =
          placedYs.length > 0
            ? Math.round(placedYs.reduce((acc, v) => acc + v, 0) / placedYs.length)
            : currentY + rowIdx * ROW_GAP;

        const y = Math.max(currentY, Math.max(idealY, prevY + ROW_GAP));
        prevY = y;
        localY.set(node.id, y);
        positions.set(node.id, { x, y });
      });

      const colBottom = prevY + ROW_GAP - currentY;
      if (colBottom > maxColHeight) maxColHeight = colBottom;
    });

    currentY += Math.max(ROW_GAP, maxColHeight) + STACK_GAP;
  });

  // 3. Place Cluster Core column (x = 40), centering Gateway vertically next to its HTTPRoutes!
  const cpNodes = coreNodes.filter(n => n.data?.type === 'control-plane');
  const wkNodes = coreNodes.filter(n => n.data?.type === 'worker-nodes');
  const gwNodes = coreNodes.filter(n => n.data?.type === 'gateway');

  let coreY = 60;
  [...cpNodes, ...wkNodes].forEach(n => {
    positions.set(n.id, { x: 40, y: coreY });
    coreY += ROW_GAP;
  });

  gwNodes.forEach(gw => {
    const routeYs: number[] = [];
    neighbors.get(gw.id)?.forEach(nid => {
      const pos = positions.get(nid);
      if (pos) routeYs.push(pos.y);
    });
    const idealGwY =
      routeYs.length > 0
        ? Math.round(routeYs.reduce((acc, v) => acc + v, 0) / routeYs.length)
        : coreY;
    const y = Math.max(coreY, idealGwY);
    positions.set(gw.id, { x: 40, y });
    coreY = y + ROW_GAP;
  });

  return nodes.map(n => {
    const pos = positions.get(n.id);
    return pos ? { ...n, position: pos } : n;
  });
}
