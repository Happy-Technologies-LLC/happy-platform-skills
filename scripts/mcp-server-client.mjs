/**
 * Minimal stdio JSON-RPC client for the released Happy Platform MCP server,
 * shared by the contract scripts. The server runs with a clean environment in an
 * empty temporary directory, so no local registry, keychain entry or `.env` file
 * can change what it reports.
 */
import { spawn, spawnSync } from 'child_process';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

export const MCP_VERSION = '7.3.1';
export const MCP_PACKAGE = 'happy-platform-mcp';

const PROTOCOL_VERSION = '2025-06-18';
const REQUEST_TIMEOUT_MS = 60000;

export function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

/** Installs the released npm package into `directory` and returns its launcher. */
function installServer(version, directory) {
  const result = spawnSync('npm', [
    'install', '--prefix', directory, '--no-save', '--no-audit', '--no-fund',
    `${MCP_PACKAGE}@${version}`
  ], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`Could not install ${MCP_PACKAGE}@${version}:\n${result.stderr}`);
  }
  return join(directory, 'node_modules', MCP_PACKAGE, 'bin', `${MCP_PACKAGE}.js`);
}

/**
 * Calls `callback` with a `start({ args, env })` function for the given server
 * (a binary or a Node launcher script), or for the npm package at `version`
 * when `server` is not set.
 */
export async function withServer({ server, version }, callback) {
  const root = await mkdtemp(join(tmpdir(), 'mcp-server-'));
  const sessions = [];
  try {
    const executable = server ? resolve(server) : installServer(version, root);
    const isScript = /\.[cm]?js$/.test(executable);

    const start = async ({ args = [], env = {} } = {}) => {
      const child = spawn(
        isScript ? process.execPath : executable,
        isScript ? [executable, ...args] : args,
        {
          cwd: root,
          env: {
            PATH: process.env.PATH,
            SystemRoot: process.env.SystemRoot,
            HOME: root,
            USERPROFILE: root,
            HAPPY_CONFIG_PATH: join(root, 'instances.json'),
            ...env
          },
          stdio: ['pipe', 'pipe', 'pipe']
        }
      );
      sessions.push(child);
      return connect(child);
    };

    return await callback(start);
  } finally {
    for (const child of sessions) child.kill();
    await rm(root, { recursive: true, force: true });
  }
}

async function connect(child) {
  const pending = new Map();
  let buffer = '';
  let stderr = '';
  let nextId = 0;

  const failAll = reason => {
    for (const { reject } of pending.values()) reject(new Error(`${reason}\n${stderr.slice(-2000)}`));
    pending.clear();
  };

  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim();
      buffer = buffer.slice(end + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      pending.get(message.id)?.resolve(message);
      pending.delete(message.id);
    }
  });
  child.on('error', error => failAll(`MCP server did not start: ${error.message}`));
  child.on('exit', code => failAll(`MCP server exited with code ${code}`));
  child.stdin.on('error', () => {});

  const send = message => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

  const request = async (method, params = {}) => {
    const id = ++nextId;
    let timer;
    const response = await new Promise((resolvePromise, reject) => {
      timer = setTimeout(() => reject(new Error(`MCP request timed out: ${method}\n${stderr.slice(-2000)}`)), REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve: resolvePromise, reject });
      send({ id, method, params });
    }).finally(() => clearTimeout(timer));
    if (response.error) throw new Error(`MCP ${method} failed: ${response.error.message}`);
    return response.result;
  };

  const { serverInfo } = await request('initialize', {
    protocolVersion: PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'happy-platform-skills-contract', version: '1' }
  });
  send({ method: 'notifications/initialized' });

  return { serverInfo, request };
}
