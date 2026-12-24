import { describe, expect, test } from '@jest/globals';
import { existsSync } from 'fs';
import { readFile, readdir } from 'fs/promises';
import yaml from 'js-yaml';
import { basename, dirname, join, relative, resolve, sep } from 'path';
import { fileURLToPath } from 'url';

const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = async path => JSON.parse(await readFile(join(root, path), 'utf8'));
const manifest = await readJson('contracts/mcp-hosted-skills.json');
const tools = new Set(Object.keys((await readJson('contracts/happy-platform-mcp-7.3.1.json')).tools));
const catalogPaths = (await readdir(join(root, 'skills'), { recursive: true }))
  .filter(path => path.endsWith(`${sep}SKILL.md`))
  .map(path => dirname(path).split(sep).join('/'));

/** Limits Claude applies to skills served over MCP. */
const MAX_SKILLS = 100;
const MAX_LIST_BYTES = 512 * 1024;
const MAX_SKILL_BYTES = 1024 * 1024;

function frontmatterSource(content) {
  return content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)?.[1];
}

function scalarStrings(value) {
  if (typeof value !== 'object' || value === null) return [value];
  return Object.values(value).flatMap(scalarStrings);
}

/** Frontmatter values that another YAML reader could type or split differently. */
function frontmatterErrors(source) {
  const errors = [];
  const anchors = new Set();
  const typed = yaml.safeLoad(source, {
    listener: (event, state) => { if (event === 'close' && state.anchor) anchors.add(state.anchor); }
  });
  const text = yaml.safeLoad(source, { schema: yaml.FAILSAFE_SCHEMA });
  if (anchors.size > 0) errors.push(`YAML anchors: ${[...anchors].join(', ')}`);
  if (JSON.stringify(typed) !== JSON.stringify(text)) errors.push('a value is not read as a string; quote it');
  for (const value of scalarStrings(text)) {
    if (/^(?:y|n|yes|no|on|off|true|false|null|~|\d+(?::\d+)+)$/i.test(value)) {
      errors.push(`value can be retyped: ${value}`);
    }
    if (value.includes('---')) errors.push(`value contains "---": ${value}`);
  }
  return errors;
}

/** Relative link targets in Markdown prose, ignoring code. */
function relativeLinks(markdown) {
  const prose = markdown
    .replace(/^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1[^\n]*$/gm, '')
    .replace(/`[^`\n]*`/g, '');
  return [...prose.matchAll(/\]\(\s*<?([^)\s>]+)|^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm)]
    .map(match => match[1] ?? match[2])
    .filter(target => !/^(?:https?:|mailto:|#)/i.test(target));
}

/** Errors that stop a skill folder from being served on its own. */
function selfContainmentErrors(folder, file, content) {
  const errors = [];
  for (const target of relativeLinks(content)) {
    const resolved = resolve(dirname(file), target.split('#')[0]);
    if (relative(folder, resolved).startsWith('..') || !existsSync(resolved)) {
      errors.push(`link leaves the skill folder or is broken: ${target}`);
    }
  }
  for (const path of catalogPaths) {
    if (new RegExp(`(?<![\\w/.-])(?:skills/)?${path}(?![\\w-])`).test(content)) {
      errors.push(`names another skill by path, use its name: ${path}`);
    }
  }
  if (/(?<![\w/.-])contracts\//.test(content)) errors.push('refers to a repository contract file');
  return errors;
}

async function skillFiles(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter(entry => !entry.isDirectory()).map(entry => join(entry.parentPath, entry.name));
}

describe('skills served by the MCP server', () => {
  test('manifest is sorted, unique and within the served list limits', async () => {
    expect(manifest.schema).toBe(1);
    const names = manifest.skills.map(skill => skill.name);
    expect(names).toEqual([...new Set(names)].sort());
    expect(names.length).toBeGreaterThan(0);
    expect(names.length).toBeLessThanOrEqual(MAX_SKILLS);

    let listBytes = 0;
    for (const { path } of manifest.skills) {
      const content = await readFile(join(root, path, 'SKILL.md'), 'utf8');
      listBytes += Buffer.byteLength(JSON.stringify(yaml.safeLoad(frontmatterSource(content))));
    }
    expect(listBytes).toBeLessThanOrEqual(MAX_LIST_BYTES);
  });

  test.each(manifest.skills)('$name can be served on its own', async ({ name, path }) => {
    expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(name.length).toBeLessThanOrEqual(64);
    expect(path).toMatch(/^skills\/[a-z0-9-]+\/[a-z0-9-]+$/);
    expect(basename(path)).toBe(name);

    const folder = join(root, path);
    const skill = await readFile(join(folder, 'SKILL.md'), 'utf8');
    expect(Buffer.byteLength(skill)).toBeLessThanOrEqual(MAX_SKILL_BYTES);
    const source = frontmatterSource(skill);
    expect(source).toBeDefined();
    expect(frontmatterErrors(source)).toEqual([]);
    expect(yaml.safeLoad(source).name).toBe(name);

    const errors = [];
    for (const file of await skillFiles(folder)) {
      const content = await readFile(file, 'utf8');
      const label = relative(folder, file);
      errors.push(...selfContainmentErrors(folder, file, content).map(error => `${label}: ${error}`));
      for (const [tool] of content.matchAll(/\bSN-[A-Za-z0-9-]*[A-Za-z0-9]\b/g)) {
        if (!tools.has(tool)) errors.push(`${label}: unknown MCP tool: ${tool}`);
      }
    }
    expect(errors).toEqual([]);
  });

  test.each([
    ['a number', 'name: a\nversion: 1.0'],
    ['a sexagesimal number', 'name: a\nat: 12:30'],
    ['a YAML 1.1 boolean', 'name: a\nflag: yes'],
    ['an anchor', 'name: &n a\ncopy: *n'],
    ['a document marker in a value', 'name: "a --- b"']
  ])('rejects frontmatter with %s', (_case, source) => {
    expect(frontmatterErrors(source)).not.toEqual([]);
  });

  test('rejects links and skill paths that leave the folder', () => {
    const folder = join(root, manifest.skills[0].path);
    const content = 'See [other](../other/SKILL.md), [missing](none.md) and `itsm/incident-triage`.';
    expect(selfContainmentErrors(folder, join(folder, 'SKILL.md'), content)).toHaveLength(3);
  });
});
