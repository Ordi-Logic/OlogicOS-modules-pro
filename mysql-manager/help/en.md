## What this module is for
**MySQL / MariaDB Manager** monitors MySQL 8/9 and MariaDB 10.5 to 11 servers: InnoDB locks, slow queries, processes, table maintenance and a SQL console.

## Getting started
1. Create a least-privilege account (`PROCESS`, `REPLICATION CLIENT`, `SELECT`).
2. Add an instance, then **Test connection**.

## Features
### Overview & databases
Connections, queries per second, buffer pool, replication, Galera cluster and database sizes.

### Processes & locks
Filterable PROCESSLIST and InnoDB lock tree; **Kill query** or **Close connection** with confirmation.

### Explorer & SQL console
Schemas, tables, views, routines, row preview. Console limited to 15 s and 500 rows, JSON or CSV export.

### Table health
Fragmentation, `ANALYZE TABLE` and `OPTIMIZE TABLE` (administrators: heavy lock and I/O).

### Backups
Administrators only. Choose a database, a storage and optionally a folder, then "Back up". The instance default storage and folder are used when configured. The history shows status, path and size. Restoring is done with the database native tools.

#### Schedule
Check the databases, pick the frequency in hours, the number of backups to keep and a repository, then “Save”. The schedule writes to the repository with administrator rights.

- Retention deletes the oldest **scheduled** files, only after a new success. Manual backups are never deleted.
- If the instance host, port or user changes, the schedule is suspended until saved again.
- Every failure raises the “MySQL backup failed” alert. Freshness is tracked in “Backups & Integrity” (“OlogicOS” source).

### Widget
State, connections, qps, blocking locks and slow queries.

Database backup is available through the Co-Pilot and MCP tools.

## Configuration
| Field | Purpose |
| --- | --- |
| Host, port | 3306 by default. |
| Account and password | Encrypted. |
| Initial database | Empty = whole server. |
| TLS, certificate errors | Depending on the server. |
| Write queries in the SQL console | Off: read-only is enforced by the engine. |
| Backup storage and folder | Default destination. |
| Polling interval (s) | 30. |
| Connection, lock, buffer pool alerts | 80 %, 10 s and 90 %. |

## Troubleshooting
- **Write refused**: read-only is active.
- **Insufficient rights**: complete the privileges (`CONNECTION_ADMIN` to kill).
- **Deadlock** or **lock timeout**: check the lock tree.
- **Feature unavailable**: `mysqldump` or `mariadb-dump` is missing.
