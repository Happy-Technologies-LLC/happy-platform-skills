# MCP tool contract

`happy-platform-mcp-7.3.1.json` is the packaged compatibility contract for
`happy-platform-mcp` 7.3.1, taken from `tools/list`: each tool's argument names
and required arguments in normal mode, and the tool names in docs-only mode.
`npm run validate` checks `Tool:` blocks and inline `SN-*(...)` calls against
it. It does not create a runtime or peer dependency.

From this repository, refresh and verify it with:

```bash
npm run contract:refresh
npm run contract:check
```

Both commands install the pinned npm package into a temporary directory and ask
that server for its tools, so they need network access and a platform the server
ships a native build for. To use a binary that is already installed, add
`-- --server /path/to/happy-platform-mcp`. The default test suite reads only the
committed files and stays offline.

Review the manifest diff whenever the MCP version or registered tool inventory
changes. A version change requires a new versioned manifest (the version is set
in `scripts/mcp-server-client.mjs`) and a corresponding validator compatibility
decision.

`happy-platform-mcp-7.3.1-natural-language.json` records atomic phrases verified
against the 7.3.1 parser and negative fixtures that require encoded-query
precision. Verify it with the following command, which runs
`SN-Natural-Language-Search` on the released server against a local stub, never
against an instance:

```bash
npm run contract:nl-check
```

`mcp-hosted-skills.json` lists the skills that the MCP server vendors and serves
directly over MCP. A listed skill folder must be self-contained: its name equals
its folder and frontmatter `name`, it links to no file outside the folder, it
names other skills by name, and it holds for any 7.x server.
`test/mcp-hosted-skills.test.js` enforces these rules.

`task4-skill-version-baseline.json` snapshots the historical skill paths and
versions used by the Task 4 migration tests. Keeping this baseline in the
package makes the version assertions deterministic in shallow source checkouts;
the default test suite does not require the referenced Git commits to exist.
