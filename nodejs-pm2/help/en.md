## What this module is for
**Node.js / PM2** deploys and administers PM2-managed Node.js applications, on a Linux host (SSH) or in a Docker container.

## Getting started
1. Declare a Linux machine or a Docker host.
2. Add an instance and choose the machine; prerequisites are installed if needed.
3. In **Deployment**, upload a ZIP or start from a template.

## Features
### Status
Processes, CPU, memory, restarts; start, stop, reload, delete.

### Deployment
.zip archive (100 MB maximum, `package.json` at the root, no `node_modules`) or template; roll back to a kept release.

### .env
Secret variables, masked; restart to apply.

### Scripts
Run the `package.json` scripts.

### PM2
Entry point, cluster mode, instances, memory limit, cron, port, persistent folders.

### Logs
Output and errors, with follow.

### Host
Check and install prerequisites or the container.

### Widget
Online, stopped and errored apps, CPU and RAM.

A project can be exposed through Traefik and mounted as storage in the file manager.

## Configuration
| Field | Purpose |
| --- | --- |
| Machine type, target machine | `ssh` or `docker`. |
| Runtime | `native` or `docker`. |
| Applications folder | `/srv/ologicos-apps`. |
| Node.js version | 24 (default) or 22. |
| Container, network, published ports | Docker mode; e.g. `3000-3019:3000-3019`. |
| Polling interval (s) | 60. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| Root or sudo rights required | Use an account with passwordless sudo. |
| Missing tool | **Host** tab. |
| App does not stay online | The previous version is restored: read the logs. |
| Port already in use | One distinct port per project. |
| Archive refused | Remove symlinks and dangerous paths. |
