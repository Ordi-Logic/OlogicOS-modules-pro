## What this module is for
The **NFS file server** (NFSv3, no external daemon) exports folders coming from the file manager's sources. It can be delegated to a satellite.

## Getting started
1. Allow the source in the file manager (**File servers** ceiling).
2. Add an instance with at least one export and the allowed addresses.
3. **Check configuration**, save, then mount the export from a client.

## Features
### Status
Listening state, portmapper, identification mode, connections and **Apply now**.

### Exports
Paths and a sample mount command.

### Identification
uid/gid mapping to OlogicOS accounts (administrators).

### Activity
Connections, bytes read and written, denials over 1 h to 30 d.

### Access
Log of allowed and denied accesses.

### Widget
Exports, connections and recent denials.

## Configuration
| Field | Purpose |
| --- | --- |
| TCP port, portmapper, listen address | 2049, 0 (disabled; 111 standard), `0.0.0.0`. |
| Identification | `guest` (anonymous) or `idmap` (OlogicOS accounts). |
| Identity squashing | `root` (default), `all` or `none`. |
| Exports | Name, source, root folder, access, IPs, accounts, per-account folder. |
| Allowed and denied addresses | IP/CIDR filtering. |
| Limits | Connections, connections per minute, file size. |

NFSv3 does not prove a client's identity: the real barrier is the allowed IP address.

## Troubleshooting
| Message | What to do |
| --- | --- |
| Source not shareable | Raise the source ceiling. |
| Read-only source | Remove write access from the export. |
| Port already in use | Choose another one. |
| No mapping | Add a uid line or accept anonymous. |
- The “Data as of …” badge means refreshing is failing: the status tab shows the last data received until the service is back.
