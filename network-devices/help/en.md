## What this module is for
**Network devices** monitors and administers switches and routers (Cisco IOS, Cisco Small Business, TP-Link Omada, generic SNMP) using hardware profiles.

## Getting started
1. Enable SNMP, and SSH for actions.
2. Add an instance, choose the **Hardware model** and protocols.
3. **Test connection**: SNMP and CLI are checked separately.

## Features
### Faceplate & ports
Port state; enable, disable, change VLAN, PoE cycle.

### Routing, WAN & tunnels
L3 interfaces, routes, tunnels and NAT.

### VLANs & MAC table
VLANs and MAC address search.

### DHCP server & leases
Pools, leases, static reservation, release and conflicts.

### LLDP / CDP neighbors
Neighbor devices and uplinks.

### Configuration & backup
Running-config (secrets masked) and **Write Memory**.

### Model Manager
View, clone and adapt profiles: ports, commands and OIDs.

### Widget
Active ports, WAN, tunnels, DHCP and alerts.

Actions require an operator or administrator account and CLI access.

## Configuration
| Field | Purpose |
| --- | --- |
| Protocols | `ssh+snmp` (default), `snmp-only` (read-only) or `telnet+snmp` (clear text). |
| Username, password, enable password | CLI access. |
| Host key fingerprint | Recommended. |
| SNMP: version, port, community or v3 | Collection. |
| SNMP interval (s) | 30. Port states, throughput, CPU, memory, tunnels. |
| SSH/Telnet interval (s) | 300. Configuration: VLANs, MAC, routes, NAT, DHCP, neighbors, PoE. A change made outside OlogicOS may take this long to show; manual refresh and actions read immediately. Without SNMP, port states and PoE are read at the SNMP interval. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| Partial collection | The failing section and step are shown. |
| Enable password rejected | Correct it. |
| Different SSH host key | Check the device. |
| Unsupported action | Check the model capabilities. |

Do not disable the port that connects you to the device.
