#!/usr/bin/env node

import { readFile, writeFile } from 'fs/promises';
import { basename, dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { MCP_PACKAGE, MCP_VERSION, option, withServer } from './mcp-server-client.mjs';

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

async function listTools(request) {
  const tools = [];
  let cursor;
  do {
    const page = await request('tools/list', cursor ? { cursor } : {});
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);

  tools.sort((left, right) => (left.name < right.name ? -1 : 1));
  if (new Set(tools.map(tool => tool.name)).size !== tools.length) {
    throw new Error('MCP server lists duplicate tool names');
  }
  return tools;
}

/** Argument names a tool accepts, and those every call must pass (in every `oneOf` form). */
function toolArguments({ inputSchema }) {
  const forms = inputSchema.oneOf ?? [];
  const properties = [inputSchema, ...forms].flatMap(schema => Object.keys(schema.properties ?? {}));
  const [first, ...rest] = forms.map(form => form.required ?? []);
  const formRequired = (first ?? []).filter(name => rest.every(names => names.includes(name)));
  return {
    properties: [...new Set(properties)].sort(),
    required: [...new Set([...(inputSchema.required ?? []), ...formRequired])].sort()
  };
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
      schemaVersion: 3,
      package: MCP_PACKAGE,
      version,
      source: {
        repository: 'Happy-Technologies-LLC/happy-platform-mcp',
        method: 'tools/list'
      },
      tools: Object.fromEntries(
        (await listTools(normal.request)).map(tool => [tool.name, toolArguments(tool)])
      ),
      docsOnlyTools: (await listTools(docsOnly.request)).map(tool => tool.name)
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
    console.log(`Wrote ${Object.keys(contract.tools).length} tools to ${outputPath}`);
  }
}
