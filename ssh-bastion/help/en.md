## What this module is for
**SSH Bastion** is an SSH terminal inside OlogicOS: other modules' targets, standalone hosts, ad-hoc sessions, audit and snippets.

## Getting started
1. Add a host, or use the targets already declared by your modules.
2. Check and pin the host key fingerprint.
3. Double-click a machine to open a terminal.

## Features
### Target directory
Groups, filter, favorites and **Quick connect** (`user@host:port`).

### Terminal
Tabs, 1, 1×2 or 2×2 layout, search, reconnect and **Broadcast** of typing to several tabs.

On a phone, the target directory covers the terminal (“Targets” button), one terminal is shown at a time and the snippet panel is closed by default.

### Snippets and history
Ready commands by environment (insert or run) and session transcripts.

### Widget
Open sessions and quick connect.

Access is reserved for administrators and operators. Broadcast sends your keystrokes to all checked targets.

## Configuration
| Field | Purpose |
| --- | --- |
| Name, group, environment, system type | Classification; `linux`, `cisco-ios`, `cisco-aireos`, `freebsd`. |
| Address, port, user | Connection. |
| Authentication | Private key (default) or password. |
| Host key fingerprint | Recommended: without it the key is not checked. |
| Keep-alive (s) | 30. |
| Record transcript | Enabled (audit). |

## Troubleshooting
| Message | What to do |
| --- | --- |
| Different fingerprint | Check the machine before going on. |
| Target without usable credentials | Complete the source module instance. |
| Too many sessions | Close tabs. |
| Satellite offline | Restore it. |
