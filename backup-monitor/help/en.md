## What this module is for
**Backups & Integrity** watches the health and freshness (RPO) of your backups: Proxmox Backup Server, Proxmox VE vzdump, TrueNAS, or any tool pushing its results by webhook.

## Getting started
1. Add an instance and choose the **Source type**.
2. API source: URL and token, then **Test connection**.
3. Webhook ingestion: **Generate a token** (shown only once), save, then configure your script.

## Features
### Protection matrix (RPO)
State of each asset (healthy, warning, stale, failed), last success, restore points, integrity. **Verify integrity** reads all blocks.

### Job history
Backups, verifications, prune, GC, replications; error detail and full log.

### Datastores & capacity
Usage, deduplication, starting a garbage collection.

### Webhook / API integration
Ingestion URL and curl, PowerShell and Node.js examples. Fields: `assetId`, `assetName`, `assetType`, `status` (`success`, `warning`, `failed`), `sizeBytes`, `durationSec`, `errorMessage`, `timestamp`.

### Widget
Protected, stale and failed assets and last success.

## Configuration
| Field | Purpose |
| --- | --- |
| Source type | `pbs`, `pve-backup`, `truenas-sync` or `webhook-push`. |
| API URL, token ID and secret | Polled sources (`user@realm!token`). |
| Ignore certificate errors | Enabled by default. |
| Maximum backup age – RPO (hours) | 26. |
| Collection interval (s) | 120. |

## Troubleshooting
- **Stale**: the last success is older than the RPO.
- **Latest point not verified**: run a verification.
- **Enter the secret again**: the target changed.
- **Action not supported**: this source type does not allow it.
- **Too many requests**: space out the pushes.
