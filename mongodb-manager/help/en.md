## What this module is for
**MongoDB Manager** monitors MongoDB instances (standalone or replica set), explores data, manages indexes and helps diagnose performance.

## Getting started
1. Create a least-privilege MongoDB account.
2. Add an instance with a `mongodb://` or `mongodb+srv://` URI, then **Test connection**.

## Features
### Overview & metrics
Version, connections, cache, operations per second, replica set (role, health, lag) and alerts.

### Explorer & JSON console
`find` or aggregation queries with filter, projection and sort; table or JSON tree; **Explain Plan** (flags a COLLSCAN).

### Indexes
List, create (unique, sparse, TTL) and drop.

### Active operations
View running operations and kill them.

### Backups
Administrators only. Choose a database, a storage and optionally a folder, then "Back up". The instance default storage and folder are used when configured. The history shows status, path and size. Backups are `mongodump` archives (`.archive.gz`).

#### Schedule
Check the databases, pick the frequency in hours, the number of backups to keep and a repository, then “Save”. The schedule writes to the repository with administrator rights.

- The **Test the restore** option checks each scheduled backup; a failure raises the “MongoDB restore test failed” alert.
- Retention deletes the oldest **scheduled** files, only after a new success. Manual backups are never deleted.
- If the URI hosts or user change, the schedule is suspended until saved again.
- Every failure raises the “MongoDB backup failed” alert. Freshness is tracked in “Backups & Integrity” (“OlogicOS” source).

#### Test and restore
- **Test** restores the backup into a temporary `ologicos_verify_…` database, counts the collections, then drops it.
- **Restore** creates a **new** database. An existing database is never overwritten.
- The instance read-only mode must be off, with an account allowed to create and drop databases.
- Users and roles of the source database are not restored.
- The file fingerprint is checked before any restore. Backups made before this version are restored with the native tools.

### Widget
Operations per second, replica set and alerts.

The explorer and actions are reserved for administrators and operators. Database backup is available through the Co-Pilot and MCP tools, using the storage configured below.

## Configuration
| Field | Purpose |
| --- | --- |
| Connection URI | Encrypted. |
| TLS, invalid certificates | Depending on the server. |
| Read-only mode | On by default: blocks indexes and killOp. |
| Backup storage and folder | Default backup destination. |
| Polling interval (s) | 30. |
| Thresholds: lag (s), pool (%), slow operation (s) | 10, 85 and 2. |

## Troubleshooting
- **Unavailable**: `mongodump` and `mongorestore` (package `mongodb-database-tools`) must be installed where OlogicOS runs (shipped in the amd64 Docker image; the install script tries to add them for local installs). Otherwise, install the package from the official MongoDB repository and retry.
- **Read-only mode active**: disable it on the instance if needed.
- **Index error**: conflict with an existing index or invalid specification.
- **COLLSCAN**: create an index on the filtered fields.
- **Connection failed**: check the URI, `authSource` and firewall.
