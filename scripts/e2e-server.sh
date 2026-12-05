#!/usr/bin/env bash
set -euo pipefail
VN_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VN_E2E_STATIC="$(cd "${VN_STUDIO_ALPHA_BUILD:-$VN_ROOT/public}" && pwd)"
VN_E2E_TLS="$(mktemp -d /tmp/visual-nerve-e2e-tls.XXXXXX)"
VN_E2E_PIDS=()
cleanup() {
  for pid in "${VN_E2E_PIDS[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${VN_E2E_PIDS[@]}"; do wait "$pid" 2>/dev/null || true; done
  rm -rf "$VN_E2E_TLS"
}
trap cleanup EXIT INT TERM
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$VN_E2E_TLS/key.pem" -out "$VN_E2E_TLS/cert.pem" -subj '/CN=public-app.test' -addext 'subjectAltName=DNS:public-app.test,IP:127.0.0.1' 2>/dev/null
"$VN_ROOT/bin/visual-nerve" --static "$VN_E2E_STATIC" --bridge --addr 127.0.0.1:4327 &
VN_E2E_PIDS+=($!)
"$VN_ROOT/bin/visual-nerve" --static "$VN_E2E_STATIC" --bridge --addr 127.0.0.1:4329 --allowed-origin https://public-app.test:4340 --allowed-origin https://public-app.test:4341 --allowed-origin https://visualnerve.caripson.com --tls-cert "$VN_E2E_TLS/cert.pem" --tls-key "$VN_E2E_TLS/key.pem" &
VN_E2E_PIDS+=($!)
python3 "$VN_ROOT/scripts/e2e-static-server.py" --directory "$VN_E2E_STATIC" --cert "$VN_E2E_TLS/cert.pem" --key "$VN_E2E_TLS/key.pem" &
VN_E2E_PIDS+=($!)
node --input-type=module - "$VN_ROOT" "$VN_E2E_STATIC" "$VN_E2E_TLS/isolated-app" <<'JS'
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [root, source, output] = process.argv.slice(2);
const { buildAppSurface } = await import(pathToFileURL(resolve(root, 'scripts/build-app-surface.mjs')).href);
await buildAppSurface(source, output, { appOrigin: 'https://public-app.test:4341', bridgePorts: [4329] });
JS
python3 "$VN_ROOT/scripts/e2e-static-server.py" --directory "$VN_E2E_TLS/isolated-app" --port 4341 --app-headers --cert "$VN_E2E_TLS/cert.pem" --key "$VN_E2E_TLS/key.pem" &
VN_E2E_PIDS+=($!)
wait -n "${VN_E2E_PIDS[@]}"
