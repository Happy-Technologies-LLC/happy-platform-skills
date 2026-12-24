import { describe, expect, test } from '@jest/globals';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises';
import { spawnSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { SkillValidator } from '../src/validator.js';

const contractUrl = new URL('../contracts/happy-platform-mcp-7.3.1.json', import.meta.url);
const contract = JSON.parse(await readFile(contractUrl, 'utf8'));

async function catalogMarkdown() {
  const skillsUrl = new URL('../skills/', import.meta.url);
  const paths = (await readdir(skillsUrl, { recursive: true }))
    .filter(path => path.endsWith('.md'));
  return Promise.all(paths.map(async path => ({
    path: `skills/${path}`,
    content: await readFile(new URL(path, skillsUrl), 'utf8')
  })));
}

/** A stdio MCP server that lists tools in two pages, or one docs tool with --docs-only. */
function fakeMcpServer(version) {
  return `
const docsOnly = process.argv.includes('--docs-only');
let buffer = '';
process.stdin.on('data', chunk => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf('\\n')) >= 0) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (message.id === undefined) continue;
    const tool = name => ({ name, inputSchema: { type: 'object' } });
    let result = { serverInfo: { name: 'fake', version: '${version}' } };
    if (message.method === 'tools/list') {
      if (docsOnly) result = { tools: [tool('SN-Docs-One')] };
      else if (message.params.cursor) result = { tools: [tool('SN-Alpha')] };
      else result = { tools: [tool('SN-Zeta'), tool('SN-Docs-One')], nextCursor: '2' };
    }
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\\n');
  }
});
`;
}

function naturalLanguageSearchSchemaErrors(path, markdown) {
  const errors = [];
  for (const match of markdown.matchAll(/^```[^\n]*\n([\s\S]*?)^```[ \t]*$/gm)) {
    const lines = match[1].split('\n');
    const baseLine = markdown.slice(0, match.index).split('\n').length;
    let active = null;
    const flush = () => {
      if (!active || active.tool !== 'SN-Natural-Language-Search') return;
      const parameters = active.lines.join('\n');
      if (/^\s*(?:table_name|tables)\s*:/m.test(parameters)) errors.push(`${path}:${active.line}: obsolete table argument`);
      if (!/^\s*table\s*:/m.test(parameters)) errors.push(`${path}:${active.line}: missing table argument`);
    };
    lines.forEach((line, index) => {
      const toolMatch = line.match(/^\s*Tool:\s*(SN-[A-Za-z0-9-]+)\s*$/);
      if (toolMatch) {
        flush();
        active = { tool: toolMatch[1], line: baseLine + index + 1, lines: [] };
      } else if (active) {
        active.lines.push(line);
      }
    });
    flush();
  }

  for (const match of markdown.matchAll(/\bSN-Natural-Language-Search\s*\(([^)]*)\)/g)) {
    const args = match[1];
    const line = markdown.slice(0, match.index).split('\n').length;
    if (/\b(?:table_name|tables)\s*:/.test(args)) errors.push(`${path}:${line}: obsolete inline table argument`);
    if (!/\btable\s*:/.test(args)) errors.push(`${path}:${line}: missing inline table argument`);
  }

  for (const match of markdown.matchAll(/^.*\bSN-Natural-Language-Search\b.*$/gm)) {
    const lineText = match[0];
    if (/^\s*Tool:\s*SN-Natural-Language-Search\s*$/.test(lineText)) continue;
    const line = markdown.slice(0, match.index).split('\n').length;
    if (/\b(?:table_name|tables)\s*[:=]/.test(lineText)) errors.push(`${path}:${line}: obsolete prose table argument`);
    const hasOperativeQueryArgument = /(?:\bquery\s*[:=]|`query`)/i.test(lineText);
    if (hasOperativeQueryArgument && !/\btable\b/.test(lineText)) errors.push(`${path}:${line}: missing prose table argument`);
  }

  for (const match of markdown.matchAll(/^```(?:json|jsonc)?\s*\n([\s\S]*?)^```[ \t]*$/gm)) {
    const block = match[1];
    if (!/["'](?:name|tool)["']\s*:\s*["']SN-Natural-Language-Search["']/.test(block)) continue;
    const line = markdown.slice(0, match.index).split('\n').length;
    if (/["'](?:table_name|tables)["']\s*:/.test(block)) errors.push(`${path}:${line}: obsolete JSON table argument`);
    if (!/["']table["']\s*:/.test(block)) errors.push(`${path}:${line}: missing JSON table argument`);
  }
  return errors;
}

function skill({ tools = ['SN-Query-Table'], body = 'Tool: SN-Query-Table\nParameters:\n  table_name: incident' } = {}) {
  const serializedTools = tools.map(tool => tool === null ? 'null' : String(tool)).join(', ');
  return `---
name: contract-fixture
version: 1.0.0
description: Contract fixture
tools:
  mcp: [${serializedTools}]
---

## Overview

Exercise the MCP tool contract validator.

## Prerequisites

- Access to the contract fixture

## Procedure

${body}

This procedure contains enough detail to satisfy the fixture validator.
`;
}

describe('Happy Platform MCP 7.3.1 tool contract', () => {
  test('contains exactly 64 unique tools and source metadata', () => {
    expect(contract.schemaVersion).toBe(3);
    expect(contract.package).toBe('happy-platform-mcp');
    expect(contract.version).toBe('7.3.1');
    expect(contract.source).toEqual({
      repository: 'Happy-Technologies-LLC/happy-platform-mcp',
      method: 'tools/list'
    });
    const names = Object.keys(contract.tools);
    expect(names).toHaveLength(64);
    expect(contract.tools['SN-Query-Table'].properties).toContain('table_name');
    expect(contract.tools['SN-Query-Table'].required).toEqual(['table_name']);
    expect(contract.docsOnlyTools).toEqual([
      'SN-Docs-Families',
      'SN-Docs-Get',
      'SN-Docs-Search',
      'SN-Docs-Status',
      'SN-Docs-Sync',
      'SN-Register-Instance'
    ]);
    expect(names).toEqual(expect.arrayContaining(contract.docsOnlyTools));
  });

  test('rejects an unsupported frontmatter MCP tool with path and name', () => {
    const result = new SkillValidator().validate(
      skill({ tools: ['SN-Query-Table', 'SN-Imaginary-Tool'] }),
      'fixtures/unsupported-frontmatter'
    );
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/fixtures\/unsupported-frontmatter.*SN-Imaginary-Tool/);
  });

  test.each([
    ['Tool declaration', 'Tool: SN-Imaginary-Tool'],
    ['exact invocation', 'SN-Imaginary-Tool({ table_name: "incident" })'],
    ['exact inline reference', 'Use `SN-Imaginary-Tool` for this operation.']
  ])('rejects unsupported body %s with path and name', (_label, body) => {
    const result = new SkillValidator().validate(skill({ body }), 'fixtures/unsupported-body');
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/fixtures\/unsupported-body.*SN-Imaginary-Tool/);
  });

  test('accepts supported frontmatter and operative body tools', () => {
    const result = new SkillValidator().validate(skill({
      tools: ['SN-Get-Record', 'SN-Natural-Language-Search', 'SN-Docs-Search'],
      body: [
        'Tool: SN-Get-Record',
        'Parameters:',
        '  table_name: incident',
        '  # a nested value is not a tool argument',
        '  sys_id: <sys_id>',
        'SN-Natural-Language-Search({ table: "incident", query: "active incidents" })',
        'SN-Update-Record(table_name: incident, sys_id: X, data: {state: 2, impact: 1})',
        'Tool: SN-Docs-Status'
      ].join('\n')
    }), 'fixtures/supported');
    expect(result.errors).toEqual([]);
  });

  test.each([
    ['a Tool block', 'Tool: SN-Query-Table\nParameters:\n  tabel_name: incident'],
    ['an inline call', 'SN-Query-Table(tabel_name: incident, query: active=true)']
  ])('rejects a wrong or missing argument in %s', (_label, body) => {
    const result = new SkillValidator().validate(skill({ body }), 'fixtures/wrong-argument');
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/Unsupported argument for SN-Query-Table: tabel_name/);
    expect(result.errors.join('\n')).toMatch(/Missing required argument for SN-Query-Table: table_name/);
  });

  test.each([
    ['other server tool', ['Jira-Get-Issue']],
    ['number', [42]],
    ['null', [null]]
  ])('rejects invalid tools.mcp entry: %s', (_label, mcp) => {
    const result = new SkillValidator().validate(skill({ tools: mcp }), 'fixtures/invalid-mcp-entry');
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/tools\.mcp/);
  });

  test('accepts exact supported tools.mcp strings', () => {
    const result = new SkillValidator().validate(skill({
      tools: ['SN-Query-Table', 'SN-Natural-Language-Search']
    }), 'fixtures/valid-mcp-entry');
    expect(result.errors).toEqual([]);
  });

  test('natural-language search examples use the table argument', async () => {
    const errors = (await catalogMarkdown()).flatMap(({ path, content }) =>
      naturalLanguageSearchSchemaErrors(path, content));
    expect(errors).toEqual([]);
  });

  test.each([
    ['singular legacy key', '```text\nTool: SN-Natural-Language-Search\nParameters:\n  table_name: incident\n  query: active incidents\n```'],
    ['plural legacy key', '```text\nTool: SN-Natural-Language-Search\nParameters:\n  tables: cmdb_ci\n  query: production servers\n```'],
    ['missing non-incident target', '```text\nTool: SN-Natural-Language-Search\nParameters:\n  query: published knowledge articles\n```'],
    ['legacy inline key', '`SN-Natural-Language-Search({ table_name: "problem", query: "open problems" })`']
  ])('detects natural-language search schema drift: %s', (_label, markdown) => {
    expect(naturalLanguageSearchSchemaErrors('fixture.md', markdown)).not.toEqual([]);
  });

  test.each([
    ['JSON invocation', '```json\n{"name":"SN-Natural-Language-Search","arguments":{"table_name":"incident","query":"P1"}}\n```'],
    ['quick-reference row', '| `SN-Natural-Language-Search` | `table_name: incident`, `query` |'],
    ['prose invocation', 'Call `SN-Natural-Language-Search` with `table_name: incident` and a query.']
  ])('detects natural-language schema drift in %s', (_label, markdown) => {
    expect(naturalLanguageSearchSchemaErrors('fixture.md', markdown)).not.toEqual([]);
  });

  test('accepts table for non-incident search without flagging an adjacent query-table block', () => {
    const markdown = `\`\`\`text
Tool: SN-Natural-Language-Search
Parameters:
  table: kb_knowledge
  query: published VPN articles

Tool: SN-Query-Table
Parameters:
  table_name: incident
  query: active=true
\`\`\`

\`SN-Natural-Language-Search({ table: "problem", query: "open problems" })\``;
    expect(naturalLanguageSearchSchemaErrors('fixture.md', markdown)).toEqual([]);
  });

  test('the complete catalog, root skill, README, and authoring docs satisfy the contract', async () => {
    const results = await SkillValidator.validateAll({ includeContractDocuments: true });
    const validatedPaths = results.map(result => result.path);
    expect(validatedPaths).toEqual(expect.arrayContaining([
      'SKILL.md',
      'README.md',
      'docs/CREATING_SKILLS.md',
      'docs/RELEASING.md',
      'docs/SKILL_SPEC.md'
    ]));
    const contractErrors = results.flatMap(result => result.errors
      .filter(error => /unsupported (?:MCP )?tool|argument for SN-/i.test(error))
      .map(error => `${result.path}: ${error}`));
    expect(contractErrors).toEqual([]);
  });

  test('refresh script generates and checks a contract from a server tool list', async () => {
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'mcp-contract-'));
    try {
      const server = join(temporaryRoot, 'server.cjs');
      const output = join(temporaryRoot, 'contract.json');
      const script = new URL('../scripts/refresh-mcp-tool-contract.mjs', import.meta.url);
      const run = (...args) => spawnSync(
        process.execPath,
        [script.pathname, '--server', server, ...args],
        { encoding: 'utf8' }
      );

      await writeFile(server, fakeMcpServer('7.3.1'));
      expect(run('--output', output).status).toBe(0);
      const generated = JSON.parse(await readFile(output, 'utf8'));
      expect(Object.keys(generated.tools)).toEqual(['SN-Alpha', 'SN-Docs-One', 'SN-Zeta']);
      expect(generated.tools['SN-Alpha']).toEqual({ properties: [], required: [] });
      expect(generated.docsOnlyTools).toEqual(['SN-Docs-One']);

      expect(run('--output', output, '--check').status).toBe(0);
      await writeFile(output, '{}\n');
      expect(run('--output', output, '--check').status).not.toBe(0);

      const sentinel = '{"sentinel":true}\n';
      await writeFile(output, sentinel);
      await writeFile(server, fakeMcpServer('7.4.0'));
      expect(run('--output', output).status).not.toBe(0);
      expect(await readFile(output, 'utf8')).toBe(sentinel);

      const versionedOutput = join(temporaryRoot, 'happy-platform-mcp-7.3.1.json');
      await writeFile(versionedOutput, sentinel);
      expect(run('--output', versionedOutput).status).not.toBe(0);
      expect(await readFile(versionedOutput, 'utf8')).toBe(sentinel);
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  });
});
