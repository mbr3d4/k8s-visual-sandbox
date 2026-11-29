#!/usr/bin/env bash
set -e

echo "=========================================================="
echo "   Iniciando K8s Visual Sandbox (Modo de Desenvolvimento) "
echo "=========================================================="

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Instalar dependências automaticamente caso node_modules não exista
if [ ! -d "$SCRIPT_DIR/server/node_modules" ]; then
  echo "📦 Instalando dependências do servidor..."
  npm --prefix "$SCRIPT_DIR/server" install
fi

if [ ! -d "$SCRIPT_DIR/client/node_modules" ]; then
  echo "📦 Instalando dependências do frontend..."
  npm --prefix "$SCRIPT_DIR/client" install
fi

# Iniciar servidor backend (com auto-reload --watch para desenvolvimento)
echo "▶ Iniciando API do Servidor (Porta 4000)..."
(cd "$SCRIPT_DIR/server" && exec npm run dev) &
SERVER_PID=$!

# Iniciar cliente frontend
echo "▶ Iniciando Frontend Vite (Porta 3000)..."
(cd "$SCRIPT_DIR/client" && exec npm run dev) &
CLIENT_PID=$!

cleanup() {
  echo ""
  echo "Encerrando processos..."
  pkill -P "$SERVER_PID" 2>/dev/null || true
  pkill -P "$CLIENT_PID" 2>/dev/null || true
  kill "$SERVER_PID" "$CLIENT_PID" 2>/dev/null || true
  exit 0
}

trap cleanup INT TERM

echo ""
echo "✨ K8s Visual Sandbox está pronto!"
echo "   Interface Web: http://localhost:3000"
echo "   API Backend:   http://localhost:4000"
echo ""
echo "Pressione CTRL+C para encerrar."

wait
