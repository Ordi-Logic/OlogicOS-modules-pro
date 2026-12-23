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
| Polling interval (s) | 15. |
| Manual fan control | Off by default. |
| Thermal safety threshold (°C) | 75. |

Above the threshold, fans return to automatic and manual mode stays latched.

## Troubleshooting
| Message | What to do |
| --- | --- |
| IPMI command failed | Enable IPMI over LAN; check `ipmitool`. |
| Unsupported | This profile or protocol does not allow it. |
| Fail-safe latched | Wait until below the threshold. |
