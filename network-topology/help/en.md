## What this module is for
**Network topology** automatically draws an L2/L3 and virtualization map by correlating data from the other modules.

## Getting started
1. Configure source modules (network devices, Wi-Fi, hypervisors…).
2. Add the instance (only one).
3. **Open the map**, then **Recompute topology** if needed.

## Features
### Map
Hierarchical, radial or custom layout (saved positions), VLAN filter, search by name, IP or MAC.

### Layers
VMs and LXCs, Wi-Fi clients, discovered hosts, infrastructure only, hiding offline devices.

### Inspector
Device or link details (speed, PoE, VLAN, confidence) and opening in the source module.

### Widget
Radar preview, device count and down links.

### Visibility
The map only contains devices learned from the instances you can see: another user's private instances do not appear in it, except for an administrator.

## Configuration
| Field | Purpose |
| --- | --- |
| Automatic rebuild (s) | 60. |
| Source stale after (min) | 15. |
| Keep offline devices (days) | 14. |
| Show VMs/LXC by default | Off. |

## Troubleshooting
- **No correlated device**: add source modules and wait for a collection.
- **Unavailable source**: previous data is kept.
- **Missing link**: enable LLDP or CDP on the devices.
- **Layout changed elsewhere**: reload before editing.
