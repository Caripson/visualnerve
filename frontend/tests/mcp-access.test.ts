import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assertMcpAccess,
  defaultBridgeUrl,
  localBridgeUrl,
  legacyBridgeUpgrade,
  mcpAccess,
  workspaceBridgeUrl,
} from '../src/integration/access';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe('local browser MCP capability', () => {
  it('defaults invalid and absent grants to Off', () => {
    for (const value of [undefined, null, true, 'readwrite', 'off'])
      expect(mcpAccess(value)).toBe('off');
  });
  it('allows reads, diagram export and exact analysis previews with a read-only grant', () => {
    assertMcpAccess('read', '/diagrams', 'GET');
    assertMcpAccess('read', '/export', 'POST');
    assertMcpAccess('read', '/sql/preview', 'POST');
    assertMcpAccess('read', '/api/v1/sql/preview', 'POST');
    assertMcpAccess('read', '/code/languages', 'GET');
    assertMcpAccess('read', '/code/preview', 'POST');
    assertMcpAccess('read', '/api/v1/code/preview', 'POST');
    assertMcpAccess('read', '/diagram-files/preview', 'POST');
    assertMcpAccess('read', '/api/v1/diagram-files/preview', 'POST');
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'])
      expect(() => assertMcpAccess('read', '/nodes/test', method)).toThrow(/read-only/);
  });
  it('does not allow export-like paths to bypass mutation restrictions', () => {
    for (const path of [
      '/exports',
      '/workspace/import',
      '/export/../diagrams',
      '/settings/mcp-access',
      '/sql/diagrams',
      '/sql/preview/../diagrams',
      '/sql/preview?save=true',
      '/sql/preview/extra',
      '/sql/preview#save',
      '/code/diagrams',
      '/code/preview/../diagrams',
      '/code/preview?save=true',
      '/code/preview/extra',
      '/code/preview#save',
      '/import',
      '/diagram-files/preview/../import',
      '/diagram-files/preview?save=true',
      '/diagram-files/preview/extra',
      '/diagram-files/preview#save',
    ])
      expect(() => assertMcpAccess('read', path, 'POST')).toThrow();
    for (const method of ['PUT', 'PATCH', 'DELETE'])
      expect(() => assertMcpAccess('read', '/diagram-files/preview', method)).toThrow();
  });
  it('lets a read-only grant create and cancel only exact Stage frame job routes', () => {
    const exports = '/diagrams/00000000-0000-4000-8000-000000000022/studio/frame-exports';
    const job = `${exports}/00000000-0000-4000-8000-000000000033`;
    assertMcpAccess('read', exports, 'POST');
    assertMcpAccess('read', job, 'DELETE');
    assertMcpAccess('read', `${job}/result?offset=0&limit=7`, 'GET');
    for (const [path, method] of [
      [`${exports}?format=svg`, 'POST'],
      [`${exports}/../commands`, 'POST'],
      [`${job}/result`, 'DELETE'],
      [`${job}?offset=0`, 'DELETE'],
      [job, 'PATCH'],
    ])
      expect(() => assertMcpAccess('read', path, method)).toThrow(/read-only/);
    expect(() => assertMcpAccess('off', job, 'GET')).toThrow(/off/);
  });

  it('lets a read-only grant run an isolated Studio Behavior trial on its exact route', () => {
    const trial = '/diagrams/00000000-0000-4000-8000-000000000022/studio/behavior-trials';
    assertMcpAccess('read', trial, 'POST');
    assertMcpAccess('read', `/api/v1${trial}`, 'POST');
    for (const [path, method] of [
      [`${trial}?save=true`, 'POST'],
      [`${trial}/extra`, 'POST'],
      [`${trial}#run`, 'POST'],
      [trial, 'PUT'],
      [trial, 'DELETE'],
    ])
      expect(() => assertMcpAccess('read', path, method)).toThrow(/read-only/);
  });
  it('accepts only literal loopback bridge destinations', () => {
    for (const url of [
      'ws://127.0.0.1:47417/bridge',
      'ws://127.0.0.1:4317/bridge',
      'wss://localhost:4317/bridge',
      'wss://[::1]:4317/bridge',
    ])
      expect(localBridgeUrl(url).pathname).toBe('/bridge');
    for (const url of [
      'wss://visualnerve.example.com/bridge',
      'ws://192.168.1.2/bridge',
      'ws://localhost.attacker.example/bridge',
      'ws://127.0.0.1:4317/other',
      'ws://localhost/bridge?token=secret',
      'https://localhost/bridge',
      'ws://user:pass@localhost/bridge',
    ])
      expect(() => localBridgeUrl(url)).toThrow();
  });
  it('uses the dedicated port for new hosted workspaces without changing saved destinations', () => {
    vi.stubEnv('DEV', false);
    vi.stubGlobal('location', new URL('https://app.visualnerve.com/'));
    expect(defaultBridgeUrl()).toBe('ws://127.0.0.1:47417/bridge');
    expect(workspaceBridgeUrl(undefined, false)).toBe('ws://127.0.0.1:47417/bridge');
    expect(workspaceBridgeUrl(undefined, true)).toBe('ws://127.0.0.1:4317/bridge');
    expect(workspaceBridgeUrl('wss://localhost:9443/bridge', true)).toBe(
      'wss://localhost:9443/bridge',
    );
  });
  it.each(['http://127.0.0.1:4327/', 'https://localhost:9443/', 'http://[::1]:4329/'])(
    'retains the exact local server origin at %s',
    (origin) => {
      vi.stubEnv('DEV', false);
      vi.stubGlobal('location', new URL(origin));
      const expected = `${origin.replace(/^http/, 'ws')}bridge`;
      expect(defaultBridgeUrl()).toBe(expected);
      expect(workspaceBridgeUrl(undefined, true)).toBe(expected);
    },
  );
  it('uses the dedicated local bridge for the Vite development server', () => {
    vi.stubEnv('DEV', true);
    vi.stubGlobal('location', new URL('http://127.0.0.1:5173/'));
    expect(defaultBridgeUrl()).toBe('ws://127.0.0.1:47417/bridge');
  });
});

it.each([
  ['ws://127.0.0.1:4317/bridge', 'ws://127.0.0.1:47417/bridge'],
  ['wss://localhost:4317/bridge', 'wss://localhost:47417/bridge'],
  ['wss://[::1]:4317/bridge', 'wss://[::1]:47417/bridge'],
  ['ws://127.0.0.1:47417/bridge', undefined],
  ['wss://localhost:9443/bridge', undefined],
  ['ws://untrusted.example:4317/bridge', undefined],
  ['ws://localhost:4317/bridge?token=secret', undefined],
])(
  'offers a port-only upgrade for %s without inventing a different host or TLS policy',
  (address, expected) => {
    expect(legacyBridgeUpgrade(address)).toBe(expected);
  },
);
