---
name: mcp-server-installation
version: 2.0.0
description: Install or upgrade Happy Platform MCP 7.x with npm, Homebrew or Docker and configure secure, keychain-backed ServiceNow instance access
author: Happy Technologies LLC
tags: [development, mcp, installation, servicenow, configuration, authentication, upgrade]
platforms: [claude-code, claude-desktop, cursor, any]
tools:
  mcp: [SN-Register-Instance, SN-Set-Instance, SN-Get-Current-Instance, SN-Query-Table, SN-Natural-Language-Search]
  cli:
    - happy-platform-mcp instance add
    - happy-platform-mcp instance list
    - happy-platform-mcp instance update
    - happy-platform-mcp instance remove
    - happy-platform-mcp instance test
    - happy-platform-mcp instance migrate
    - happy-platform-mcp instance credential set
    - happy-platform-mcp instance credential bind
  native: [Bash, Read]
complexity: intermediate
estimated_time: 10-30 minutes
---

# Happy Platform MCP 7.x Installation

## Overview

Install Happy Platform MCP 7.x (a native binary), upgrade from 6.x, register one or more ServiceNow instances, and connect an MCP host without exposing authentication material to the model, MCP messages, logs, shell history, or client JSON. Keep the MCP-first policy: use live `SN-*` tools for ServiceNow work after local setup; use raw REST only when no MCP tool can perform the operation and the caller already has a locally managed credential helper.

## Prerequisites

- A supported platform: macOS (Apple silicon or Intel), Windows x64, or Linux x86_64/aarch64 with glibc 2.34 or newer (for example Ubuntu 22.04, Debian 12 or RHEL 9) and the `libdbus-1` library
- Node.js >= 20 for the npm install only; Homebrew, the release archives and the container image need no Node.js
- A local interactive terminal for masked prompts
- An OS keychain available to the current user (containers use environment variables instead)
- An MCP-capable client and appropriate ServiceNow access

There is no native build for Windows ARM64, for musl systems such as Alpine, or for glibc older than 2.34. On those Linux hosts use the container image. On Windows ARM64 the only npm option is the 6.x line (`happy-platform-mcp@6`), which is no longer supported and gets no security fixes.

## Procedure

### Step 1: Install the Server

With npm:

```bash
npm install -g happy-platform-mcp@7
happy-platform-mcp --version
```

An MCP host can instead launch the package with `npx -y happy-platform-mcp@7`. Do not add authentication material to its arguments or environment block.

With Homebrew:

```bash
brew install happy-technologies-llc/tap/happy-platform-mcp
happy-platform-mcp --version
```

With Docker. `docker run` does not pull a newer image on its own, so pull first:

```bash
docker pull nczitzer/happy-platform-mcp:7
docker run --rm nczitzer/happy-platform-mcp:7 happy-platform-mcp --version
```

Release archives for every supported platform are attached to each [GitHub Release](https://github.com/Happy-Technologies-LLC/happy-platform-mcp/releases), with checksums and provenance.

### Step 2: Upgrade from 6.x

Skip this step on a new installation.

The npm and Docker `latest` tags now deliver 7.x, so an unpinned `npx -y happy-platform-mcp` already runs it. The instance registry and saved keychain entries carry over, but 7.x sends a saved password or client secret only after it has been bound to the instance address. Run this once in a terminal for each instance whose secret 6.x saved:

```bash
happy-platform-mcp instance credential bind dev
```

Without a global install, run `npx -y happy-platform-mcp@7 instance credential bind dev`. The command asks you to re-enter the saved secret (input hidden) and to confirm the address it will be sent to. Until then, calls for that instance fail with `CREDENTIAL_ORIGIN_UNBOUND`. Secrets saved by 7.x are bound when they are saved.

Also check:

- macOS may ask once to let the new binary read the keychain items that 6.x created.
- Configurations that run a file inside the npm package (such as `src/stdio-server.js`) must use a command name: `happy-platform-mcp` for stdio, `happy-platform-mcp-http` for HTTP.
- The container image has no Node.js or shell. Replace `node` health probes with `happy-platform-mcp-http healthcheck`.

See [Migrating to 7](https://github.com/Happy-Technologies-LLC/happy-platform-mcp/blob/main/docs/MIGRATING_TO_7.md) for every behavior change.

### Step 3: Choose an Authentication Mode

Run `happy-platform-mcp instance add` locally. It gathers required values through interactive masked prompts and puts credential material in the OS keychain. The model must never ask the user to paste, echo, log, document, or send that material in an MCP call.

| Mode | Choose when | Local setup behavior |
|---|---|---|
| Basic | A named integration user is required | Prompts locally for the user identity and its credential |
| OAuth `client_credentials` | A non-interactive service integration is required | Prompts locally for client metadata and the client credential |
| OAuth password | A legacy resource-owner flow is explicitly required | Prompts locally for user and client credentials; prefer a stronger flow when possible |
| Public `authorization_code` with PKCE | Per-user browser sign-in is available | Direct zero-static-secret path; the browser flow stores refresh state in the OS keychain |

Use the local CLI lifecycle:

```bash
happy-platform-mcp instance add
happy-platform-mcp instance list
happy-platform-mcp instance test dev
happy-platform-mcp instance update dev
happy-platform-mcp instance remove dev
happy-platform-mcp instance migrate
```

`instance update` changes metadata only. Authentication changes require remove then re-add. Use `happy-platform-mcp instance credential set dev --type password` (or `--type client-secret`) only to rotate the credential of a registered instance or to complete a metadata-only registration; it cannot create a new instance name.

If an instance uses an external identity provider, list its HTTPS origin in `SERVICENOW_OAUTH_TRUSTED_ORIGINS` for both the server and the shell that runs `happy-platform-mcp instance`.

### Step 4: Understand Registry Storage and Connect the Client

The default version 1 user registry is `~/.config/happy-platform-mcp/instances.json`. It contains non-secret metadata and canonical `credentialRef` values only. Credentials remain in the OS keychain. Do not manually add plaintext values to the registry.

`HAPPY_CONFIG_PATH` overrides the registry location and supports absolute paths, relative paths, and `~`. Set it before running the CLI and provide the same value to the MCP host. This is safe host configuration because it identifies metadata, not a credential.

```json
{
  "mcpServers": {
    "happy-platform-mcp": {
      "command": "npx",
      "args": ["-y", "happy-platform-mcp@7"],
      "env": {
        "HAPPY_CONFIG_PATH": "~/.config/happy-platform-mcp/instances.json"
      }
    }
  }
}
```

With a Homebrew or global npm install, set `command` to `happy-platform-mcp` and omit `args`.

A container has no keychain, so it reads `SERVICENOW_INSTANCE_URL`, `SERVICENOW_USERNAME` and `SERVICENOW_PASSWORD` from its environment. Export them in the launching environment from a secret manager and pass them through by name:

```json
{
  "mcpServers": {
    "happy-platform-mcp": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "--no-healthcheck",
        "-e", "SERVICENOW_INSTANCE_URL", "-e", "SERVICENOW_USERNAME", "-e", "SERVICENOW_PASSWORD",
        "nczitzer/happy-platform-mcp:7", "servicenow-mcp-server"]
    }
  }
}
```

The package-local `config/servicenow-instances.json` is a read-only legacy migration input, never the writable user registry. With the automatic package-legacy-to-user-registry path, `happy-platform-mcp instance migrate` moves credentials into the OS keychain and leaves the legacy source untouched. If an override points at the same plaintext source and destination, migration refuses before writing; select a distinct target or recreate each instance with `instance add`. Never teach manual plaintext registry editing.

The stdio transport needs no HTTP token. The HTTP transport (`happy-platform-mcp-http`, the container image's default command) refuses to start unless `HAPPY_MCP_API_TOKEN` in the server environment holds 64 hex characters generated with `openssl rand -hex 32` (or 43 base64url characters). Every HTTP client, probe, and health check must send that value as a bearer token, and `HAPPY_MCP_ALLOWED_HOSTS` must list the host authority clients use behind a container port or proxy. Keep the token in a secret store, never in client JSON, prompts, or documentation. HTTP serves one trusted operator; shared multi-user hosting is unsupported.

### Step 5: Start Normally or in Docs-Only Mode

When neither a registry/config nor legacy environment credentials exist, stdio automatically falls back to docs-only mode. To force that mode, start with the `--docs-only` argument:

```bash
happy-platform-mcp --docs-only
```

or set it in the host configuration:

```json
{
  "env": {
    "HAPPY_MCP_DOCS_ONLY": "true"
  }
}
```

`HAPPY_MCP_DOCS_ONLY=true` and `--docs-only` apply to the stdio server only, whatever credentials are configured. Docs-only mode exposes six tools: the five documentation tools and `SN-Register-Instance`, with no live ServiceNow client.

### Step 6: Use Safe MCP Registration

`SN-Register-Instance` is metadata-only and rejects secret fields. It normally persists metadata and performs a live reload. A server that started in docs-only mode must restart before live ServiceNow tools become available.

Credential-backed registration succeeds only when a credential for that name is already stored and bound to the same address, and `instance credential set` needs a registered name. Therefore:

- Use local `instance add` for new Basic, `client_credentials`, and OAuth password instances.
- Use `SN-Register-Instance` directly for public `authorization_code`, which has no static client credential.
- When it answers `CREDENTIAL_NOT_FOUND`, `CREDENTIAL_ORIGIN_UNBOUND` or `CREDENTIAL_ORIGIN_MISMATCH`, have the user run the command it lists in their own terminal.
- Never pass a credential or token to `SN-Register-Instance`.

Example public registration:

```text
Tool: SN-Register-Instance
Parameters:
  name: public-dev
  url: https://example.service-now.com
  authType: oauth
  grantType: authorization_code
  clientId: registered-public-client-id
  makeDefault: true
```

### Step 7: Verify and Route

After restarting the MCP host, list instances with parameterless `SN-Set-Instance`, inspect the session with `SN-Get-Current-Instance`, and run a low-risk read:

```text
Tool: SN-Query-Table
Parameters:
  instance: dev
  table_name: incident
  query: active=true
  fields: number,short_description,state
  limit: 1
```

`SN-Set-Instance` changes the current session's implicit target for sequential work. For concurrent work, critical operations, or any operation that could race a session switch, pass the explicit per-call `instance` value.

## Best Practices

- Start read-only and in a non-production instance.
- Pin the major version (`@7`, `:7`) in shared configurations.
- Keep instance names clear and verify the current target before writes.
- Keep credentials inside masked local prompts and the OS keychain.
- Use explicit routing for destructive, production, concurrent, or critical operations.
- Run `happy-platform-mcp instance test <name>` before enabling write workflows.
- Preserve the MCP-first policy and use `SN-Get-Table-Schema` before unfamiliar table operations.

## Troubleshooting

| Issue | Resolution |
|---|---|
| Launcher reports `unsupported C library "musl"` or a glibc that is too old | Use the container image or a distribution with glibc 2.34 or newer |
| Launcher reports that `libdbus-1.so.3` is missing | Install `libdbus-1-3` (Debian, Ubuntu) or `dbus-libs` (Fedora, RHEL) |
| `KEYCHAIN_UNAVAILABLE` on a headless host or container | No Secret Service is running; pass the `SERVICENOW_*` values through the environment |
| `CREDENTIAL_ORIGIN_UNBOUND` after upgrading from 6.x | Run `happy-platform-mcp instance credential bind <name>` |
| `CREDENTIAL_ORIGIN_MISMATCH` | Check the instance URL; only if the instance really moved, run `instance credential set <name> --type password` or `--type client-secret` and confirm the new address |
| An instance name is missing | Run `happy-platform-mcp instance list`, then use `instance add` locally |
| Authentication mode must change | Run `instance remove <name>`, then `instance add` and choose the new mode |
| Metadata exists but authentication fails | Run `instance credential set <name> --type password` or `--type client-secret` locally, then `instance test <name>` |
| Only docs tools appear | Remove `--docs-only` or `HAPPY_MCP_DOCS_ONLY` if set and restart after a usable registration exists |
| Migration refuses the path | Use the automatic legacy-to-default-user path or select a distinct metadata-only target |
| A stdio container is reported unhealthy | It serves no HTTP; run it with `--no-healthcheck` |
| HTTP server will not start or rejects requests | Set a generated `HAPPY_MCP_API_TOKEN` on the server, send it as a bearer token from every client and health check, and list the client host authority in `HAPPY_MCP_ALLOWED_HOSTS` |
| Authorization-code instance asks to sign in again after upgrading | Expected once after moving from 5.x; complete the browser sign-in |

## Related Skills

- `admin/instance-management` - Runtime routing and environment safety
- `development/servicenow-docs-mcp` - Documentation search and docs-only behavior
- `development/mcp-server` - Build a custom MCP-compatible integration
