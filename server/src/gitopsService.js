import { exec } from 'child_process';
import util from 'util';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import yaml from 'js-yaml';

const execAsync = util.promisify(exec);

export const GITOPS_NAMESPACE = 'gitops-system';
export const ARGOCD_NAMESPACE = 'argocd';
export const GITEA_USER = 'gitops';
export const GITEA_PASS = 'gitops-admin';
export const GITEA_EMAIL = 'gitops@sandbox.local';
export const GITEA_REPO = 'cluster-manifests';
export const ARGOCD_APP_NAME = 'sandbox-root';
export const ARGOCD_CUSTOM_USER = 'sandbox';
export const ARGOCD_CUSTOM_PASS = 'sandbox-gitops';
const ARGOCD_MANIFEST_URL =
  'https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class GitOpsService {
  async getNodeIp(clusterName) {
    const context = `kind-${clusterName}`;
    try {
      const { stdout } = await execAsync(
        `kubectl get nodes --context ${context} -o jsonpath='{.items[0].status.addresses[?(@.type=="InternalIP")].address}'`
      );
      const ip = stdout.trim().replace(/^'+|'+$/g, '');
      if (ip) return ip;
    } catch {}
    return '127.0.0.1';
  }

  async getServiceNodePort(clusterName, namespace, serviceName, targetPort) {
    const context = `kind-${clusterName}`;
    try {
      const { stdout } = await execAsync(
        `kubectl get svc ${serviceName} -n ${namespace} --context ${context} -o json`
      );
      const svc = JSON.parse(stdout);
      const ports = svc.spec?.ports || [];
      const match =
        ports.find(p => p.port === targetPort || p.targetPort === targetPort || p.name === 'http') ||
        ports[0];
      return match?.nodePort || null;
    } catch {
      return null;
    }
  }

  async getArgoAdminPassword(clusterName) {
    const context = `kind-${clusterName}`;
    try {
      const { stdout } = await execAsync(
        `kubectl get secret argocd-initial-admin-secret -n ${ARGOCD_NAMESPACE} --context ${context} -o jsonpath='{.data.password}'`
      );
      const b64 = stdout.trim().replace(/^'+|'+$/g, '');
      if (!b64) return '';
      return Buffer.from(b64, 'base64').toString('utf-8').trim();
    } catch {
      return '';
    }
  }

  async getGitOpsStatus(clusterName) {
    if (!clusterName) {
      return { installed: false, giteaReady: false, argocdReady: false };
    }
    const context = `kind-${clusterName}`;
    let giteaReady = false;
    let argocdReady = false;
    let appStatus = null;

    try {
      const { stdout } = await execAsync(
        `kubectl get deployment gitea -n ${GITOPS_NAMESPACE} --context ${context} -o json`
      );
      const dep = JSON.parse(stdout);
      giteaReady = (dep.status?.readyReplicas || 0) >= 1;
    } catch {}

    try {
      const { stdout } = await execAsync(
        `kubectl get deployment argocd-server -n ${ARGOCD_NAMESPACE} --context ${context} -o json`
      );
      const dep = JSON.parse(stdout);
      argocdReady = (dep.status?.readyReplicas || 0) >= 1;
    } catch {}

    const nodeIp = await this.getNodeIp(clusterName);
    const giteaNodePort = giteaReady
      ? await this.getServiceNodePort(clusterName, GITOPS_NAMESPACE, 'gitea-http', 3000)
      : null;
    const argocdNodePort = argocdReady
      ? await this.getServiceNodePort(clusterName, ARGOCD_NAMESPACE, 'argocd-server', 80)
      : null;

    if (argocdReady) {
      try {
        const { stdout } = await execAsync(
          `kubectl get application ${ARGOCD_APP_NAME} -n ${ARGOCD_NAMESPACE} --context ${context} -o json`
        );
        const app = JSON.parse(stdout);
        appStatus = {
          name: app.metadata?.name || ARGOCD_APP_NAME,
          syncStatus: app.status?.sync?.status || 'Unknown',
          healthStatus: app.status?.health?.status || 'Unknown',
          revision: app.status?.sync?.revision || null,
          shortRevision: app.status?.sync?.revision
            ? app.status.sync.revision.slice(0, 8)
            : null,
          syncedAt: app.status?.operationState?.finishedAt || null,
          resourceCount: (app.status?.resources || []).length
        };
      } catch {}
    }

    const giteaUrl = giteaNodePort ? `http://${nodeIp}:${giteaNodePort}` : null;
    const argocdUrl = argocdNodePort ? `http://${nodeIp}:${argocdNodePort}` : null;

    return {
      installed: giteaReady && argocdReady,
      giteaReady,
      argocdReady,
      cluster: clusterName,
      giteaUrl,
      giteaRepoUrl: giteaUrl ? `${giteaUrl}/${GITEA_USER}/${GITEA_REPO}` : null,
      giteaUser: GITEA_USER,
      giteaPass: GITEA_PASS,
      argocdUrl,
      argocdUser: 'admin',
      argocdApp: appStatus
    };
  }

  async installGitOps(clusterName, onLog = null) {
    if (!clusterName) {
      throw new Error('Nome do cluster é obrigatório para instalar GitOps (Gitea + ArgoCD).');
    }
    const context = `kind-${clusterName}`;
    const logs = [];
    const emitLog = msg => {
      logs.push(msg);
      if (onLog) onLog(msg);
      console.log(`[gitops:${clusterName}] ${msg}`);
    };

    emitLog(`Iniciando bootstrap GitOps nativo (Gitea + ArgoCD) no cluster kind-${clusterName}...`);

    // 1. Deploy lightweight Gitea (rootless + SQLite) in gitops-system
    const giteaManifest = `apiVersion: v1
kind: Namespace
metadata:
  name: ${GITOPS_NAMESPACE}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: gitea
  namespace: ${GITOPS_NAMESPACE}
  labels:
    app: gitea
    app.kubernetes.io/managed-by: k8s-visual-sandbox
spec:
  replicas: 1
  selector:
    matchLabels:
      app: gitea
  template:
    metadata:
      labels:
        app: gitea
    spec:
      containers:
        - name: gitea
          image: gitea/gitea:1.22-rootless
          ports:
            - name: http
              containerPort: 3000
          env:
            - name: GITEA__database__DB_TYPE
              value: sqlite3
            - name: GITEA__security__INSTALL_LOCK
              value: "true"
            - name: GITEA__server__OFFLINE_MODE
              value: "true"
            - name: GITEA__server__DISABLE_SSH
              value: "true"
            - name: GITEA__service__DISABLE_REGISTRATION
              value: "false"
            - name: GITEA__log__LEVEL
              value: Warn
          readinessProbe:
            httpGet:
              path: /api/healthz
              port: 3000
            initialDelaySeconds: 8
            periodSeconds: 5
          resources:
            requests:
              cpu: 50m
              memory: 128Mi
            limits:
              memory: 512Mi
---
apiVersion: v1
kind: Service
metadata:
  name: gitea-http
  namespace: ${GITOPS_NAMESPACE}
  labels:
    app: gitea
    app.kubernetes.io/managed-by: k8s-visual-sandbox
spec:
  type: NodePort
  selector:
    app: gitea
  ports:
    - name: http
      port: 3000
      targetPort: 3000
`;

    const tmpGitea = path.join(os.tmpdir(), `sandbox-gitea-${clusterName}-${Date.now()}.yaml`);
    await fs.writeFile(tmpGitea, giteaManifest, 'utf-8');
    try {
      await execAsync(`kubectl apply --context ${context} -f ${tmpGitea}`, {
        maxBuffer: 10 * 1024 * 1024
      });
    } finally {
      await fs.unlink(tmpGitea).catch(() => {});
    }

    emitLog('Aguardando Gitea ficar pronto...');
    await execAsync(
      `kubectl rollout status deployment/gitea -n ${GITOPS_NAMESPACE} --context ${context} --timeout=180s`
    );

    // 2. Create Gitea admin user (idempotent)
    emitLog(`Configurando usuário '${GITEA_USER}' e repositório '${GITEA_REPO}' no Gitea...`);
    try {
      await execAsync(
        `kubectl exec deployment/gitea -n ${GITOPS_NAMESPACE} --context ${context} -- gitea admin user create --username ${GITEA_USER} --password ${GITEA_PASS} --email ${GITEA_EMAIL} --admin --must-change-password=false`
      );
    } catch (err) {
      if (!String(err.stderr || err.message).toLowerCase().includes('already exists')) {
        // Retry once after short wait if SQLite was initializing
        await sleep(3000);
        try {
          await execAsync(
            `kubectl exec deployment/gitea -n ${GITOPS_NAMESPACE} --context ${context} -- gitea admin user create --username ${GITEA_USER} --password ${GITEA_PASS} --email ${GITEA_EMAIL} --admin --must-change-password=false`
          );
        } catch (retryErr) {
          if (!String(retryErr.stderr || retryErr.message).toLowerCase().includes('already exists')) {
            throw retryErr;
          }
        }
      }
    }

    const nodeIp = await this.getNodeIp(clusterName);
    const giteaNodePort = await this.getServiceNodePort(
      clusterName,
      GITOPS_NAMESPACE,
      'gitea-http',
      3000
    );
    const giteaBaseUrl = `http://${nodeIp}:${giteaNodePort}`;

    // Create repository via Gitea REST API (idempotent)
    const authHeader = 'Basic ' + Buffer.from(`${GITEA_USER}:${GITEA_PASS}`).toString('base64');
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const res = await fetch(`${giteaBaseUrl}/api/v1/user/repos`, {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            name: GITEA_REPO,
            description: `Manifestos GitOps do cluster ${clusterName} (gerenciado por K8s Visual Sandbox)`,
            auto_init: true,
            default_branch: 'main',
            private: false
          })
        });
        if (res.ok || res.status === 409) break;
        const txt = await res.text();
        if (txt.toLowerCase().includes('already exists')) break;
      } catch (err) {
        if (attempt === 5) throw err;
      }
      await sleep(2000);
    }

    // Ensure initial manifests/.gitkeep exists so ArgoCD Application syncs cleanly from birth
    await this.ensureInitialRepoStructure(clusterName, giteaBaseUrl);
    emitLog(`Gitea pronto em ${giteaBaseUrl}/${GITEA_USER}/${GITEA_REPO}`);

    // 3. Install ArgoCD in argocd namespace
    emitLog('Instalando ArgoCD no namespace argocd...');
    await execAsync(
      `kubectl create namespace ${ARGOCD_NAMESPACE} --context ${context} --dry-run=client -o yaml | kubectl apply --context ${context} -f -`
    );
    await execAsync(
      `kubectl apply --server-side --force-conflicts -n ${ARGOCD_NAMESPACE} --context ${context} -f ${ARGOCD_MANIFEST_URL}`,
      { maxBuffer: 20 * 1024 * 1024 }
    );

    // Patch argocd-cmd-params-cm for insecure HTTP UI + fast 15s reconciliation
    const argoConfigPatch = `apiVersion: v1
kind: ConfigMap
metadata:
  name: argocd-cmd-params-cm
  namespace: ${ARGOCD_NAMESPACE}
data:
  server.insecure: "true"
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: argocd-cm
  namespace: ${ARGOCD_NAMESPACE}
data:
  timeout.reconciliation: 15s
`;
    const tmpArgoCm = path.join(os.tmpdir(), `sandbox-argocm-${clusterName}-${Date.now()}.yaml`);
    await fs.writeFile(tmpArgoCm, argoConfigPatch, 'utf-8');
    try {
      await execAsync(`kubectl apply --context ${context} -f ${tmpArgoCm}`);
    } finally {
      await fs.unlink(tmpArgoCm).catch(() => {});
    }

    // Expose argocd-server via NodePort for direct browser access
    await execAsync(
      `kubectl patch svc argocd-server -n ${ARGOCD_NAMESPACE} --context ${context} -p '{"spec":{"type":"NodePort"}}'`
    );

    // Restart argocd-server to pick up server.insecure=true
    await execAsync(
      `kubectl rollout restart deployment/argocd-server -n ${ARGOCD_NAMESPACE} --context ${context}`
    ).catch(() => {});

    emitLog('Aguardando ArgoCD (server, repo-server e application-controller) ficarem prontos...');
    await execAsync(
      `kubectl rollout status deployment/argocd-server -n ${ARGOCD_NAMESPACE} --context ${context} --timeout=240s`
    );
    await execAsync(
      `kubectl rollout status deployment/argocd-repo-server -n ${ARGOCD_NAMESPACE} --context ${context} --timeout=180s`
    );
    await execAsync(
      `kubectl rollout status statefulset/argocd-application-controller -n ${ARGOCD_NAMESPACE} --context ${context} --timeout=180s`
    );

    // 4. Register Gitea repo & Root Application in ArgoCD
    const internalRepoUrl = `http://gitea-http.${GITOPS_NAMESPACE}.svc.cluster.local:3000/${GITEA_USER}/${GITEA_REPO}.git`;
    const argoAppManifest = `apiVersion: v1
kind: Secret
metadata:
  name: argocd-repo-${GITEA_REPO}
  namespace: ${ARGOCD_NAMESPACE}
  labels:
    argocd.argoproj.io/secret-type: repository
stringData:
  type: git
  url: ${internalRepoUrl}
  username: ${GITEA_USER}
  password: ${GITEA_PASS}
---
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: ${ARGOCD_APP_NAME}
  namespace: ${ARGOCD_NAMESPACE}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
spec:
  project: default
  source:
    repoURL: ${internalRepoUrl}
    targetRevision: main
    path: manifests
  destination:
    server: https://kubernetes.default.svc
    namespace: default
  syncPolicy:
    automated:
      prune: false
      selfHeal: true
    syncOptions:
      - CreateNamespace=true
      - ServerSideApply=true
`;

    const tmpApp = path.join(os.tmpdir(), `sandbox-argoapp-${clusterName}-${Date.now()}.yaml`);
    await fs.writeFile(tmpApp, argoAppManifest, 'utf-8');
    try {
      await execAsync(`kubectl apply --context ${context} -f ${tmpApp}`);
    } finally {
      await fs.unlink(tmpApp).catch(() => {});
    }

    // 5. Provision dedicated ArgoCD local user ('sandbox' + 'admin') for Access Portal
    emitLog(`Configurando usuários ArgoCD ('admin' e '${ARGOCD_CUSTOM_USER}') com RBAC admin...`);
    let argoCreds = null;
    try {
      argoCreds = await this.provisionArgoCdUsers(clusterName);
    } catch (userErr) {
      emitLog(`Aviso ao provisionar usuário local '${ARGOCD_CUSTOM_USER}' no ArgoCD: ${userErr.message}`);
    }

    const status = await this.getGitOpsStatus(clusterName);
    const argoPass = argoCreds?.adminPassword || (await this.getArgoAdminPassword(clusterName));
    emitLog(`ArgoCD pronto em ${status.argocdUrl} (Application '${ARGOCD_APP_NAME}' sincronizada com Gitea)!`);

    return {
      ...status,
      argocdPass: argoPass,
      argocdUsers: argoCreds,
      logs: logs.join('\n')
    };
  }

  /**
   * Provisions local ArgoCD user ('sandbox' with role:admin) alongside default 'admin',
   * generates bcrypt hash inside argocd-server pod, updates argocd-cm / argocd-rbac-cm / argocd-secret,
   * and stores clean credentials in Secret/sandbox-argocd-credentials for Central de Acessos.
   */
  async provisionArgoCdUsers(
    clusterName,
    { username = ARGOCD_CUSTOM_USER, password = ARGOCD_CUSTOM_PASS } = {}
  ) {
    if (!clusterName) throw new Error('Nome do cluster é obrigatório.');
    const context = `kind-${clusterName}`;

    // 1. Read default admin password
    const adminPassword = await this.getArgoAdminPassword(clusterName);

    // 2. Generate bcrypt hash using argocd binary inside argocd-server pod
    const { stdout: hashOut } = await execAsync(
      `kubectl exec deployment/argocd-server -n ${ARGOCD_NAMESPACE} --context ${context} -- argocd account bcrypt --password "${password.replace(/"/g, '\\"')}"`
    );
    const bcryptHash = hashOut.trim().split('\n').pop()?.trim() || '';
    if (!bcryptHash.startsWith('$2')) {
      throw new Error('Falha ao gerar hash bcrypt no pod argocd-server.');
    }

    // 3. Register account in argocd-cm, grant role:admin in argocd-rbac-cm, and set password in argocd-secret
    const cmPatch = JSON.stringify({
      data: {
        [`accounts.${username}`]: 'apiKey, login'
      }
    });
    await execAsync(
      `kubectl patch configmap argocd-cm -n ${ARGOCD_NAMESPACE} --context ${context} --type merge -p '${cmPatch}'`
    );

    const rbacPatch = JSON.stringify({
      data: {
        'policy.csv': `g, ${username}, role:admin\n`,
        'policy.default': 'role:readonly'
      }
    });
    await execAsync(
      `kubectl patch configmap argocd-rbac-cm -n ${ARGOCD_NAMESPACE} --context ${context} --type merge -p '${rbacPatch}'`
    );

    const secretPatch = JSON.stringify({
      stringData: {
        [`accounts.${username}.password`]: bcryptHash,
        [`accounts.${username}.passwordMtime`]: new Date().toISOString()
      }
    });
    await execAsync(
      `kubectl patch secret argocd-secret -n ${ARGOCD_NAMESPACE} --context ${context} --type merge -p '${secretPatch}'`
    );

    // 4. Persist clean credential summary in Secret/sandbox-argocd-credentials for Central de Acessos
    const credsSecretYaml = `apiVersion: v1
kind: Secret
metadata:
  name: sandbox-argocd-credentials
  namespace: ${ARGOCD_NAMESPACE}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
type: Opaque
stringData:
  adminUser: "admin"
  adminPassword: "${adminPassword.replace(/"/g, '\\"')}"
  customUser: "${username}"
  customPassword: "${password.replace(/"/g, '\\"')}"
  customRole: "role:admin (apiKey, login)"
`;
    const tmpCreds = path.join(os.tmpdir(), `sandbox-argocreds-${clusterName}-${Date.now()}.yaml`);
    await fs.writeFile(tmpCreds, credsSecretYaml, 'utf-8');
    try {
      await execAsync(`kubectl apply --context ${context} -f ${tmpCreds}`);
    } finally {
      await fs.unlink(tmpCreds).catch(() => {});
    }

    return {
      cluster: clusterName,
      adminUser: 'admin',
      adminPassword,
      customUser: username,
      customPassword: password,
      customRole: 'role:admin'
    };
  }

  getLocalRepoDir(clusterName) {
    return path.join(os.tmpdir(), 'k8s-visual-sandbox-gitops', clusterName);
  }

  async ensureLocalClone(clusterName, giteaBaseUrl) {
    const repoDir = this.getLocalRepoDir(clusterName);
    const authedUrl = giteaBaseUrl.replace('http://', `http://${GITEA_USER}:${GITEA_PASS}@`) + `/${GITEA_USER}/${GITEA_REPO}.git`;

    await fs.mkdir(path.dirname(repoDir), { recursive: true });

    let exists = false;
    try {
      await fs.access(path.join(repoDir, '.git'));
      exists = true;
    } catch {}

    if (exists) {
      await execAsync(`git -C "${repoDir}" remote set-url origin "${authedUrl}"`);
      await execAsync(`git -C "${repoDir}" fetch origin main`);
      await execAsync(`git -C "${repoDir}" checkout main`);
      await execAsync(`git -C "${repoDir}" reset --hard origin/main`);
    } else {
      await fs.rm(repoDir, { recursive: true, force: true }).catch(() => {});
      await execAsync(`git clone "${authedUrl}" "${repoDir}"`);
      await execAsync(`git -C "${repoDir}" checkout main`).catch(async () => {
        await execAsync(`git -C "${repoDir}" checkout -b main`);
      });
    }

    await execAsync(`git -C "${repoDir}" config user.name "K8s Visual Sandbox AI"`);
    await execAsync(`git -C "${repoDir}" config user.email "${GITEA_EMAIL}"`);
    return repoDir;
  }

  classifyManifestDomain(doc) {
    const kind = String(doc?.kind || '').toLowerCase();
    const ns = String(doc?.metadata?.namespace || 'default').toLowerCase();
    const name = String(doc?.metadata?.name || '').toLowerCase();

    if (
      kind === 'namespace' ||
      kind === 'serviceaccount' ||
      kind === 'role' ||
      kind === 'clusterrole' ||
      kind === 'rolebinding' ||
      kind === 'clusterrolebinding' ||
      kind === 'networkpolicy'
    ) {
      return 'platform';
    }
    if (
      kind === 'gateway' ||
      kind === 'httproute' ||
      kind === 'backend' ||
      kind === 'ingress' ||
      ns === 'kgateway-system'
    ) {
      return 'networking';
    }
    if (
      ns === 'monitoring' ||
      kind === 'prometheusrule' ||
      name.includes('prometheus') ||
      name.includes('alertmanager') ||
      name.includes('grafana')
    ) {
      return 'observability';
    }
    if (ns === 'messaging' || name.includes('rabbit')) {
      return 'messaging';
    }
    if (ns === 'chatops' || name.includes('rocket') || name.includes('mongo')) {
      return 'chatops';
    }
    return 'apps';
  }

  async ensureInitialRepoStructure(clusterName, giteaBaseUrl) {
    const repoDir = await this.ensureLocalClone(clusterName, giteaBaseUrl);
    const manifestsDir = path.join(repoDir, 'manifests');
    const domains = {
      platform: 'Namespaces, RBAC (ServiceAccounts, Roles, Bindings), NetworkPolicies e metadados do cluster.',
      networking: 'Gateway API (`Gateway`, `HTTPRoute`, `Backend` cross-cluster do `kgateway`) e Ingress.',
      observability: 'Prometheus, Alertmanager, Grafana, regras PromQL (`PrometheusRule`) e `RecordingRule`.',
      messaging: 'RabbitMQ Broker, VHosts, Users, Exchanges, Queues, Bindings e Policies.',
      chatops: 'Rocket.Chat, MongoDB ReplicaSet (`rs0`) e Incoming Webhooks de alertas.',
      apps: 'Workloads e aplicações do usuário (`Deployment`, `Service`, `ConfigMap`, `Secret`).'
    };

    const filesToEnsure = [
      {
        rel: 'README.md',
        content: `# 🚀 GitOps Repository — Cluster \`${clusterName}\`

Repositório GitOps gerenciado nativamente pelo **K8s Visual Sandbox** com **Gitea + ArgoCD + Kustomize**.

## 🔄 Fluxo de Entrega
1. **Design & Validação:** Manifestos validados por Guardrails Determinísticos + Agente SRE IA.
2. **Commit Versionado:** O Sandbox organiza os recursos por domínio em \`manifests/<domínio>/\` e atualiza \`manifests/kustomization.yaml\`.
3. **Sync Waves (ArgoCD):** A Application \`${ARGOCD_APP_NAME}\` aplica via **Kustomize nativo** respeitando \`argocd.argoproj.io/sync-wave\`.
4. **Rollback Seguro:** Em caso de falha nos testes E2E, o rollback é feito via \`git revert <sha>\`, preservando a trilha de auditoria.

## 📁 Estrutura
- \`manifests/kustomization.yaml\` — índice Kustomize sincronizado pelo ArgoCD
- \`manifests/platform/\` — Namespaces, RBAC, NetworkPolicies e metadados
- \`manifests/networking/\` — Gateway API (\`Gateway\`, \`HTTPRoute\`, \`Backend\`)
- \`manifests/observability/\` — Prometheus, Alertmanager, Grafana e regras
- \`manifests/messaging/\` — RabbitMQ e topologia de mensageria
- \`manifests/chatops/\` — Rocket.Chat, MongoDB e Webhooks
- \`manifests/apps/\` — Aplicações e workloads de usuário
- \`overlays/\` — Customizações futuras por ambiente/cluster
`
      },
      {
        rel: 'manifests/README.md',
        content: `# 📦 Manifestos Kustomize — \`${clusterName}\`\n\nEste diretório é a raiz sincronizada pela Application **\`${ARGOCD_APP_NAME}\`** no ArgoCD via **Kustomize**.\nO arquivo \`kustomization.yaml\` é atualizado automaticamente a cada deploy GitOps.\n`
      },
      {
        rel: 'overlays/README.md',
        content: `# 🔀 Overlays Kustomize\n\nEspaço reservado para patches e customizações específicas por ambiente/cluster (ex.: \`overlays/dev/\`, \`overlays/prod/\`).\n`
      },
      {
        rel: 'manifests/platform/cluster-meta.yaml',
        content: `apiVersion: v1
kind: ConfigMap
metadata:
  name: sandbox-gitops-meta
  namespace: ${GITOPS_NAMESPACE}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
  annotations:
    argocd.argoproj.io/sync-wave: "0"
data:
  cluster: "${clusterName}"
  gitopsEngine: "argocd+kustomize"
  repository: "${GITEA_USER}/${GITEA_REPO}"
`
      },
      ...Object.entries(domains).map(([dir, desc]) => ({
        rel: `manifests/${dir}/README.md`,
        content: `# 📂 ${dir}\n\n${desc}\n`
      }))
    ];

    // Check if Gateway/sandbox-gateway exists so we can wire native GitOps HTTPRoutes at birth
    let hasSandboxGateway = false;
    try {
      await execAsync(
        `kubectl get gateway sandbox-gateway -n kgateway-system --context kind-${clusterName} -o name`
      );
      hasSandboxGateway = true;
    } catch {}

    if (hasSandboxGateway) {
      filesToEnsure.push({
        rel: 'manifests/networking/gitops-routes.yaml',
        content: `apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: gitea-http-route
  namespace: ${GITOPS_NAMESPACE}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
  annotations:
    argocd.argoproj.io/sync-wave: "0"
spec:
  parentRefs:
    - name: sandbox-gateway
      namespace: kgateway-system
  hostnames:
    - gitea.${clusterName}.local
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: gitea-http
          port: 3000
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: argocd-server-route
  namespace: ${ARGOCD_NAMESPACE}
  labels:
    app.kubernetes.io/managed-by: k8s-visual-sandbox
  annotations:
    argocd.argoproj.io/sync-wave: "0"
spec:
  parentRefs:
    - name: sandbox-gateway
      namespace: kgateway-system
  hostnames:
    - argocd.${clusterName}.local
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: argocd-server
          port: 80
`
      });
    }

    for (const file of filesToEnsure) {
      const fullPath = path.join(repoDir, file.rel);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      try {
        await fs.access(fullPath);
      } catch {
        await fs.writeFile(fullPath, file.content, 'utf-8');
      }
    }

    // Ensure manifests/kustomization.yaml exists and includes gitops-routes.yaml when Gateway is present
    const kustomPath = path.join(manifestsDir, 'kustomization.yaml');
    let kustomObj = null;
    try {
      kustomObj = yaml.load(await fs.readFile(kustomPath, 'utf-8')) || {};
    } catch {
      kustomObj = {
        apiVersion: 'kustomize.config.k8s.io/v1beta1',
        kind: 'Kustomization',
        resources: ['platform/cluster-meta.yaml']
      };
    }
    if (!Array.isArray(kustomObj.resources)) kustomObj.resources = ['platform/cluster-meta.yaml'];
    if (!kustomObj.resources.includes('platform/cluster-meta.yaml')) {
      kustomObj.resources.unshift('platform/cluster-meta.yaml');
    }
    if (hasSandboxGateway && !kustomObj.resources.includes('networking/gitops-routes.yaml')) {
      kustomObj.resources.push('networking/gitops-routes.yaml');
    }
    await fs.writeFile(kustomPath, yaml.dump(kustomObj, { indent: 2 }), 'utf-8');

    await execAsync(`git -C "${repoDir}" add -A`);
    const { stdout: st } = await execAsync(`git -C "${repoDir}" status --porcelain`);
    if (st.trim()) {
      await execAsync(
        `git -C "${repoDir}" commit -m "chore(gitops): inicializa estrutura padrão Kustomize para cluster ${clusterName}"`
      );
      await execAsync(`git -C "${repoDir}" push -u origin main`);
    }
  }

  /**
   * Commits compiled manifests (organized by semantic domain + ArgoCD sync waves + Kustomize)
   * to the cluster's Gitea and waits for ArgoCD to sync and reconcile the Application.
   */
  async commitAndSync({
    clusterName,
    waves = [],
    manifestsYaml = '',
    commitMessage = null,
    log = null
  }) {
    const emitLog = (level, msg) => {
      if (log) log(level, msg);
    };

    const status = await this.getGitOpsStatus(clusterName);
    if (!status.installed || !status.giteaUrl) {
      throw new Error(
        `GitOps (Gitea + ArgoCD) não está instalado no cluster '${clusterName}'. Instale primeiro pelo Gerenciador de Clusters.`
      );
    }

    // Guarantee Kustomize folder scaffold exists even for clusters created earlier
    await this.ensureInitialRepoStructure(clusterName, status.giteaUrl);
    const repoDir = await this.ensureLocalClone(clusterName, status.giteaUrl);
    const manifestsDir = path.join(repoDir, 'manifests');

    const domains = ['platform', 'networking', 'observability', 'messaging', 'chatops', 'apps'];

    // Clean old generated wave YAML files in manifests/ and domain subfolders (preserve cluster-meta.yaml & READMEs)
    const cleanGeneratedYamls = async dir => {
      const entries = await fs.readdir(dir).catch(() => []);
      for (const f of entries) {
        if (
          (f.endsWith('.yaml') || f.endsWith('.yml')) &&
          f !== 'kustomization.yaml' &&
          f !== 'cluster-meta.yaml' &&
          f !== 'gitops-routes.yaml'
        ) {
          await fs.unlink(path.join(dir, f)).catch(() => {});
        }
      }
    };
    await cleanGeneratedYamls(manifestsDir);
    for (const d of domains) {
      const sub = path.join(manifestsDir, d);
      await fs.mkdir(sub, { recursive: true });
      await cleanGeneratedYamls(sub);
    }

    // Collect resource keys already managed by permanent bootstrap files (cluster-meta.yaml & gitops-routes.yaml)
    // so Kustomize NEVER fails with "may not add resource with an already registered id"!
    const managedBootstrapKeys = new Set();
    for (const staticRel of ['platform/cluster-meta.yaml', 'networking/gitops-routes.yaml']) {
      try {
        const rawStatic = await fs.readFile(path.join(manifestsDir, staticRel), 'utf-8');
        yaml.loadAll(rawStatic).filter(Boolean).forEach(d => {
          const k = `${d.kind}|${d.metadata?.namespace || 'default'}|${d.metadata?.name || ''}`;
          managedBootstrapKeys.add(k);
        });
      } catch {}
    }

    let resourceCount = 0;
    const domainBuckets = new Map();
    const seenWaveKeys = new Set();
    const addDocToBucket = (doc, waveNum) => {
      const key = `${doc.kind}|${doc.metadata?.namespace || 'default'}|${doc.metadata?.name || ''}`;
      if (managedBootstrapKeys.has(key) || seenWaveKeys.has(key)) {
        emitLog('info', `  [Kustomize] Preservando recurso nativo gerenciado (${doc.kind}/${doc.metadata?.namespace || 'default'}/${doc.metadata?.name}) sem duplicar.`);
        return;
      }
      seenWaveKeys.add(key);
      resourceCount++;
      const clone = JSON.parse(JSON.stringify(doc));
      clone.metadata = clone.metadata || {};
      clone.metadata.annotations = {
        ...(clone.metadata.annotations || {}),
        'argocd.argoproj.io/sync-wave': String(waveNum)
      };
      const domain = this.classifyManifestDomain(clone);
      const bucketKey = `${domain}/wave-${String(waveNum).padStart(2, '0')}.yaml`;
      if (!domainBuckets.has(bucketKey)) domainBuckets.set(bucketKey, []);
      domainBuckets.get(bucketKey).push(clone);
    };

    if (waves && waves.length > 0) {
      for (const wave of waves) {
        const waveNum = wave.wave || 1;
        for (const doc of wave.docs || []) {
          addDocToBucket(doc, waveNum);
        }
      }
    } else if (manifestsYaml.trim()) {
      const docs = yaml.loadAll(manifestsYaml).filter(Boolean);
      for (const doc of docs) {
        addDocToBucket(doc, 1);
      }
    }

    const kustomResources = ['platform/cluster-meta.yaml'];
    try {
      await fs.access(path.join(manifestsDir, 'networking/gitops-routes.yaml'));
      kustomResources.push('networking/gitops-routes.yaml');
    } catch {}
    const writtenFiles = [];
    for (const [relFile, docs] of Array.from(domainBuckets.entries()).sort(([a], [b]) => a.localeCompare(b))) {
      const content = docs.map(d => yaml.dump(d, { indent: 2 })).join('---\n');
      await fs.writeFile(path.join(manifestsDir, relFile), content, 'utf-8');
      kustomResources.push(relFile);
      writtenFiles.push(`manifests/${relFile}`);
    }

    const kustomObj = {
      apiVersion: 'kustomize.config.k8s.io/v1beta1',
      kind: 'Kustomization',
      resources: kustomResources
    };
    await fs.writeFile(path.join(manifestsDir, 'kustomization.yaml'), yaml.dump(kustomObj, { indent: 2 }), 'utf-8');

    // Pre-Commit Kustomize Dry-Run Gate (<100ms): NEVER push a broken Kustomize bundle to Gitea!
    try {
      await execAsync(`kubectl kustomize "${manifestsDir}" > /dev/null`, {
        maxBuffer: 10 * 1024 * 1024
      });
      emitLog('success', `[Kustomize Gate] Dry-run local aprovado (${kustomResources.length} arquivo(s) em kustomization.yaml).`);
    } catch (kustErr) {
      await execAsync(`git -C "${repoDir}" checkout -- .`).catch(() => {});
      await execAsync(`git -C "${repoDir}" clean -fd`).catch(() => {});
      throw new Error(
        `Pre-Commit Kustomize Gate bloqueou o push para evitar erro no ArgoCD: ${(kustErr.stderr || kustErr.message).trim()}`
      );
    }

    await execAsync(`git -C "${repoDir}" add -A manifests/`);

    const { stdout: statusOut } = await execAsync(`git -C "${repoDir}" status --porcelain`);
    const hasChanges = Boolean(statusOut.trim());

    let commitSha = null;
    if (hasChanges) {
      const msg =
        commitMessage ||
        `feat(gitops): deploy ${resourceCount} recurso(s) em ${waves.length || 1} onda(s)`;
      await execAsync(`git -C "${repoDir}" commit -m "${msg.replace(/"/g, "'")}"`);
      await execAsync(`git -C "${repoDir}" push origin main`);
      const { stdout: shaOut } = await execAsync(`git -C "${repoDir}" rev-parse HEAD`);
      commitSha = shaOut.trim();
      emitLog(
        'success',
        `[GitOps] Commit ${commitSha.slice(0, 8)} enviado ao Gitea (${writtenFiles.join(', ')})`
      );
    } else {
      const { stdout: shaOut } = await execAsync(`git -C "${repoDir}" rev-parse HEAD`);
      commitSha = shaOut.trim();
      emitLog(
        'info',
        `[GitOps] Manifestos idênticos ao HEAD atual (${commitSha.slice(0, 8)}). Acionando reconciliação no ArgoCD...`
      );
    }

    // Trigger immediate hard refresh in ArgoCD
    const context = `kind-${clusterName}`;
    await execAsync(
      `kubectl annotate application ${ARGOCD_APP_NAME} -n ${ARGOCD_NAMESPACE} --context ${context} argocd.argoproj.io/refresh=hard --overwrite`
    );

    emitLog('info', `[ArgoCD] Aguardando sincronização da revisão ${commitSha.slice(0, 8)}...`);

    const syncResult = await this.waitForArgoSync(clusterName, commitSha, {
      timeoutMs: 180000,
      log: emitLog
    });

    return {
      commitSha,
      shortSha: commitSha.slice(0, 8),
      hasChanges,
      resourceCount,
      files: writtenFiles,
      giteaUrl: status.giteaUrl,
      giteaCommitUrl: `${status.giteaUrl}/${GITEA_USER}/${GITEA_REPO}/commit/${commitSha}`,
      argocdUrl: status.argocdUrl,
      argocdAppUrl: status.argocdUrl
        ? `${status.argocdUrl}/applications/${ARGOCD_NAMESPACE}/${ARGOCD_APP_NAME}`
        : null,
      syncStatus: syncResult.syncStatus,
      healthStatus: syncResult.healthStatus,
      resources: syncResult.resources
    };
  }

  async waitForArgoSync(clusterName, targetSha, { timeoutMs = 180000, log = null } = {}) {
    const context = `kind-${clusterName}`;
    const start = Date.now();
    let lastLogged = '';

    while (Date.now() - start < timeoutMs) {
      try {
        const { stdout } = await execAsync(
          `kubectl get application ${ARGOCD_APP_NAME} -n ${ARGOCD_NAMESPACE} --context ${context} -o json`
        );
        const app = JSON.parse(stdout);
        const syncStatus = app.status?.sync?.status || 'Unknown';
        const healthStatus = app.status?.health?.status || 'Unknown';
        const rev = app.status?.sync?.revision || '';
        const opPhase = app.status?.operationState?.phase || '';
        const resources = (app.status?.resources || []).map(r => ({
          kind: r.kind,
          name: r.name,
          namespace: r.namespace || 'default',
          status: r.status || 'Unknown',
          health: r.health?.status || 'Unknown'
        }));

        const summary = `rev=${rev.slice(0, 8) || 'none'} sync=${syncStatus} health=${healthStatus}${opPhase ? ` op=${opPhase}` : ''}`;
        if (summary !== lastLogged) {
          lastLogged = summary;
          if (log) log('info', `  [ArgoCD] ${summary} (${resources.length} recursos)`);
        }

        const revMatches = !targetSha || (rev && rev.startsWith(targetSha.slice(0, 8)));

        // Fail fast if ArgoCD reports a Kustomize / manifest ComparisonError!
        const compErr = (app.status?.conditions || []).find(
          c => c.type === 'ComparisonError' || c.type === 'InvalidSpecError'
        );
        if (compErr && syncStatus === 'Unknown') {
          throw new Error(`ArgoCD/Kustomize ComparisonError: ${compErr.message || 'falha ao compilar manifestos'}`);
        }

        if (opPhase === 'Failed' || opPhase === 'Error') {
          const opMsg = app.status?.operationState?.message || 'Erro de sincronização no ArgoCD';
          throw new Error(`ArgoCD Sync falhou: ${opMsg}`);
        }

        if (revMatches && syncStatus === 'Synced' && (healthStatus === 'Healthy' || healthStatus === 'Degraded')) {
          return { syncStatus, healthStatus, revision: rev, resources };
        }
      } catch (err) {
        if (err.message.startsWith('ArgoCD Sync falhou')) throw err;
      }
      await sleep(3000);
    }

    // Timeout reached — return current state so rollout/tests/AI can inspect & decide rollback
    const finalStatus = await this.getGitOpsStatus(clusterName);
    return {
      syncStatus: finalStatus.argocdApp?.syncStatus || 'OutOfSync',
      healthStatus: finalStatus.argocdApp?.healthStatus || 'Progressing',
      revision: finalStatus.argocdApp?.revision || targetSha,
      resources: []
    };
  }

  /**
   * Safe GitOps Rollback via `git revert --no-edit <sha>` + ArgoCD refresh.
   * Preserves full incident audit trail in Gitea and reconciles automatically.
   */
  async rollbackCommit({ clusterName, commitSha, reason = 'Falha na validação E2E', log = null }) {
    const emitLog = (level, msg) => {
      if (log) log(level, msg);
    };

    const status = await this.getGitOpsStatus(clusterName);
    if (!status.installed || !status.giteaUrl) {
      throw new Error(`GitOps não está instalado no cluster '${clusterName}'.`);
    }

    const repoDir = await this.ensureLocalClone(clusterName, status.giteaUrl);
    const targetSha = commitSha || (await execAsync(`git -C "${repoDir}" rev-parse HEAD`)).stdout.trim();

    emitLog('warn', `[GitOps Rollback] Executando git revert do commit ${targetSha.slice(0, 8)}...`);

    try {
      await execAsync(`git -C "${repoDir}" revert --no-edit "${targetSha}"`);
    } catch (err) {
      await execAsync(`git -C "${repoDir}" revert --abort`).catch(() => {});
      throw new Error(`Falha ao executar git revert de ${targetSha.slice(0, 8)}: ${err.message}`);
    }

    // Amend commit message to include rollback reason
    const revertMsg = `revert(gitops): rollback ${targetSha.slice(0, 8)} — ${reason}`;
    await execAsync(`git -C "${repoDir}" commit --amend -m "${revertMsg.replace(/"/g, "'")}"`);
    await execAsync(`git -C "${repoDir}" push origin main`);

    const { stdout: newShaOut } = await execAsync(`git -C "${repoDir}" rev-parse HEAD`);
    const revertSha = newShaOut.trim();
    emitLog('success', `[GitOps Rollback] Commit de revert ${revertSha.slice(0, 8)} enviado ao Gitea!`);

    const context = `kind-${clusterName}`;
    await execAsync(
      `kubectl annotate application ${ARGOCD_APP_NAME} -n ${ARGOCD_NAMESPACE} --context ${context} argocd.argoproj.io/refresh=hard --overwrite`
    );

    const syncResult = await this.waitForArgoSync(clusterName, revertSha, {
      timeoutMs: 120000,
      log: emitLog
    });

    return {
      success: true,
      revertedSha: targetSha,
      revertCommitSha: revertSha,
      shortRevertSha: revertSha.slice(0, 8),
      giteaCommitUrl: `${status.giteaUrl}/${GITEA_USER}/${GITEA_REPO}/commit/${revertSha}`,
      syncStatus: syncResult.syncStatus,
      healthStatus: syncResult.healthStatus
    };
  }

  async getHistory(clusterName, limit = 15) {
    const status = await this.getGitOpsStatus(clusterName);
    if (!status.installed || !status.giteaUrl) {
      return { installed: false, commits: [], status };
    }

    try {
      const repoDir = await this.ensureLocalClone(clusterName, status.giteaUrl);
      const { stdout } = await execAsync(
        `git -C "${repoDir}" log -n ${limit} --pretty=format:"%H|%h|%s|%ai|%an"`
      );
      const commits = stdout
        .split('\n')
        .filter(Boolean)
        .map(line => {
          const [sha, shortSha, message, date, author] = line.split('|');
          return {
            sha,
            shortSha,
            message,
            date,
            author,
            url: `${status.giteaUrl}/${GITEA_USER}/${GITEA_REPO}/commit/${sha}`
          };
        });
      return { installed: true, commits, status };
    } catch (err) {
      return { installed: true, commits: [], status, error: err.message };
    }
  }
}

export const gitopsService = new GitOpsService();
