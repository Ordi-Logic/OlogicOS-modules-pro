## What this module does
**UPS** monitors your UPS units, shuts your machines down in the right order during an outage, then powers them back on when mains return.

## Getting started
1. Add an instance: **NUT** (Network UPS Tools server, port 3493, password-free reads) or **SNMP** (UPS-MIB network card, RFC 1628). The address is a private IPv4.
2. Check the state and runtime in the window.
3. Build the **shutdown plan**, **simulate** it, then **arm** it (administrator).

## Shutdown plan
- Steps run in order; machines in the same step run in parallel. Suggested order: VMs and containers, storage servers, hosts, and **the machine hosting OlogicOS last**.
- Triggers: time on battery, remaining runtime, remaining charge, or low battery.
- Picking a machine from **network discovery** lets the module check it is off and power it back on. Without it, the step waits for its time limit and the machine is not powered on.
- **Disarmed** (default): an outage logs the sequence without shutting anything down. **Armed**: the sequence runs with no confirmation, with the permissions of the person who armed it. Any change disarms.
- Communication lost on mains: alert only. Lost on battery: the countdown continues.

## Powering back on
Once mains are stable and the minimum charge is reached, steps are replayed in reverse order: Wake-on-LAN for machines, Proxmox start for VMs and containers.

## Prepare
- Wake-on-LAN enabled in the BIOS and on the network card of each machine (test it with **Wake** in network discovery).
- The machine hosting OlogicOS set to "power on after power loss" in its BIOS.
- With Docker on a bridge network, the wake packet does not reach the local network: use `network_mode: host`.
- Shutdown permissions: `Sys.PowerMgmt` (Proxmox token), sudo (Linux), regenerated JEA script (Windows over WinRM).

## Limits
Runs on the master (not on a satellite). SNMP: standard MIB only. A worn battery lasts less than reported: keep cautious delays.
