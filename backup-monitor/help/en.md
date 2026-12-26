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

### “OlogicOS” source (databases)
Choose the **Backups made by OlogicOS** source type. No URL or token. The monitor receives manual and scheduled backups from the database managers (PostgreSQL for now).

- A database appears at its first backup, successful or not. A database never backed up nor scheduled is not listed.
- Set the RPO above the schedule frequency (26 h for a daily backup).
- Databases of a private instance are only shown in a private monitor of the same owner.
- The failure alert is raised by the database manager; the monitor alerts when a backup is too old.
- A backup finishing right before an OlogicOS restart may be missed; the next one will be picked up.

### Widget
Protected, stale and failed assets and last success.

## Configuration
| Field | Purpose |
| --- | --- |
| Source type | `pbs`, `pve-backup`, `truenas-sync`, `webhook-push` or `ologicos`. |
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
