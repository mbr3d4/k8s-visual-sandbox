#!/usr/bin/env node
/**
 * K8s Visual Sandbox — Catalog Tool CLI
 *
 * Ferramenta oficial para registrar, atualizar, listar e validar:
 *  - Categorias da Sidebar
 *  - Componentes isolados (cards arrastáveis)
 *  - Stacks completas (template + blueprint de nós no canvas)
 *
 * Uso:
 *   node scripts/catalog-tool.mjs list
 *   node scripts/catalog-tool.mjs validate
 *   node scripts/catalog-tool.mjs add-category --id gitops --label "🔀 GitOps"
 *   node scripts/catalog-tool.mjs add-component --json '<ComponentDefinition JSON>'
 *   node scripts/catalog-tool.mjs add-stack --json '<{ template, nodes } JSON>'
 *   node scripts/catalog-tool.mjs remove --kind component|stack|category --id <id>
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REGISTRY_PATH = path.resolve(__dirname, '../client/src/catalog/registry.json');

const BUILTIN_CATEGORIES = new Set([
  'all',
  'observability',
  'chatops',
  'messaging',
  'testing',
  'cluster',
  'workload',
  'network',
  'config',
  'gitops'
]);

function readRegistry() {
  if (!fs.existsSync(REGISTRY_PATH)) {
    return { categories: [], components: [], stacks: [] };
  }
  const parsed = JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf-8'));
  return {
    categories: Array.isArray(parsed.categories) ? parsed.categories : [],
    components: Array.isArray(parsed.components) ? parsed.components : [],
    stacks: Array.isArray(parsed.stacks) ? parsed.stacks : []
  };
}

function writeRegistry(reg) {
  fs.mkdirSync(path.dirname(REGISTRY_PATH), { recursive: true });
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2) + '\n', 'utf-8');
}

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function readJsonArg(args) {
  if (args.file) {
    return JSON.parse(fs.readFileSync(path.resolve(args.file), 'utf-8'));
  }
  if (args.json) {
    return JSON.parse(args.json);
  }
  throw new Error('Forneça --json \'<payload>\' ou --file <caminho.json>');
}

function validateRegistry(reg) {
  const errors = [];
  const validCategories = new Set([...BUILTIN_CATEGORIES, ...reg.categories.map(c => c.id)]);

  const compKeys = new Set();
  for (const c of reg.components) {
    if (!c.type || !c.label || !c.category || !c.defaultData) {
      errors.push(`Componente inválido (campos obrigatórios: type, label, category, defaultData): ${JSON.stringify(c)}`);
    }
    if (c.category && !validCategories.has(c.category)) {
      errors.push(`Categoria '${c.category}' não registrada para componente '${c.label}'.`);
    }
    const key = `${c.type}:${c.label}`;
    if (compKeys.has(key)) errors.push(`Componente duplicado: ${key}`);
    compKeys.add(key);
  }

  const stackIds = new Set();
  for (const s of reg.stacks) {
    if (!s.template?.id || !s.template?.name || !Array.isArray(s.nodes) || s.nodes.length === 0) {
      errors.push(`Stack inválida (obrigatório: template.id, template.name, nodes[]): ${JSON.stringify(s.template?.id || s)}`);
    }
    if (s.template?.id) {
      if (stackIds.has(s.template.id)) errors.push(`Stack duplicada: ${s.template.id}`);
      stackIds.add(s.template.id);
    }
  }

  return errors;
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || 'list';

try {
  const reg = readRegistry();

  if (cmd === 'list') {
    console.log(`📦 Catálogo K8s Visual Sandbox (${REGISTRY_PATH})`);
    console.log(`  • Categorias extras (${reg.categories.length}):`, reg.categories.map(c => `${c.id} (${c.label})`).join(', ') || '(nenhuma)');
    console.log(`  • Componentes registrados (${reg.components.length}):`);
    reg.components.forEach(c => console.log(`     - [${c.category}] ${c.label} (type=${c.type})`));
    console.log(`  • Stacks registradas (${reg.stacks.length}):`);
    reg.stacks.forEach(s => console.log(`     - [${s.template.category}] ${s.template.id}: ${s.template.name} (${s.nodes.length} nós)`));
    process.exit(0);
  }

  if (cmd === 'validate') {
    const errors = validateRegistry(reg);
    if (errors.length > 0) {
      console.error('❌ Erros encontrados no catálogo:');
      errors.forEach(e => console.error(`  - ${e}`));
      process.exit(1);
    }
    console.log(`✅ Catálogo válido (${reg.categories.length} categorias, ${reg.components.length} componentes, ${reg.stacks.length} stacks).`);
    process.exit(0);
  }

  if (cmd === 'add-category') {
    if (!args.id || !args.label) throw new Error('Uso: add-category --id <id> --label "<label>"');
    const idx = reg.categories.findIndex(c => c.id === args.id);
    const entry = { id: args.id, label: args.label };
    if (idx >= 0) reg.categories[idx] = entry;
    else reg.categories.push(entry);
    writeRegistry(reg);
    console.log(`✅ Categoria '${args.id}' (${args.label}) registrada no catálogo.`);
    process.exit(0);
  }

  if (cmd === 'add-component') {
    const payload = readJsonArg(args);
    const items = Array.isArray(payload) ? payload : [payload];
    for (const comp of items) {
      if (!comp.type || !comp.label || !comp.category || !comp.defaultData) {
        throw new Error(`Componente inválido: faltam campos obrigatórios (type, label, category, defaultData) em ${comp.label || '?'}`);
      }
      const idx = reg.components.findIndex(
        c => c.label.toLowerCase() === comp.label.toLowerCase() && c.type === comp.type
      );
      if (idx >= 0) reg.components[idx] = comp;
      else reg.components.push(comp);
    }
    const errors = validateRegistry(reg);
    if (errors.length > 0) throw new Error(errors.join('; '));
    writeRegistry(reg);
    console.log(`✅ ${items.length} componente(s) registrado(s) em ${REGISTRY_PATH}.`);
    process.exit(0);
  }

  if (cmd === 'add-stack') {
    const payload = readJsonArg(args);
    if (!payload.template?.id || !payload.template?.name || !Array.isArray(payload.nodes)) {
      throw new Error('Stack inválida: forneça { template: { id, name, ... }, nodes: [...] }');
    }
    const idx = reg.stacks.findIndex(s => s.template.id === payload.template.id);
    if (idx >= 0) reg.stacks[idx] = payload;
    else reg.stacks.push(payload);
    const errors = validateRegistry(reg);
    if (errors.length > 0) throw new Error(errors.join('; '));
    writeRegistry(reg);
    console.log(`✅ Stack '${payload.template.id}' (${payload.nodes.length} nós) registrada em ${REGISTRY_PATH}.`);
    process.exit(0);
  }

  if (cmd === 'remove') {
    const kind = args.kind;
    const id = args.id;
    if (!kind || !id) throw new Error('Uso: remove --kind component|stack|category --id <id|label>');
    if (kind === 'category') {
      reg.categories = reg.categories.filter(c => c.id !== id);
    } else if (kind === 'component') {
      reg.components = reg.components.filter(c => c.label !== id && c.defaultData?.name !== id);
    } else if (kind === 'stack') {
      reg.stacks = reg.stacks.filter(s => s.template.id !== id);
    } else {
      throw new Error(`Tipo inválido: ${kind}`);
    }
    writeRegistry(reg);
    console.log(`✅ Removido ${kind} '${id}' do catálogo.`);
    process.exit(0);
  }

  throw new Error(`Comando desconhecido: '${cmd}'. Use: list | validate | add-category | add-component | add-stack | remove`);
} catch (err) {
  console.error(`❌ Erro: ${err.message}`);
  process.exit(1);
}
