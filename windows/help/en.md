## What this module is for
**Windows** monitors Windows servers and workstations without an agent, over WinRM HTTPS (with JEA) or OpenSSH.

## Getting started
1. Generate the WinRM HTTPS + JEA preparation script and run it on the host.
2. Allow port 5986 in the firewall.
3. Add an instance, then **Test connection**.

After a module update, run the setup script again on WinRM hosts: the new tabs need it. Over SSH, the account must be an administrator.

## Features
### Windows services
Filter, start, restart, stop (protected services excluded).

### Scheduled tasks
State, last result and next run of the tasks (Microsoft tasks excluded). Run, stop, enable, disable. A failed task raises an alert. Collected every 15 minutes.

### Security
Defender, firewall, BitLocker, local administrators and failed logons over 24 h (read only). Alerts when Defender is off, its signatures are older than 7 days or a firewall profile is disabled. Collected hourly.

### Processes and sessions
All processes (force stop, system processes protected) and open sessions, console or Remote Desktop: disconnect or log off. Read on demand. A session with neither desktop nor shell is not listed.

### Health and certificates
Physical disks (health, wear, temperature, errors) and computer store certificates. Alerts for a disk that is not healthy and for a certificate expiring in less than 30 days (adjustable). Collected every 6 hours.

### Hyper-V
On a Hyper-V host, the tab lists the virtual machines: start, shut down, turn off, create a checkpoint. No delete, no restore. Machines listed in “virtual machines to monitor” raise an alert when they are not running. Collected every 2 minutes.

### Event Viewer
Critical errors of the last 24 h.

### Performance & processes
CPU and RAM history, top processes.

### Windows updates
Check, install, reboot.

### Widget
CPU, RAM, disks, stopped services, updates and reboot required.

Installing and rebooting interrupt the host's services.

## Configuration
| Field | Purpose |
| --- | --- |
| Host, transport | `winrm` (default) or `ssh`. |
| WinRM port, HTTPS, certificate | 5986; fingerprint recommended. |
| WinRM authentication | `negotiate` or `ntlm` (no Kerberos yet). |
| PowerShell endpoint (JEA) | `OlogicOS-Monitoring`. |
| SSH port, fingerprint | SSH transport. |
| User, password or private key | Account. |
| Critical services, automatic services alert | Monitoring. |
| Polling (s), update check (h) | 60 and 6 (0 = disabled). |

An unreachable host is shown as **Offline** with the date of the last data received; the alert fires after three failures.

## Troubleshooting
| Message | What to do |
| --- | --- |
| Command refused by the host | Check the JEA configuration. |
| Feature missing on the host | Run the preparation script again. |
| Different fingerprint | Check the host. |
| Unknown outcome | The install may have continued; check for updates again. |

### Power off (MCP)
The `windows_shutdown_host` tool powers the host off (administrators, human approval). With WinRM/JEA, **regenerate and rerun the JEA script** to allow `Stop-OlogicComputer`.
