import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import {
  gitopsService,
  GITOPS_NAMESPACE,
  GITEA_USER,
  GITEA_PASS,
  GITEA_REPO,
  ARGOCD_APP_NAME,
  ARGOCD_NAMESPACE
} from './gitopsService.js';

const execAsync = promisify(exec);

const GATEWAY_API_CRD_URL =
  'https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.4.0/standard-install.yaml';
const KGATEWAY_VERSION = 'v2.5.2';
const KGATEWAY_NAMESPACE = 'kgateway-system';
const DEFAULT_GATEWAY_NAME = 'sandbox-gateway';

export class ClusterService {
  constructor() {
    this.activeCluster = null;
    this.topologiesDir = path.resolve('./data/topologies');
    this.portForwards = new Map();
    this.init();
  }

  async init() {
    try {
      await fs.mkdir(this.topologiesDir, { recursive: true });
    } catch (err) {
      console.error('Failed to create topologies dir:', err);
    }
  }

  async checkEnvironment() {
    const checks = {
      docker: false,
      kind: false,
      kubectl: false,
      helm: false,
      dockerDetails: ''
    };

    try {
      const { stdout } = await execAsync('docker info --format "{{.ServerVersion}}"');
      checks.docker = true;
      checks.dockerDetails = stdout.trim();
    } catch (err) {
      checks.dockerDetails = err.message;
    }

    try {
      await execAsync('kind version');
      checks.kind = true;
    } catch {}

    try {
      await execAsync('kubectl version --client=true');
      checks.kubectl = true;
    } catch {}

    try {
      await execAsync('helm version --short');
      checks.helm = true;
    } catch {}

    return checks;
  }

  async listClusters() {
    try {
      const { stdout } = await execAsync('kind get clusters');
      const clusters = stdout
        .split('\n')
        .map(c => c.trim())
        .filter(Boolean);

      const clusterDetails = await Promise.all(
        clusters.map(async name => {
          let status = 'Unknown';
          let nodes = [];
          let kgatewayInstalled = false;
          let gitopsInstalled = false;
          try {
            const { stdout: nodesOutput } = await execAsync(
              `kubectl get nodes --context kind-${name} -o json`
            );
            const nodesData = JSON.parse(nodesOutput);
            nodes = (nodesData.items || []).map(item => ({
              name: item.metadata.name,
              status: item.status.conditions?.find(c => c.type === 'Ready')?.status === 'True' ? 'Ready' : 'NotReady',
              roles: Object.keys(item.metadata.labels || {})
                .filter(l => l.startsWith('node-role.kubernetes.io/'))
                .map(l => l.replace('node-role.kubernetes.io/', '')),
              kubeletVersion: item.status.nodeInfo?.kubeletVersion
            }));
            status = 'Running';

            try {
              await execAsync(`kubectl get gatewayclass kgateway --context kind-${name} -o name`);
              kgatewayInstalled = true;
            } catch {
              kgatewayInstalled = false;
            }

            try {
              const gStatus = await gitopsService.getGitOpsStatus(name);
              gitopsInstalled = Boolean(gStatus.installed);
            } catch {
              gitopsInstalled = false;
            }
          } catch {
            status = 'Degraded / Unreachable';
          }

          return {
            name,
            context: `kind-${name}`,
            status,
            nodes,
            kgatewayInstalled,
            gitopsInstalled,
            isActive: this.activeCluster === name
          };
        })
      );

      // Auto-set active if only one and none active
      if (!this.activeCluster && clusterDetails.length > 0) {
        this.activeCluster = clusterDetails[0].name;
        clusterDetails[0].isActive = true;
      }

      return clusterDetails;
    } catch (err) {
      console.warn('Error listing kind clusters:', err.message);
      return [];
    }
  }

  async createCluster(name, options = {}) {
    if (!name || !/^[a-z0-9-]+$/.test(name)) {
      throw new Error('Nome de cluster inválido. Use apenas letras minúsculas, números e traços.');
    }

    const { workers = 1, configYaml = null, installKgateway = true, installGitOps = true } = options;
    let configArgs = '';

    if (configYaml) {
      const tmpConfigPath = `/tmp/kind-config-${name}-${Date.now()}.yaml`;
      await fs.writeFile(tmpConfigPath, configYaml, 'utf-8');
      configArgs = `--config ${tmpConfigPath}`;
    } else if (workers > 1) {
      const tmpConfigPath = `/tmp/kind-config-${name}-${Date.now()}.yaml`;
      const config = [
        'kind: Cluster',
        'apiVersion: kind.x-k8s.io/v1alpha4',
        'nodes:',
        '  - role: control-plane'
      ];
      for (let i = 0; i < workers; i++) {
        config.push('  - role: worker');
      }
      await fs.writeFile(tmpConfigPath, config.join('\n'), 'utf-8');
      configArgs = `--config ${tmpConfigPath}`;
    }

    const cmd = `kind create cluster --name ${name} ${configArgs}`;
    const { stdout, stderr } = await execAsync(cmd, { maxBuffer: 10 * 1024 * 1024 });
    this.activeCluster = name;

    let kgatewayResult = null;
    if (installKgateway) {
      try {
        kgatewayResult = await this.installKgateway(name);
      } catch (gwErr) {
        console.error(`[kgateway] Falha na instalação automática no cluster '${name}':`, gwErr.message);
        kgatewayResult = {
          installed: false,
          error: gwErr.message
        };
      }
    }

    let gitopsResult = null;
    if (installGitOps) {
      try {
        gitopsResult = await gitopsService.installGitOps(name);
      } catch (gitErr) {
        console.error(`[gitops] Falha na instalação automática no cluster '${name}':`, gitErr.message);
        gitopsResult = {
          installed: false,
          error: gitErr.message
        };
      }
    }

    const addons = [];
    if (kgatewayResult?.installed) addons.push(`kgateway (${KGATEWAY_VERSION})`);
    if (gitopsResult?.installed) addons.push('GitOps (Gitea + ArgoCD)');

    return {
      success: true,
      message: addons.length > 0
        ? `Cluster '${name}' criado com ${addons.join(' + ')} pronto!`
        : `Cluster '${name}' criado com sucesso!`,
      kgateway: kgatewayResult,
      gitops: gitopsResult,
      output: stdout || stderr
    };
  }

  async installKgateway(clusterName) {
    const targetCluster = clusterName || this.activeCluster;
    if (!targetCluster) {
      throw new Error('Nome do cluster é obrigatório para instalar o kgateway.');
    }

    const context = `kind-${targetCluster}`;
    const logs = [];

    // 1. Instalar Kubernetes Gateway API CRDs (canal standard)
    const { stdout: crdOut } = await execAsync(
      `kubectl apply --server-side --context ${context} -f ${GATEWAY_API_CRD_URL}`,
      { maxBuffer: 10 * 1024 * 1024 }
    );
    logs.push(crdOut.trim());

    // 2. Instalar kgateway-crds via Helm OCI
    const { stdout: kgCrdOut } = await execAsync(
      `helm upgrade -i kgateway-crds oci://cr.kgateway.dev/kgateway-dev/charts/kgateway-crds --kube-context ${context} --create-namespace --namespace ${KGATEWAY_NAMESPACE} --version ${KGATEWAY_VERSION}`,
      { maxBuffer: 10 * 1024 * 1024 }
    );
    logs.push(kgCrdOut.trim());

    // 3. Instalar kgateway Control Plane via Helm OCI
    const { stdout: kgOut } = await execAsync(
      `helm upgrade -i kgateway oci://cr.kgateway.dev/kgateway-dev/charts/kgateway --kube-context ${context} --create-namespace --namespace ${KGATEWAY_NAMESPACE} --version ${KGATEWAY_VERSION} --wait --timeout 180s`,
      { maxBuffer: 10 * 1024 * 1024 }
    );
    logs.push(kgOut.trim());

    // 4. Provisionar Gateway padrão pronto para aceitar HTTPRoutes de qualquer namespace
    const defaultGatewayYaml = `apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: ${DEFAULT_GATEWAY_NAME}
  namespace: ${KGATEWAY_NAMESPACE}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
spec:
  gatewayClassName: kgateway
  listeners:
    - name: http
      protocol: HTTP
      port: 80
      allowedRoutes:
        namespaces:
          from: All
`;
    const gwApply = await this.deployManifests(targetCluster, defaultGatewayYaml);
    logs.push((gwApply.output || '').trim());

    return {
      installed: true,
      version: KGATEWAY_VERSION,
      gatewayName: DEFAULT_GATEWAY_NAME,
      namespace: KGATEWAY_NAMESPACE,
      gatewayClassName: 'kgateway',
      logs: logs.filter(Boolean).join('\n')
    };
  }

  async deleteCluster(name) {
    if (!name) throw new Error('Nome do cluster é obrigatório.');
    const cmd = `kind delete cluster --name ${name}`;
    const { stdout, stderr } = await execAsync(cmd);

    if (this.activeCluster === name) {
      this.activeCluster = null;
    }

    return {
      success: true,
      message: `Cluster '${name}' excluído com sucesso.`,
      output: stdout || stderr
    };
  }

  setActiveCluster(name) {
    this.activeCluster = name;
    return { activeCluster: this.activeCluster };
  }

  async deployManifests(clusterName, manifestsYaml) {
    const targetCluster = clusterName || this.activeCluster;
    if (!targetCluster) {
      throw new Error('Nenhum cluster ativo selecionado para deploy.');
    }

    const context = `kind-${targetCluster}`;
    
    return new Promise((resolve, reject) => {
      const child = spawn('kubectl', ['apply', '--context', context, '-f', '-']);
      let stdout = '';
      let stderr = '';

      child.stdout.on('data', data => (stdout += data.toString()));
      child.stderr.on('data', data => (stderr += data.toString()));

      child.on('close', code => {
        if (code === 0) {
          resolve({
            success: true,
            cluster: targetCluster,
            output: stdout,
            details: stdout.trim().split('\n')
          });
        } else {
          reject(new Error(`Falha no deploy (código ${code}): ${stderr || stdout}`));
        }
      });

      child.stdin.write(manifestsYaml);
      child.stdin.end();
    });
  }

  async getClusterResources(clusterName, namespace = 'all') {
    const targetCluster = clusterName || this.activeCluster;
    if (!targetCluster) return { nodes: [], items: [], namespaces: [] };

    const context = `kind-${targetCluster}`;
    const ignoredNamespaces = new Set([
      'kube-system',
      'kube-public',
      'kube-node-lease',
      'local-path-storage',
      'sandbox-audit',
      KGATEWAY_NAMESPACE,
      ARGOCD_NAMESPACE,
      GITOPS_NAMESPACE
    ]);

    try {
      // 1. Get Real Cluster Nodes
      let nodes = [];
      try {
        const { stdout: nodesOut } = await execAsync(`kubectl get nodes --context ${context} -o json`);
        const nodesData = JSON.parse(nodesOut);
        nodes = (nodesData.items || []).map(item => ({
          name: item.metadata.name,
          roles: Object.keys(item.metadata.labels || {})
            .filter(l => l.startsWith('node-role.kubernetes.io/'))
            .map(l => l.replace('node-role.kubernetes.io/', '')),
          status: item.status.conditions?.find(c => c.type === 'Ready')?.status === 'True' ? 'Ready' : 'NotReady',
          cpu: item.status.capacity?.cpu || '4',
          memory: item.status.capacity?.memory || '8Gi',
          kubeletVersion: item.status.nodeInfo?.kubeletVersion || ''
        }));
      } catch (e) {
        console.warn('Erro ao obter nós:', e.message);
      }

      // 2. Get User Namespaces + All Real Cluster Namespaces (so Plan Diff never marks existing addons as '+ create')
      let namespaces = [];
      let allNamespaces = [];
      try {
        const { stdout: nsOut } = await execAsync(`kubectl get namespaces --context ${context} -o json`);
        const nsData = JSON.parse(nsOut);
        allNamespaces = (nsData.items || []).map(ns => ns.metadata.name);
        namespaces = allNamespaces.filter(name => !ignoredNamespaces.has(name));
      } catch (e) {
        console.warn('Erro ao obter namespaces:', e.message);
      }

      // 3. Query all relevant resources across target namespace(s)
      const nsArg = !namespace || namespace === 'all' ? '-A' : `-n ${namespace}`;
      const { stdout: resOut } = await execAsync(
        `kubectl get deployments,statefulsets,services,configmaps,secrets,ingresses,pods ${nsArg} --context ${context} -o json`,
        { maxBuffer: 10 * 1024 * 1024 }
      );
      const data = JSON.parse(resOut);
      const items = (data.items || [])
        .filter(item => {
          const ns = item.metadata?.namespace;
          if (ignoredNamespaces.has(ns)) return false;
          if (item.kind === 'Service' && item.metadata.name === 'kubernetes') return false;
          if (item.kind === 'ConfigMap' && item.metadata.name.startsWith('kube-root-ca')) return false;
          if (item.kind === 'Secret' && item.type === 'kubernetes.io/service-account-token') return false;
          // Exclude pods managed by ReplicaSet/StatefulSet/DaemonSet/Job to avoid duplicating Deployment cards
          if (item.kind === 'Pod' && Array.isArray(item.metadata?.ownerReferences) && item.metadata.ownerReferences.length > 0) {
            return false;
          }
          return true;
        })
        .map(item => ({
          kind: item.kind,
          name: item.metadata.name,
          namespace: item.metadata.namespace,
          labels: item.metadata.labels || {},
          annotations: item.metadata.annotations || {},
          spec: item.spec,
          data: item.data,
          status:
            item.status?.phase ||
            (item.kind === 'Deployment' || item.kind === 'StatefulSet'
              ? `${item.status?.readyReplicas || 0}/${item.spec?.replicas || 1} Ready`
              : 'Active'),
          health:
            (item.kind === 'Deployment' || item.kind === 'StatefulSet') &&
            (item.spec?.replicas ?? 1) > 0 &&
            (item.status?.readyReplicas || 0) < (item.spec?.replicas || 1)
              ? 'error'
              : 'ok',
          healthReason:
            (item.kind === 'Deployment' || item.kind === 'StatefulSet') &&
            (item.spec?.replicas ?? 1) > 0 &&
            (item.status?.readyReplicas || 0) < (item.spec?.replicas || 1)
              ? `Apenas ${item.status?.readyReplicas || 0}/${item.spec?.replicas || 1} réplica(s) pronta(s) no cluster.`
              : ''
        }));

      // 4. Query Gateway API resources (Gateway & HTTPRoute) across namespaces (including kgateway-system)
      try {
        const { stdout: gwOut } = await execAsync(
          `kubectl get gateways.gateway.networking.k8s.io,httproutes.gateway.networking.k8s.io ${nsArg} --context ${context} -o json`,
          { maxBuffer: 5 * 1024 * 1024 }
        );
        const gwData = JSON.parse(gwOut);
        for (const gwItem of gwData.items || []) {
          let health = 'ok';
          let healthReason = '';
          let statusStr = 'Active';

          if (gwItem.kind === 'HTTPRoute') {
            const parentConds = (gwItem.status?.parents || []).flatMap(p => p.conditions || []);
            const badCond = parentConds.find(c => (c.type === 'ResolvedRefs' || c.type === 'Accepted') && c.status !== 'True');
            if (badCond) {
              health = 'error';
              healthReason = badCond.message || `${badCond.type}=${badCond.status} (${badCond.reason || 'Error'})`;
              statusStr = `BROKEN: ${badCond.type}=${badCond.status}`;
            } else if (parentConds.length > 0) {
              statusStr = 'Accepted: True';
            }
          } else {
            const conds = gwItem.status?.conditions || [];
            const badCond = conds.find(c => (c.type === 'Programmed' || c.type === 'Accepted') && c.status !== 'True');
            const okCond = conds.find(c => (c.type === 'Programmed' || c.type === 'Accepted') && c.status === 'True');
            if (badCond) {
              health = 'error';
              healthReason = badCond.message || `${badCond.type}=${badCond.status}`;
              statusStr = `BROKEN: ${badCond.type}=${badCond.status}`;
            } else if (okCond) {
              statusStr = `${okCond.type}: True`;
            }
          }

          items.push({
            kind: gwItem.kind,
            name: gwItem.metadata.name,
            namespace: gwItem.metadata.namespace,
            labels: gwItem.metadata.labels || {},
            annotations: gwItem.metadata.annotations || {},
            spec: gwItem.spec,
            status: statusStr,
            health,
            healthReason
          });
        }
      } catch {
        // Cluster sem CRDs da Gateway API instalados — ignora silenciosamente
      }

      // 5. Query Native GitOps Summary Resources (1 clean card for Gitea + 1 clean card for ArgoCD, hiding ~30 internal plumbing objects)
      const nativeGitOpsTargets = [
        { ns: GITOPS_NAMESPACE, name: 'gitea', role: 'gitea' },
        { ns: ARGOCD_NAMESPACE, name: 'argocd-server', role: 'argocd' }
      ];
      for (const target of nativeGitOpsTargets) {
        if (namespace !== 'all' && namespace !== target.ns) continue;
        try {
          const { stdout: depOut } = await execAsync(
            `kubectl get deployment ${target.name} -n ${target.ns} --context ${context} -o json`
          );
          const dep = JSON.parse(depOut);
          const ready = dep.status?.readyReplicas || 0;
          const desired = dep.spec?.replicas || 1;
          items.push({
            kind: 'Deployment',
            name: dep.metadata.name,
            namespace: dep.metadata.namespace,
            labels: {
              ...(dep.metadata.labels || {}),
              'sandbox.io/native-addon': target.role
            },
            annotations: dep.metadata.annotations || {},
            spec: dep.spec,
            status: `${ready}/${desired} Ready`,
            health: ready < desired ? 'warn' : 'ok',
            healthReason:
              ready < desired
                ? `Apenas ${ready}/${desired} réplica(s) pronta(s) no cluster.`
                : ''
          });
        } catch {
          // Addon GitOps não instalado neste cluster
        }
      }

      return {
        cluster: targetCluster,
        namespace,
        namespaces,
        allNamespaces,
        nodes,
        items
      };
    } catch (err) {
      return { cluster: targetCluster, namespaces: [], nodes: [], items: [], error: err.message };
    }
  }

  async getLogs(clusterName, { namespace = 'default', target = '' }) {
    const targetCluster = clusterName || this.activeCluster;
    if (!targetCluster) {
      return { exists: false, target, namespace, logs: '', reason: 'Nenhum cluster ativo selecionado.' };
    }
    const context = `kind-${targetCluster}`;
    const attempts = [
      `kubectl logs deployment/${target} -n ${namespace} --context ${context} --tail=100`,
      `kubectl logs pod/${target} -n ${namespace} --context ${context} --tail=100`,
      `kubectl logs -l app=${target} -n ${namespace} --context ${context} --tail=100 --all-containers=true`,
      `kubectl logs -l gateway.networking.k8s.io/gateway-name=${target} -n ${namespace} --context ${context} --tail=100 --all-containers=true`
    ];

    for (const cmd of attempts) {
      try {
        const res = await execAsync(cmd, { maxBuffer: 5 * 1024 * 1024 });
        const rawOut = (res.stdout || res.stderr || '').trim();
        // -l selector returns exit 0 with empty stdout or "No resources found" when no pods match
        if (cmd.includes(' -l ') && (!rawOut || /no resources found/i.test(rawOut))) continue;
        // Strip ANSI escape codes for clean UI rendering
        const out = rawOut.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
        return {
          exists: true,
          target,
          namespace,
          logs: out || '(O recurso está rodando no cluster, mas ainda não emitiu linhas de log.)'
        };
      } catch {
        // try next strategy
      }
    }

    // Check if the resource actually exists as a non-pod object (Service, ConfigMap, Secret, HTTPRoute, Gateway, RabbitMQ definitions)
    const nonPodChecks = [
      { kind: 'Service', cmd: `kubectl get service/${target} -n ${namespace} --context ${context} -o name` },
      { kind: 'ConfigMap', cmd: `kubectl get configmap/${target} -n ${namespace} --context ${context} -o name` },
      { kind: 'Secret', cmd: `kubectl get secret/${target} -n ${namespace} --context ${context} -o name` },
      { kind: 'HTTPRoute', cmd: `kubectl get httproute.gateway.networking.k8s.io/${target} -n ${namespace} --context ${context} -o name` },
      { kind: 'Gateway', cmd: `kubectl get gateway.gateway.networking.k8s.io/${target} -n ${namespace} --context ${context} -o name` },
      { kind: 'ConfigMap (rabbitmq-broker-definitions)', cmd: `kubectl get configmap/rabbitmq-broker-definitions -n ${namespace} --context ${context} -o name` },
      { kind: 'ConfigMap (rabbitmq-definitions)', cmd: `kubectl get configmap/rabbitmq-definitions -n ${namespace} --context ${context} -o name` }
    ];
    for (const chk of nonPodChecks) {
      if (chk.kind.includes('definitions') && !String(target).toLowerCase().startsWith('rabbitmq-')) continue;
      try {
        await execAsync(chk.cmd);
        return {
          exists: false,
          resourceExists: true,
          resourceKind: chk.kind,
          target,
          namespace,
          logs: '',
          reason: `O recurso '${namespace}/${target}' EXISTE no cluster como ${chk.kind}, porém este tipo de objeto Kubernetes não gera logs de container. Consulte a aba Describe para inspecionar seu estado e eventos.`
        };
      } catch {
        // not this kind
      }
    }

    return {
      exists: false,
      resourceExists: false,
      target,
      namespace,
      logs: '',
      reason: `O recurso '${namespace}/${target}' ainda não existe no cluster '${targetCluster}'. Aplique no cluster primeiro.`
    };
  }

  async describeResource(clusterName, { namespace = 'default', target = '', nodeType = '' }) {
    const targetCluster = clusterName || this.activeCluster;
    if (!targetCluster) {
      return { exists: false, target, namespace, describe: '', reason: 'Nenhum cluster ativo selecionado.' };
    }
    const context = `kind-${targetCluster}`;
    const typeLower = String(nodeType || '').toLowerCase();

    const kindMap = {
      deployment: ['deployment', 'pod'],
      'test-pod': ['deployment', 'service', 'pod'],
      'rabbitmq-broker': ['deployment', 'service'],
      service: ['service'],
      'headless-service': ['service'],
      configmap: ['configmap'],
      secret: ['secret'],
      gateway: ['gateway.gateway.networking.k8s.io'],
      httproute: ['httproute.gateway.networking.k8s.io'],
      ingress: ['ingress'],
      pod: ['pod'],
      prometheusrule: ['configmap'],
      recordingrule: ['configmap'],
      'rocketchat-webhook': ['configmap']
    };

    const isRabbitEntity = ['rabbitmq-vhost', 'rabbitmq-exchange', 'rabbitmq-queue', 'rabbitmq-policy', 'rabbitmq-user'].includes(typeLower);
    const effectiveTarget = isRabbitEntity ? 'rabbitmq-broker-definitions' : target;
    const candidates = isRabbitEntity
      ? ['configmap']
      : kindMap[typeLower] || ['deployment', 'service', 'configmap', 'secret', 'gateway.gateway.networking.k8s.io', 'httproute.gateway.networking.k8s.io', 'pod'];

    for (const k of candidates) {
      try {
        const { stdout } = await execAsync(
          `kubectl describe ${k}/${effectiveTarget} -n ${namespace} --context ${context}`,
          { maxBuffer: 5 * 1024 * 1024 }
        );
        const clean = (stdout || '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').trim();
        if (clean) {
          return {
            exists: true,
            kind: k,
            target: effectiveTarget,
            namespace,
            describe: clean
          };
        }
      } catch {
        // try next kind
      }
    }

    return {
      exists: false,
      target,
      namespace,
      describe: '',
      reason: `O recurso '${namespace}/${target}' ainda não existe no cluster '${targetCluster}'. Aplique no cluster primeiro.`
    };
  }

  async getNetworkDetails(clusterName, { namespace = 'default', serviceName = '' }) {
    const targetCluster = clusterName || this.activeCluster;
    const context = `kind-${targetCluster}`;
    try {
      const { stdout: svcOut } = await execAsync(`kubectl get svc ${serviceName} -n ${namespace} --context ${context} -o json`);
      const svc = JSON.parse(svcOut);

      let endpoints = [];
      try {
        const { stdout: epOut } = await execAsync(`kubectl get endpoints ${serviceName} -n ${namespace} --context ${context} -o json`);
        const epData = JSON.parse(epOut);
        endpoints = (epData.subsets || []).flatMap(s => (s.addresses || []).map(a => a.ip));
      } catch {}

      return {
        name: serviceName,
        namespace,
        clusterIP: svc.spec.clusterIP,
        type: svc.spec.type,
        ports: svc.spec.ports || [],
        endpoints,
        selector: svc.spec.selector || {}
      };
    } catch (err) {
      return { error: err.message };
    }
  }

  async scaleDeployment(clusterName, { namespace = 'default', deploymentName = '', replicas = 1 }) {
    const targetCluster = clusterName || this.activeCluster;
    const context = `kind-${targetCluster}`;
    try {
      const { stdout } = await execAsync(
        `kubectl scale deployment ${deploymentName} --replicas=${replicas} -n ${namespace} --context ${context}`
      );
      return {
        success: true,
        message: stdout.trim(),
        deployment: deploymentName,
        replicas
      };
    } catch (err) {
      throw new Error(`Falha ao escalar deployment: ${err.message}`);
    }
  }

  async getConfigDetails(clusterName, { namespace = 'default', configName = '', kind = 'configmap' }) {
    const targetCluster = clusterName || this.activeCluster;
    const context = `kind-${targetCluster}`;
    try {
      const resource = kind.toLowerCase() === 'secret' ? 'secret' : 'configmap';
      const { stdout } = await execAsync(`kubectl get ${resource} ${configName} -n ${namespace} --context ${context} -o json`);
      const data = JSON.parse(stdout);
      return {
        name: configName,
        namespace,
        kind: data.kind,
        entries: data.data || {}
      };
    } catch (err) {
      return { error: err.message };
    }
  }

  async probeHttpUrl(url) {
    if (!url || !url.startsWith('http')) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1400);
    try {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal });
      clearTimeout(timer);
      return res.status < 500;
    } catch {
      clearTimeout(timer);
      return false;
    }
  }

  async getClusterEndpoints(clusterName) {
    const targetCluster = clusterName || this.activeCluster;
    if (!targetCluster) return { cluster: null, nodeIp: null, endpoints: [] };
    const context = `kind-${targetCluster}`;
    const ignoredNs = new Set(['kube-system', 'kube-public', 'kube-node-lease', 'local-path-storage', 'sandbox-audit']);

    try {
      const bigBuf = { maxBuffer: 20 * 1024 * 1024 };
      const [nodesOut, svcsOut, depsOut, cmsOut, secretsOut] = await Promise.all([
        execAsync(`kubectl get nodes --context ${context} -o json`, bigBuf).catch(() => ({ stdout: '{}' })),
        execAsync(`kubectl get svc -A --context ${context} -o json`, bigBuf).catch(() => ({ stdout: '{}' })),
        execAsync(`kubectl get deployments -A --context ${context} -o json`, bigBuf).catch(() => ({ stdout: '{}' })),
        execAsync(`kubectl get configmaps -A --context ${context} -o json`, bigBuf).catch(() => ({ stdout: '{}' })),
        execAsync(`kubectl get secrets -A --context ${context} -o json`, bigBuf).catch(() => ({ stdout: '{}' }))
      ]);

      const nodesJson = JSON.parse(nodesOut.stdout || '{}');
      const nodeIp =
        (nodesJson.items || [])[0]?.status?.addresses?.find(a => a.type === 'InternalIP')?.address || null;

      const services = (JSON.parse(svcsOut.stdout || '{}').items || []).filter(
        s => !ignoredNs.has(s.metadata.namespace) && !(s.metadata.namespace === 'default' && s.metadata.name === 'kubernetes')
      );
      const deployments = (JSON.parse(depsOut.stdout || '{}').items || []).filter(
        d => !ignoredNs.has(d.metadata.namespace)
      );
      const configMaps = (JSON.parse(cmsOut.stdout || '{}').items || []).filter(
        c => !ignoredNs.has(c.metadata.namespace)
      );
      const secrets = (JSON.parse(secretsOut.stdout || '{}').items || []).filter(
        s => !ignoredNs.has(s.metadata.namespace) && s.type !== 'kubernetes.io/service-account-token'
      );

      // Decode secrets map by ns/name
      const secretDataMap = new Map();
      secrets.forEach(s => {
        const decoded = {};
        Object.entries(s.data || {}).forEach(([k, v]) => {
          try {
            decoded[k] = Buffer.from(String(v), 'base64').toString('utf-8');
          } catch {
            decoded[k] = '';
          }
        });
        secretDataMap.set(`${s.metadata.namespace}/${s.metadata.name}`, decoded);
      });

      // Helper to resolve Deployment env vars (literal + configMapRef + secretRef)
      const getDeploymentEnvMap = dep => {
        const envMap = {};
        const container = dep?.spec?.template?.spec?.containers?.[0];
        if (!container) return envMap;
        const ns = dep.metadata.namespace;

        (container.envFrom || []).forEach(ef => {
          if (ef.configMapRef?.name) {
            const cm = configMaps.find(c => c.metadata.namespace === ns && c.metadata.name === ef.configMapRef.name);
            if (cm?.data) Object.assign(envMap, cm.data);
          }
          if (ef.secretRef?.name) {
            const sec = secretDataMap.get(`${ns}/${ef.secretRef.name}`);
            if (sec) Object.assign(envMap, sec);
          }
        });

        (container.env || []).forEach(e => {
          if (e.value !== undefined) {
            envMap[e.name] = String(e.value);
          } else if (e.valueFrom?.secretKeyRef) {
            const sec = secretDataMap.get(`${ns}/${e.valueFrom.secretKeyRef.name}`);
            if (sec && sec[e.valueFrom.secretKeyRef.key] !== undefined) {
              envMap[e.name] = sec[e.valueFrom.secretKeyRef.key];
            }
          } else if (e.valueFrom?.configMapKeyRef) {
            const cm = configMaps.find(c => c.metadata.namespace === ns && c.metadata.name === e.valueFrom.configMapKeyRef.name);
            if (cm?.data?.[e.valueFrom.configMapKeyRef.key] !== undefined) {
              envMap[e.name] = cm.data[e.valueFrom.configMapKeyRef.key];
            }
          }
        });
        return envMap;
      };

      // Optional: fetch real Rocket.Chat Incoming Webhooks from MongoDB if present
      let rcWebhooks = [];
      const mongoDep = deployments.find(d => d.metadata.name.toLowerCase().includes('mongo'));
      if (mongoDep && (mongoDep.status?.readyReplicas || 0) >= 1) {
        try {
          const { stdout } = await execAsync(
            `kubectl exec deployment/${mongoDep.metadata.name} -n ${mongoDep.metadata.namespace} --context ${context} -- mongosh rocketchat --quiet --eval 'JSON.stringify(db.rocketchat_integrations.find({type:"webhook-incoming",enabled:true},{_id:1,name:1,channel:1,token:1}).toArray())'`,
            { timeout: 6000 }
          );
          const lines = stdout.trim().split('\n').filter(Boolean);
          rcWebhooks = JSON.parse(lines[lines.length - 1] || '[]');
        } catch {}
      }

      const visibleServices = services.filter(svc => {
        const ns = svc.metadata.namespace;
        const name = svc.metadata.name;
        if (ns === ARGOCD_NAMESPACE && name !== 'argocd-server') return false;
        return true;
      });

      const rawEndpoints = visibleServices.map(svc => {
        const ns = svc.metadata.namespace;
        const name = svc.metadata.name;
        const svcType = svc.spec.type || 'ClusterIP';
        const ports = svc.spec.ports || [];
        const selectorApp = svc.spec.selector?.app || name;

        const dep = deployments.find(
          d =>
            d.metadata.namespace === ns &&
            (d.metadata.name === name || d.metadata.labels?.app === selectorApp || d.spec?.selector?.matchLabels?.app === selectorApp)
        );
        const container = dep?.spec?.template?.spec?.containers?.[0];
        const image = container?.image || '';
        const envMap = dep ? getDeploymentEnvMap(dep) : {};
        const readyReplicas = dep?.status?.readyReplicas || 0;
        const desiredReplicas = dep?.spec?.replicas ?? 1;

        const low = `${name} ${image}`.toLowerCase();
        let kind = 'service';
        let category = 'App';
        let displayTitle = name;
        let isHttp = true;

        if (low.includes('grafana')) {
          kind = 'grafana';
          category = 'Observabilidade';
          displayTitle = 'Grafana Dashboards';
        } else if (low.includes('prometheus') && !low.includes('alertmanager')) {
          kind = 'prometheus';
          category = 'Observabilidade';
          displayTitle = 'Prometheus Server';
        } else if (low.includes('alertmanager')) {
          kind = 'alertmanager';
          category = 'Observabilidade';
          displayTitle = 'Alertmanager';
        } else if (low.includes('rocketchat') || low.includes('rocket.chat')) {
          kind = 'rocketchat';
          category = 'ChatOps';
          displayTitle = 'Rocket.Chat';
        } else if (low.includes('rabbit')) {
          kind = 'rabbitmq';
          category = 'Mensageria';
          displayTitle = 'RabbitMQ Management';
        } else if (low.includes('mongo')) {
          kind = 'mongodb';
          category = 'Banco de Dados';
          displayTitle = 'MongoDB (ReplicaSet)';
          isHttp = false;
        } else if (low.includes('redis')) {
          kind = 'redis';
          category = 'Cache / Dados';
          displayTitle = 'Redis';
          isHttp = false;
        } else if (low.includes('gitea')) {
          kind = 'gitea';
          category = 'GitOps';
          displayTitle = 'Gitea (Git Interno)';
        } else if (name.toLowerCase() === 'argocd-server') {
          kind = 'argocd';
          category = 'GitOps';
          displayTitle = 'ArgoCD GitOps';
        } else if (low.includes('postgres')) {
          kind = 'postgres';
          category = 'Banco de Dados';
          displayTitle = 'PostgreSQL';
          isHttp = false;
        }

        // Choose primary web/UI port (for RabbitMQ prefer 15672 management UI; for ArgoCD prefer 80 HTTP!)
        const primaryPortObj =
          kind === 'rabbitmq'
            ? ports.find(p => p.port === 15672 || (p.name || '').includes('mgmt')) || ports[0]
            : kind === 'argocd'
            ? ports.find(p => p.port === 80 || p.name === 'http') || ports[0]
            : ports[0];

        const port = primaryPortObj?.port || 80;
        const nodePort = primaryPortObj?.nodePort || null;
        const internalDns = `${name}.${ns}.svc.cluster.local:${port}`;

        // Active managed port-forward?
        const pfKey = `${targetCluster}:${ns}:${name}:${port}`;
        const activePf = this.portForwards.get(pfKey);
        const localhostUrl = activePf ? `${isHttp ? 'http' : 'tcp'}://localhost:${activePf.localPort}` : null;
        const nodePortUrl = nodeIp && nodePort ? `${isHttp ? 'http' : 'tcp'}://${nodeIp}:${nodePort}` : null;
        const url = localhostUrl || (isHttp ? nodePortUrl : null);

        // Suggested local port for kubectl port-forward
        const defaultLocalPortMap = {
          grafana: 3001,
          prometheus: 9090,
          alertmanager: 9093,
          rocketchat: 3002,
          rabbitmq: 15672,
          mongodb: 27017,
          redis: 6379,
          postgres: 5432,
          gitea: 3005,
          argocd: 8085
        };
        const suggestedLocalPort = defaultLocalPortMap[kind] || (port < 1024 ? port + 8000 : port);
        const portForwardCmd = `kubectl port-forward svc/${name} -n ${ns} --context ${context} ${suggestedLocalPort}:${port}`;

        // Credentials & Extra Links per service
        const credentials = [];
        const extraLinks = [];

        if (kind === 'grafana') {
          credentials.push({
            label: 'Admin Grafana',
            username: envMap.GF_SECURITY_ADMIN_USER || 'admin',
            password: envMap.GF_SECURITY_ADMIN_PASSWORD || 'admin',
            note: envMap.GF_SECURITY_ADMIN_PASSWORD ? 'Definido via env do Deployment' : 'Credencial padrão do Grafana'
          });
          if (url) {
            extraLinks.push({ label: 'Explore (PromQL)', url: `${url}/explore` });
            extraLinks.push({ label: 'Datasources', url: `${url}/connections/datasources` });
          }
        } else if (kind === 'prometheus') {
          credentials.push({
            label: 'Acesso',
            username: null,
            password: null,
            note: 'Sem autenticação (acesso direto)'
          });
          if (url) {
            extraLinks.push({ label: 'Targets', url: `${url}/targets` });
            extraLinks.push({ label: 'Alertas', url: `${url}/alerts` });
            extraLinks.push({ label: 'Regras', url: `${url}/rules` });
          }
        } else if (kind === 'alertmanager') {
          credentials.push({
            label: 'Acesso',
            username: null,
            password: null,
            note: 'Sem autenticação (acesso direto)'
          });
          if (url) {
            extraLinks.push({ label: 'Status & Config', url: `${url}/#/status` });
            extraLinks.push({ label: 'Alertas Ativos', url: `${url}/#/alerts` });
          }
        } else if (kind === 'rocketchat') {
          if (envMap.ADMIN_USERNAME || envMap.ADMIN_PASS) {
            credentials.push({
              label: 'Admin Rocket.Chat',
              username: envMap.ADMIN_USERNAME || 'admin',
              password: envMap.ADMIN_PASS || 'admin123',
              note: envMap.ADMIN_EMAIL ? `E-mail: ${envMap.ADMIN_EMAIL}` : 'Admin provisionado automaticamente'
            });
          } else {
            credentials.push({
              label: 'Primeiro Acesso (Wizard)',
              username: 'admin (criar no wizard)',
              password: null,
              note: 'Ao abrir pela 1ª vez, cadastre o usuário administrador ou faça login com a conta criada.'
            });
          }
          const baseRcUrl = url || `http://${internalDns}`;
          rcWebhooks.forEach(wh => {
            const ch = Array.isArray(wh.channel) ? wh.channel.join(', ') : wh.channel || '#alerts';
            extraLinks.push({
              label: `Webhook ${ch}`,
              url: `${baseRcUrl}/hooks/${wh._id}/${wh.token}`,
              copyOnly: true
            });
          });
        } else if (kind === 'rabbitmq') {
          const rmqUser = envMap.RABBITMQ_DEFAULT_USER || 'guest';
          const rmqPass = envMap.RABBITMQ_DEFAULT_PASS || 'guest';
          credentials.push({
            label: 'Admin RabbitMQ',
            username: rmqUser,
            password: rmqPass,
            note: 'Management UI (:15672) e AMQP (:5672)'
          });
          // Check RABBITMQ_EXTRA_USERS_JSON from broker Secret first (has real passwords for 👁 toggle!)
          const extraUsersByName = new Map();
          if (envMap.RABBITMQ_EXTRA_USERS_JSON) {
            try {
              const parsed = JSON.parse(envMap.RABBITMQ_EXTRA_USERS_JSON);
              (parsed || []).forEach(u => {
                if (u.username) extraUsersByName.set(u.username, u);
              });
            } catch {}
          }
          // Also inspect rabbitmq-definitions ConfigMap for extra users
          const defsCm = configMaps.find(
            c => c.metadata.namespace === ns && (c.metadata.name.includes('rabbit') && c.data?.['definitions.json'])
          );
          if (defsCm) {
            try {
              const defs = JSON.parse(defsCm.data['definitions.json']);
              (defs.users || []).forEach(u => {
                if (u.name && u.name !== rmqUser) {
                  const meta = extraUsersByName.get(u.name);
                  const tagsStr = Array.isArray(u.tags) ? u.tags.join(', ') : String(u.tags || '');
                  const userVhosts = meta?.vhosts?.length
                    ? meta.vhosts
                    : (defs.permissions || []).filter(p => p.user === u.name).map(p => p.vhost);
                  credentials.push({
                    label: `Usuário RabbitMQ (${meta?.role || tagsStr || 'app'})`,
                    username: u.name,
                    password: meta?.password || '(hash SHA-256 em definitions.json)',
                    note: `VHosts: ${userVhosts.join(', ') || '/'}`
                  });
                }
              });
            } catch {}
          }
          const amqpPort = ports.find(p => p.port === 5672 || (p.name || '').includes('amqp'));
          const metricsPort = ports.find(p => p.port === 15692 || (p.name || '').includes('metric'));
          if (amqpPort) {
            const host = nodeIp && amqpPort.nodePort ? `${nodeIp}:${amqpPort.nodePort}` : `${name}.${ns}.svc.cluster.local:${amqpPort.port}`;
            extraLinks.push({ label: 'AMQP URI', url: `amqp://${rmqUser}:${rmqPass}@${host}/`, copyOnly: true });
          }
          if (metricsPort && nodeIp && metricsPort.nodePort) {
            extraLinks.push({ label: 'Métricas Prometheus', url: `http://${nodeIp}:${metricsPort.nodePort}/metrics` });
          }
        } else if (kind === 'gitea') {
          credentials.push({
            label: 'Admin GitOps (Gitea)',
            username: GITEA_USER,
            password: GITEA_PASS,
            note: `Repositório de manifestos: ${GITEA_USER}/${GITEA_REPO}`
          });
          if (url) {
            extraLinks.push({ label: `Repo ${GITEA_REPO}`, url: `${url}/${GITEA_USER}/${GITEA_REPO}` });
            extraLinks.push({ label: 'Commits', url: `${url}/${GITEA_USER}/${GITEA_REPO}/commits/branch/main` });
          }
        } else if (kind === 'argocd') {
          const argoPass = secretDataMap.get(`${ARGOCD_NAMESPACE}/argocd-initial-admin-secret`)?.password || '';
          const customCreds = secretDataMap.get(`${ARGOCD_NAMESPACE}/sandbox-argocd-credentials`);
          credentials.push({
            label: 'Admin ArgoCD',
            username: customCreds?.adminUser || 'admin',
            password: customCreds?.adminPassword || argoPass || '(ver Secret argocd-initial-admin-secret)',
            note: `Application gerenciada: ${ARGOCD_APP_NAME}`
          });
          if (customCreds?.customUser) {
            credentials.push({
              label: 'Usuário GitOps (Admin RBAC)',
              username: customCreds.customUser,
              password: customCreds.customPassword || '',
              note: customCreds.customRole || 'role:admin (apiKey, login)'
            });
          }
          if (url) {
            extraLinks.push({
              label: `App ${ARGOCD_APP_NAME}`,
              url: `${url}/applications/${ARGOCD_NAMESPACE}/${ARGOCD_APP_NAME}`
            });
          }
        } else if (kind === 'mongodb') {
          const hostStr = activePf ? `localhost:${activePf.localPort}` : internalDns;
          credentials.push({
            label: 'Conexão MongoDB (ReplicaSet rs0)',
            username: envMap.MONGO_INITDB_ROOT_USERNAME || null,
            password: envMap.MONGO_INITDB_ROOT_PASSWORD || null,
            note: envMap.MONGO_INITDB_ROOT_USERNAME
              ? 'Autenticação habilitada'
              : `Sem autenticação • URI: mongodb://${hostStr}/rocketchat?replicaSet=rs0`
          });
          extraLinks.push({
            label: 'MongoDB URI',
            url: `mongodb://${hostStr}/rocketchat?replicaSet=rs0`,
            copyOnly: true
          });
        } else {
          // Generic service: auto-discover any USER / PASS / TOKEN env vars
          const userKey = Object.keys(envMap).find(k => /(^|_)(USER|USERNAME|LOGIN)$/i.test(k));
          const passKey = Object.keys(envMap).find(k => /(^|_)(PASS|PASSWORD|SECRET|TOKEN)$/i.test(k));
          if (userKey || passKey) {
            credentials.push({
              label: 'Credenciais (Env)',
              username: userKey ? envMap[userKey] : null,
              password: passKey ? envMap[passKey] : null,
              note: `Extraído de ${[userKey, passKey].filter(Boolean).join(' / ')}`
            });
          } else {
            credentials.push({
              label: 'Acesso',
              username: null,
              password: null,
              note: svcType === 'NodePort' ? 'Serviço exposto via NodePort' : 'Serviço interno (ClusterIP)'
            });
          }
        }

        return {
          id: `${ns}/${name}`,
          cluster: targetCluster,
          name,
          displayTitle,
          namespace: ns,
          kind,
          category,
          serviceType: svcType,
          isHttp,
          port,
          nodePort,
          ports: ports.map(p => ({ name: p.name || String(p.port), port: p.port, nodePort: p.nodePort || null })),
          url,
          nodePortUrl,
          localhostUrl,
          internalDns,
          portForwardKey: pfKey,
          portForwardActive: Boolean(activePf),
          portForwardLocalPort: activePf?.localPort || suggestedLocalPort,
          portForwardCmd,
          ready: dep ? readyReplicas >= 1 : true,
          readyReplicas,
          desiredReplicas,
          image,
          credentials,
          extraLinks
        };
      });

      // Probe HTTP reachability in parallel
      const endpoints = await Promise.all(
        rawEndpoints.map(async ep => {
          const reachable = ep.isHttp && ep.url ? await this.probeHttpUrl(ep.url) : null;
          return { ...ep, reachable };
        })
      );

      // Sort: HTTP exposed first, then by category/name
      endpoints.sort((a, b) => {
        if (Boolean(a.url) !== Boolean(b.url)) return a.url ? -1 : 1;
        return a.displayTitle.localeCompare(b.displayTitle);
      });

      return {
        cluster: targetCluster,
        nodeIp,
        timestamp: new Date().toISOString(),
        endpoints
      };
    } catch (err) {
      throw new Error(`Falha ao listar endpoints do cluster: ${err.message}`);
    }
  }

  async startPortForward(clusterName, { namespace = 'default', service, targetPort, localPort }) {
    const targetCluster = clusterName || this.activeCluster;
    if (!targetCluster || !service || !targetPort) {
      throw new Error('Parâmetros cluster, service e targetPort são obrigatórios.');
    }
    const locPort = Number(localPort) || Number(targetPort);
    const key = `${targetCluster}:${namespace}:${service}:${targetPort}`;

    if (this.portForwards.has(key)) {
      const existing = this.portForwards.get(key);
      return { active: true, key, localPort: existing.localPort, url: `http://localhost:${existing.localPort}` };
    }

    const context = `kind-${targetCluster}`;
    const child = spawn(
      'kubectl',
      ['port-forward', `svc/${service}`, '-n', namespace, '--context', context, `${locPort}:${targetPort}`],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );

    return new Promise((resolve, reject) => {
      let settled = false;
      let errBuf = '';

      const onSuccess = () => {
        if (settled) return;
        settled = true;
        this.portForwards.set(key, { proc: child, localPort: locPort, namespace, service, targetPort, cluster: targetCluster });
        resolve({ active: true, key, localPort: locPort, url: `http://localhost:${locPort}` });
      };

      child.stdout.on('data', chunk => {
        if (chunk.toString().includes('Forwarding from')) onSuccess();
      });
      child.stderr.on('data', chunk => {
        errBuf += chunk.toString();
      });
      child.on('exit', () => {
        this.portForwards.delete(key);
        if (!settled) {
          settled = true;
          reject(new Error(errBuf.trim() || `Port-forward encerrado na porta ${locPort}.`));
        }
      });

      setTimeout(() => {
        if (!settled) onSuccess();
      }, 2500);
    });
  }

  stopPortForward(key) {
    const entry = this.portForwards.get(key);
    if (entry) {
      try {
        entry.proc.kill('SIGTERM');
      } catch {}
      this.portForwards.delete(key);
      return { stopped: true, key };
    }
    return { stopped: false, key };
  }

  async saveTopology(name, topologyData) {
    const id = name.toLowerCase().replace(/[^a-z0-9-]/g, '-') || `topology-${Date.now()}`;
    const filePath = path.join(this.topologiesDir, `${id}.json`);
    const payload = {
      id,
      name,
      updatedAt: new Date().toISOString(),
      ...topologyData
    };
    await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf-8');
    return payload;
  }

  async listTopologies() {
    try {
      const files = await fs.readdir(this.topologiesDir);
      const list = [];
      for (const file of files) {
        if (file.endsWith('.json')) {
          const content = await fs.readFile(path.join(this.topologiesDir, file), 'utf-8');
          try {
            list.push(JSON.parse(content));
          } catch {}
        }
      }
      return list;
    } catch {
      return [];
    }
  }
}
