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

The last 5 releases are kept. **Delete** permanently removes one; the release in service cannot be deleted.

### From GitHub
To follow releases rather than a branch, choose **Track: Latest release**: the latest published release is deployed (drafts and pre-releases ignored) and **Update** moves to the next one. To pin a version, type its tag.

Enter the repository address (`https://github.com/owner/repo`) and optionally a branch, tag or commit. The server checks that it is a Node.js project (`package.json` at the root, with `scripts.start` or an entry file) then deploys it; a `build` script is run. **Update** redeploys the latest version.

Private repository: in GitHub, *Settings → Developer settings → Fine-grained tokens*, create a token limited to this repository with **Contents: Read-only**. It is stored encrypted on the server and never sent to the machine. To replace it, enter the new one then **Update**.

Not supported: monorepo subfolder, symbolic links, submodules, Git LFS, GitHub Enterprise.

### From a GitHub / Gitea repository
With **Release**, pick **Latest release** (followed by **Update**) or a given release (pinned).

When the **GitHub** or **Gitea** module has an instance, choose **GitHub / Gitea repository**: instance, repository, then branch. No token to type: it stays in the source module, whose scope (owner, repository list) applies. **Update** redeploys the latest commit of the chosen branch; anyone who manages the application can do it. You need access to the source module to create or change the link. Not available for an instance hosted on a satellite.

### .env
Secret variables, masked; restart to apply.

An update (ZIP or GitHub) keeps the server's `.env`, even if the package ships one. Other `.env.*` files of the running version are carried over, unless the package provides a file with the same name.

### Scripts
Run the `package.json` scripts.

### PM2
Entry point, cluster mode, instances, memory limit, cron, port, persistent folders.

With **Launch** = “npm script” (selected on the first deployment when the `start` script is not a plain `node file.js`), **Execution mode** and “Load .env at launch” are greyed out. Set **Launch** to “Node.js file” and fill in the **Entry point** to enable them.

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
| Deployed, but does not start | New application: it is kept. Fill in its `.env`, then restart it. |
| Port already in use | One distinct port per project. |
| Archive refused | Remove symlinks and dangerous paths. |
