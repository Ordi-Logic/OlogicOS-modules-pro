## What this module is for
**Traefik** installs or attaches a Traefik reverse proxy and publishes your OlogicOS services.

## Getting started
1. Add an instance and choose the mode: Docker, Linux binary or existing Traefik.
2. Set the **Base domain** and Let's Encrypt if needed.
3. **Install / apply** (or **Publish / apply**).

## Features
### Overview
Health, published and unpublished services with the reason, certificates.

### Exposed services
Tick **Expose**, with subdomain and domain.

A Web Server **replicated** on several nodes is load balanced across them: a visitor stays on the same node, and a node that stops answering is dropped. With Docker, set `OLOGICOS_ADVERTISE_HOST` on each node. An upstream address typed by hand disables load balancing.

### Manual routes
Routes to services outside OlogicOS and middlewares: authentication, HTTPS, IP list, rate limit, prefix, security headers.

### Plugins
Install or remove middleware plugins from the **Traefik catalog** (administrator, Docker and Linux binary modes, Traefik 3.5 or later, instance already installed). Traefik restarts on each change. Installing creates a middleware of the same name, offered in **Exposed services** and **Manual routes**. It **Needs configuration**: open **Settings** and fill in the form, derived from the plugin example (greyed values are not saved). **JSON mode** lets you add missing options. The form shows neither required options nor allowed values: see the plugin documentation. While the plugin rejects its configuration, the routes using it are disabled. Options are encrypted; sensitive values are masked "********" and kept if you leave them unchanged. Removing a plugin deletes its middlewares once they are unused.

A plugin is third-party code: check its repository before installing it.

### Logs
Traefik messages.

### Live
Active routers and services.

### Widget
State, published routes and errors.

### OlogicOS certificates
Option "Use the shared OlogicOS certificates from the vault": the shared certificates of the Certificates module are installed in Traefik and replaced at each renewal. A route whose names are all covered no longer uses Traefik's own Let's Encrypt. Private keys are copied to the Traefik machine.

## Configuration
| Field | Purpose |
| --- | --- |
| Mode, target host, version | `docker`, `native` or `external`. |
| HTTP, HTTPS, API ports | 80, 443, 8099. |
| API password | 12 characters minimum. |
| Base and additional domains | Published names. |
| Publish exposed services | On. |
| Let's Encrypt, email, DNS provider and token | `none`, `http`, `tls`, `dns`. |
| Existing Traefik: API URL, publishing, directory, entrypoints | Attachment; only an `ologicos-….yml` file is written. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| No base domain set | Fill it in. |
| Host not reachable | Check the upstream address. |
| Directory not watched | Check `providers.file.directory`. |
| API authentication refused | Check user and password. |
| Traefik does not answer after the change | Incompatible plugin or host without Internet: the previous configuration is restored. Check the **Logs**. |
| Traefik no longer starts, with plugins | It downloads them at start: restore Internet access or remove them. |
