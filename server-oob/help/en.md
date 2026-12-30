## What this module is for
**iDRAC / IPMI (out-of-band management)** monitors physical server hardware through their BMC (Redfish and IPMI): thermals, power, inventory and logs.

## Getting started
1. Enable Redfish and/or IPMI over LAN on the BMC.
2. Add an instance, then **Test connection**.

## Features
### Overview
Power draw, temperatures, fans, history, power and identification LED.

### Thermal & fans
Sensors and, if allowed, manual control (Dell or Supermicro, over IPMI).

### Hardware inventory
Identity, firmware, power supplies, disks and memory.

### BMC logs (SEL)
Read, filter, clear.

### Widget
Temperature, power draw, power state and alerts.

Power actions ask for confirmation; apart from graceful shutdown, they can lose data.

## Configuration
| Field | Purpose |
| --- | --- |
| Vendor / profile | `dell-idrac`, `supermicro-ipmi`, `generic-redfish`, `generic-ipmi`. |
| Protocol | `redfish`, `ipmi` or `hybrid`. |
| Host, HTTPS port, account | BMC access. |
| Ignore certificate errors | Enabled by default. |
| Redfish / IPMI interval (s) | 15. |
| Read sensors over SNMP | Off by default; `dell-idrac` and `supermicro-ipmi` profiles. |
| SNMP interval (s) | 15 (minimum 5). |
| Version, port, community or SNMPv3 account | Read-only SNMP access. |
| Manual fan control | Off by default. |
| Thermal safety threshold (°C) | 75. |

Above the threshold, fans return to automatic and manual mode stays latched.

## Collection over SNMP
Lighter than Redfish: enable it if collection is slow. First enable the SNMP agent in the iDRAC network settings, preferably with SNMPv3.

| Data | Without SNMP | With SNMP |
| --- | --- | --- |
| Sensors, power, health | Redfish / IPMI interval | SNMP interval |
| Identity, LED | Redfish / IPMI interval | 300 s |
| BMC firmware | 30 s | 300 s |
| Disks, memory, SEL | 120 s at least | 120 s at least |

If SNMP does not answer, sensors are read over Redfish / IPMI and the instance is marked degraded. An action (power, LED) reads the identity again right away. Fans show no percentage over SNMP. Actions still use Redfish / IPMI.

### Supermicro
The BMC's SNMP only provides temperatures and fans (RPM or %, depending on the firmware). Power draw, power supplies, power state and health are still read over Redfish / IPMI at the usual interval: make it longer (60 s for instance) to lighten the BMC load. Depending on the model, SNMPv3 may require a Supermicro license.

When the server is powered off, a Supermicro BMC returns 0 for its sensors: OlogicOS confirms this through Redfish / IPMI and does not treat it as a fault. If the server is on and the values stay at 0, SNMP is reported as failed and sensors are read through Redfish / IPMI.

## Troubleshooting
| Message | What to do |
| --- | --- |
| SNMP: failed | Check that the iDRAC SNMP agent is enabled, the community or account, and UDP port 161. |
| IPMI command failed | Enable IPMI over LAN; check `ipmitool`. |
| Unsupported | This profile or protocol does not allow it. |
| Fail-safe latched | Wait until below the threshold. |
