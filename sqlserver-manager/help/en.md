## What this module is for
**SQL Server Manager** monitors Microsoft SQL Server: performance (DMVs), backups, indexes, blocking and SQL Server Agent jobs.

## Getting started
1. Create a least-privilege login (`VIEW SERVER STATE`, `VIEW ANY DEFINITION`, read on `msdb`).
2. Add an instance, then **Test connection**.

## Features
### Overview & performance
Memory, CPU, buffer pool, sessions, Page Life Expectancy and batch requests/s.

### Databases & backups
State, sizes and latest Full, Diff and Log backups.

### Indexes & optimization
Fragmented indexes (**Reorganize**, **Rebuild**) and missing indexes.

### Activity & blocking
Blocking tree, sessions and **Kill Session**.

### SQL Agent jobs
Status, history and start (not in the Express edition).

### T-SQL console
Queries with CSV or JSON export.

### Backups
Administrators only. Choose a database, optionally a folder **on the SQL Server host**, then "Back up". The `.bak` file stays on the SQL Server host. The history shows status and path.

#### Schedule
Check the databases, pick the frequency in hours and optionally a folder on the SQL server, then “Save”.

- The **Test the restore** option checks each scheduled backup; a failure raises the “SQL Server restore test failed” alert.
- No retention: the `.bak` files stay on the SQL server, plan their cleanup.
- If the host, port, SQL instance or user changes, the schedule is suspended until saved again.
- Every failure raises the “SQL Server backup failed” alert. Freshness is tracked in “Backups & Integrity” (“OlogicOS” source).

#### Test and restore
- **Test** restores the backup into a temporary `ologicos_verify_…` database, counts the tables, then drops it.
- **Restore** creates a **new** database. An existing database is never overwritten.
- The instance read-only mode must be off, with an account allowed to create databases.
- The `.bak` stays on the SQL server: OlogicOS cannot fingerprint it, `CHECKSUM` detects an altered file. If it was moved or purged, the restore fails.
- Databases with FILESTREAM data or full-text catalogs are restored manually.

### Widget
PLE, req/s, blocking, overdue backups and failed jobs.

Database backup is available through the Co-Pilot and MCP tools.

## Configuration
| Field | Purpose |
| --- | --- |
| Host, port, named instance | 1433; a named instance replaces the port. |
| Login and password | Encrypted. |
| Encrypt, server certificate | Enabled by default. |
| Read-only mode | On: blocks KILL, indexes, jobs and writes. |
| Full backup threshold (hours) | 24. |
| Backup folder | Path on the SQL Server host. |
| Polling, PLE and blocking thresholds (s) | 30, 300 and 10. |

## Troubleshooting
- **Read-only mode active**: disable it to act.
- **Backups unreadable**: rights on `msdb`.
- **Agent unavailable**: service stopped, rights or Express edition.
- **Insufficient rights**: complete the permissions.
