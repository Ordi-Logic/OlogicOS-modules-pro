## What this module is for
**Cisco Mobility Express** monitors and administers an AireOS Wi-Fi controller, its access points, SSIDs and clients.

## Getting started
1. Enable SSH on the controller.
2. Add an instance: management address, user, password and preferably the SSH key fingerprint.
3. **Test connection**: version, master AP and AP count are shown.

## Features
### Access points
State, 2.4 and 5 GHz radios, clients, LED flashing, reboot, radio settings (power, channel, RRM).

### Wi-Fi clients
Search and filters; signal, SNR, protocol; **Deauthenticate** a client.

### SSIDs & radios
Enable or disable an SSID (clients are disconnected).

### Console & diagnostics
System information and run-config, secrets masked.

Changes are volatile: use **Save config** to keep them after a controller reboot.

### Widget
Online APs, clients, band split and alerts.

## Configuration
| Field | Purpose |
| --- | --- |
| Management IP / host, SSH port | Access to the controller. |
| Host key fingerprint | Recommended. |
| Username, Password | Administration account. |
| Enable SNMP, version, port, community or v3 keys | Optional: CPU and memory counters only. |
| Polling interval (s) | 30. Access point status, clients, WLANs, CPU and memory. |
| SSH interval, configuration (s) | 300. Detailed access point model and uptime, WLAN security and VLAN. Read sooner if the access point list changes, after an action or a manual refresh. |

## Troubleshooting
- **Different SSH host key**: check it is the right device.
- **Command rejected**: incompatible AireOS version or insufficient rights.
- **Confirmation required for the master AP**: rebooting it interrupts the controller.
- **No data**: wait for one collection cycle.
