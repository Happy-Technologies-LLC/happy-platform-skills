#!/usr/bin/env node

import { readFile, writeFile } from 'fs/promises';
import { basename, dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { MCP_PACKAGE, MCP_VERSION, option, withServer } from './mcp-server-client.mjs';

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

async function listTools(request) {
  const names = [];
  let cursor;
  do {
    const page = await request('tools/list', cursor ? { cursor } : {});
    names.push(...page.tools.map(tool => tool.name));
    cursor = page.nextCursor;
  } while (cursor);

  const tools = [...new Set(names)].sort();
  if (tools.length !== names.length) throw new Error('MCP server lists duplicate tool names');
  return tools;
}

export async function buildContract({ server, version }) {
  return withServer({ server, version }, async start => {
    // tools/list sends nothing to ServiceNow; the placeholder credentials only select normal mode.
    const normal = await start({
      env: {
        SERVICENOW_INSTANCE_URL: 'https://example.invalid',
        SERVICENOW_USERNAME: 'contract',
        SERVICENOW_PASSWORD: 'contract'
      }
    });
    if (normal.serverInfo.version !== version) {
      throw new Error(`MCP version mismatch: expected ${version}, server is ${normal.serverInfo.version}`);
    }
    const docsOnly = await start({ args: ['--docs-only'] });

    return {
      schemaVersion: 2,
      package: MCP_PACKAGE,
      version,
      source: {
        repository: 'Happy-Technologies-LLC/happy-platform-mcp',
        method: 'tools/list'
      },
      tools: await listTools(normal.request),
      docsOnlyTools: await listTools(docsOnly.request)
    };
  });
}

export function serializeContract(contract) {
  return `${JSON.stringify(contract, null, 2)}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const outputPath = resolve(option('--output', join(repositoryRoot, 'contracts', `${MCP_PACKAGE}-${MCP_VERSION}.json`)));
  const filenameVersion = basename(outputPath).match(/^happy-platform-mcp-(\d+\.\d+\.\d+)\.json$/)?.[1];
  const contract = await buildContract({
    server: option('--server'),
    version: option('--expected-version', filenameVersion ?? MCP_VERSION)
  });
  const expected = serializeContract(contract);

  if (process.argv.includes('--check')) {
    const current = await readFile(outputPath, 'utf8');
    if (current !== expected) {
      console.error(`MCP tool contract is stale: ${outputPath}`);
      process.exitCode = 1;
    } else {
      console.log(`MCP tool contract is current: ${outputPath}`);
    }
  } else {
    await writeFile(outputPath, expected);
    console.log(`Wrote ${contract.tools.length} tools to ${outputPath}`);
  }
}
