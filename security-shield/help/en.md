## What this module is for
**Shield** cross-checks the security data of the other modules: attack paths, ranked risks and fixes you approve one at a time.

## Getting started
1. Set up sources: Network scanner, OPNsense, Cloudflare, Docker, Linux, Windows, Proxmox VE.
2. Add the Shield instance (only one).
3. **Open Shield**, then **Collect now**.

## Features
### Attack paths
An entry point, the host reached and its weaknesses. **Reachable from the Internet**: a WAN rule or port forward (OPNsense 26.1+) to that host, or a published service with a Cloudflare DNS record for the same subdomain. **Possible exposure**: a published service without DNS proof.

Paths are collapsed: click a title to open one. A path lists the entry port, its port forward or rule, and the weaknesses of the machine (updates, reboot…). Other open ports of that machine are under **Findings** only.

### Findings
Risky ports, pending updates, certificates, open firewall rules, port forwards, weak TLS, disabled Windows protections, untrusted devices.

**Fix** (administrator) shows the target, the effect and the exact tool before running. A finding counts as fixed only when the next collection no longer finds it. One fix at a time, never automatic.

### Accepted risks
**Accept** (administrator) hides a finding that is normal on your network (SMB file sharing, VNC…): it leaves the lists, attack paths, score and alerts, for every user. For a risky port, choose **This machine** or **all machines**. The **Accepted** tab lists them with a **Restore** button.

Safeguard: an accepted port comes back when it is the entry point of a path **reachable from the Internet**. A finding that becomes more severe comes back too.

### History
Score over time.

### Widget
Score and number of findings by severity.

## Settings
| Field | Role |
| --- | --- |
| Collection interval (minutes) | 15. |

## What Shield does not see
- Known vulnerabilities (CVE) and accounts without 2FA.
- Port forwards (NAT) of OPNsense older than 26.1, or without the “Firewall: NAT: Destination NAT” API privilege: a warning says so.
- Forwards and rules on a secondary WAN (only the `wan` interface is examined).
- Certificates outside OPNsense (ACME).
- Modules hosted on a satellite may show as not read.

A high score means “nothing found in what was read”, not “the network is safe”.

## Troubleshooting
- **Score “—”**: no source has answered yet.
- **Sources not read**: open the module and check the connection.
- **Fix refused**: the message gives the reason (rights, or a machine protected by Safe updates).
