#!/usr/bin/env node

import { readFile } from 'fs/promises';
import { createServer } from 'http';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { MCP_PACKAGE, MCP_VERSION, option, withServer } from './mcp-server-client.mjs';

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Reads the parsed query and the reported leftover text from SN-Natural-Language-Search output. */
export function parseSearchResult(text) {
  if (text.startsWith('❌ Unable to parse query:')) {
    return { encodedQuery: '', unmatchedText: text.match(/^Unmatched text: "(.*)"$/m)?.[1] ?? '' };
  }
  const encodedQuery = text.match(/^\*\*Parsed Encoded Query:\*\* `(.*)`$/m)?.[1];
  if (encodedQuery === undefined) {
    throw new Error(`Unrecognized SN-Natural-Language-Search output:\n${text.slice(0, 500)}`);
  }
  return { encodedQuery, unmatchedText: text.match(/\*\*Unrecognized:\*\* "(.*)"$/m)?.[1] ?? '' };
}

/** Runs every fixture query against the server, with an empty loopback stub as the instance. */
async function checkFixtures(fixture, server) {
  const stub = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end('{"result":[]}');
  });
  await new Promise(done => stub.listen(0, '127.0.0.1', done));

  try {
    return await withServer({ server, version: fixture.version }, async start => {
      const { serverInfo, request } = await start({
        env: {
          SERVICENOW_INSTANCE_URL: `http://127.0.0.1:${stub.address().port}`,
          SERVICENOW_USERNAME: 'contract',
          SERVICENOW_PASSWORD: 'contract'
        }
      });
      if (serverInfo.version !== fixture.version) {
        throw new Error(`MCP version mismatch: fixture is ${fixture.version}, server is ${serverInfo.version}`);
      }

      const failures = [];
      const run = async (entry, encodedQuery, unmatchedText, label) => {
        const result = await request('tools/call', {
          name: 'SN-Natural-Language-Search',
          arguments: { table: entry.table, query: entry.query, limit: 1 }
        });
        const actual = parseSearchResult(result.content[0].text);
        if (actual.encodedQuery !== encodedQuery || actual.unmatchedText !== unmatchedText) {
          failures.push(`${entry.query}: ${label}; expected ${encodedQuery} / ${unmatchedText}; got ${actual.encodedQuery} / ${actual.unmatchedText}`);
        }
      };

      for (const entry of fixture.supported) {
        await run(entry, entry.encodedQuery, entry.unmatchedText, 'supported phrase changed');
      }
      for (const entry of fixture.precisionOnly) {
        await run(entry, entry.observedEncodedQuery, entry.observedUnmatchedText, 'review the precision-only guidance');
      }
      return failures;
    });
  } finally {
    stub.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fixturePath = resolve(option(
    '--fixture',
    join(repositoryRoot, 'contracts', `${MCP_PACKAGE}-${MCP_VERSION}-natural-language.json`)
  ));
  const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  const failures = await checkFixtures(fixture, option('--server'));

  if (failures.length > 0) {
    throw new Error(`Natural-language contract mismatch:\n${failures.join('\n')}`);
  }

  console.log(`Natural-language contract verified: ${fixture.supported.length} supported, ${fixture.precisionOnly.length} precision-only fixtures`);
}
