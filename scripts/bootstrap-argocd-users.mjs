#!/usr/bin/env node
/**
 * K8s Visual Sandbox — Script Interno de Provisionamento de Usuários ArgoCD
 *
 * Cria/atualiza o usuário local 'sandbox' (role:admin, apiKey+login) no ArgoCD,
 * lê a senha real de 'admin' em argocd-initial-admin-secret e grava as credenciais
 * em Secret/sandbox-argocd-credentials para exibição automática na Central de Acessos.
 *
 * Uso:
 *   node scripts/bootstrap-argocd-users.mjs <clusterName> [username] [password]
 */
import { gitopsService } from '../server/src/gitopsService.js';

const clusterName = process.argv[2];
const username = process.argv[3] || 'sandbox';
const password = process.argv[4] || 'sandbox-gitops';

if (!clusterName) {
  console.error('❌ Uso: node scripts/bootstrap-argocd-users.mjs <clusterName> [username] [password]');
  process.exit(1);
}

try {
  const result = await gitopsService.provisionArgoCdUsers(clusterName, { username, password });
  console.log(`✅ Usuários ArgoCD provisionados no cluster '${result.cluster}':`);
  console.log(`   • Admin padrão:  ${result.adminUser} / ${result.adminPassword}`);
  console.log(`   • Usuário local: ${result.customUser} / ${result.customPassword} (${result.customRole})`);
  console.log(`   • Credenciais registradas em argocd/sandbox-argocd-credentials (visíveis na Central de Acessos).`);
} catch (err) {
  console.error(`❌ Falha ao provisionar usuários ArgoCD: ${err.message}`);
  process.exit(1);
}
