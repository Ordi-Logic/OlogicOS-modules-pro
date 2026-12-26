## What this module is for
**PostgreSQL Manager** monitors PostgreSQL 13 to 17+ servers: sessions, locks, slow queries, maintenance and a SQL console.

## Getting started
1. Create a non-superuser role, member of `pg_monitor`.
2. Add an instance, then **Test connection**.

## Features
### Overview & Databases
Connections, cache hit, transactions per second, replicas, per-database size and statistics, extensions.

### Activity & Locks
Filterable sessions, blocking locks; **Cancel query** or **Terminate session**.

### Explorer & SQL Console
Tables, views, indexes, functions, row preview. Console limited to 15 s and 500 rows, JSON or CSV export.

### Health & Maintenance
Dead rows, bloat, last VACUUM, unused indexes and `VACUUM ANALYZE`.

### Backups
Administrators only. Choose a database, a storage and optionally a folder, then "Back up". The instance default storage and folder are used when configured. The history shows status, path and size. Backups use the `pg_dump` `custom` format (`.dump` file).

#### Schedule
Check the databases, pick the frequency in hours, the number of backups to keep and a repository, then “Save”. The schedule writes to the repository with administrator rights.

- The **Test the restore** option checks every scheduled backup; a failure raises the “PostgreSQL restore test failed” alert.
- Retention deletes the oldest **scheduled** files, only after a new success. Manual backups are never deleted.
- If the instance host, port or user changes, the schedule is suspended until saved again.
- Every failure raises the “PostgreSQL backup failed” alert. Freshness is tracked in “Backups & Integrity” (“OlogicOS” source).

#### Test and restore
- **Test** restores the backup into a temporary `ologicos_verify_…` database, counts the tables, then drops that database.
- **Restore** creates a **new** database. An existing database is never overwritten.
- Write queries must be enabled on the instance, and the account needs `CREATEDB` (and the right to create the database extensions).
- The file checksum is verified before any restore. Older backups and `.sql.gz` files are restored with the native tools.
- Restoring runs the code stored in the database (functions, indexes) with the instance account: do not restore, with a superuser account, a database where untrusted users can add objects.
- Plan room for a copy on the PostgreSQL server, and for the file in the OlogicOS temporary folder.

### Widget
State, connections, cache hit, locks and long queries.

Database backup is available through the Co-Pilot and MCP tools.

## Configuration
| Field | Purpose |
| --- | --- |
| Host, port | 5432 by default. |
| Initial connection database | `postgres`. |
| Account and password | Encrypted. |
| TLS mode | `disable`, `prefer` (default), `require`, `verify-ca`. |
| Write queries in the SQL console | Off: read-only is enforced. |
| Backup storage and folder | Default destination. |
| Polling interval (s) | 30. |
| Connection, lock, cache alerts | 80 %, 10 s and 90 %. |

## Troubleshooting
- **Feature unavailable**: `pg_dump` and `pg_restore` (`postgresql-client` package, preferably the same major version as the server) must be installed where OlogicOS runs. The Docker image ships versions 14 to 19.
- **Write refused**: read-only is active.
- **Insufficient rights**: add `pg_monitor` and `CONNECT`.
- **Deadlock** or **lock timeout**: check the locks.
- **Unused indexes**: also check replicas before dropping.
