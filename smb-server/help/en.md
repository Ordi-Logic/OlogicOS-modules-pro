## What this module is for
The **SMB file server** creates a Windows share (SMB 2/3) whose folders each come from a file manager source.

## Getting started
1. Allow the source in the file manager (**SMB file sharing**).
2. Add an instance: folders and accounts.
3. **Check configuration**, save, then connect a client to `\\server\share`.

## Features
### Status
Address, port, access, connections, folders and **Apply now**.

### Activity
Connections, bytes read and written, guest sessions.

### Logins
Log of accepted, refused and locked out connections.

### Widget
Connections, traffic and recent failures.

## Configuration
| Field | Purpose |
| --- | --- |
| TCP port, listen address | 445 by default. |
| Share name, server name, workgroup | `share`, `OLOGICOS`, `WORKGROUP`. |
| Access | `guest`, `users` (local accounts) or `ologicos`. |
| Guest write | Off. |
| SMB signing | `required` or `enabled`. |
| Mount points | Source, sub-folder, rights, accounts, per-user folder. |
| Limits and addresses | Connections, file size, IP/CIDR. |

With OlogicOS accounts, each user sets a specific SMB password, different from the portal password.

## Troubleshooting
| Message | What to do |
| --- | --- |
| Windows refuses guest access | Use accounts. |
| Port in use or denied | Another service holds 445. |
| Source not shareable | Raise the source setting. |
| No SMB password | The user must set it. |
