## What this module is for
The **SFTP server** shares over SFTP folders coming from the file manager's sources, with password or SSH key.

## Getting started
1. Allow sharing of the source in the file manager.
2. Add an instance: mounts and accounts.
3. **Check configuration**, save, then connect a client and verify the fingerprint shown in **Status**.

## Features
### Status
Listening state, accounts, mounts, host key fingerprint, **Apply now** and **Regenerate host key**.

### Activity
Connections, bytes read and written, logins.

### Logins
Log with the reason for each refusal.

### Widget
Connections, traffic and recent failures.

## Configuration
| Field | Purpose |
| --- | --- |
| TCP port, address, banner | 2222 by default. |
| Accounts | `users` (local) or `ologicos`. |
| Methods | Password, SSH key or both. |
| 2FA accounts | Refused unless allowed (second factor ignored). |
| Accounts, public keys, OlogicOS accounts and groups | Access. |
| Root and mount points | Source, sub-folder, rights, accounts, per-user folder. |
| Limits | Connections, 300 s idle, 4096 MB file. |
| Allowed and denied addresses | IP/CIDR filtering. |
| Host key | Generated or taken from the vault. |

There is no anonymous access and no shell: SFTP only.

## Troubleshooting
| Message | What to do |
| --- | --- |
| Locked | Too many failures; wait. |
| SSH key unknown | Add the public key to the account. |
| Port in use or denied | Choose another one. |
| Source not shareable | Raise the source ceiling. |
