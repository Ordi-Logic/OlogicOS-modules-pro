## What this module does
**VMware ESXi** monitors and manages your ESXi hosts, standalone or managed by vCenter: hosts, virtual machines, datastores, standard networking and tasks.

## Getting started
1. Prepare a vSphere account. The **Read-only** role is enough to monitor; actions need the **Administrator** role or an equivalent one.
2. Add an instance: ESXi host or vCenter address, **User** and **Password**.
3. **Test connection**: the version and the number of hosts and VMs are shown.
4. Free ESXi license: add **SSH access (free ESXi license)** and start the SSH service on the host.

## Features
### Overview
Version, license, then for each host: connection, maintenance mode, CPU, memory, uptime and hardware sensors. Active alerts are listed first.

### Virtual machines
Search and filter by host. **Start**, **Shut down**, **Restart** (VMware Tools required), **Suspend**, **Reset**, **Power off**.

### Create a VM
**Create VM**: host, datastore, network, guest OS, BIOS or UEFI firmware, vCPUs, memory, disk, SCSI controller and ISO image. To install Windows without VMware drivers, keep **LSI Logic SAS** and the `e1000e` adapter.

### Change a VM
The machine panel changes vCPUs, memory and notes, adds, grows, detaches or deletes disks, and manages network adapters, the CD/DVD drive and snapshots. **Delete virtual machine** is for administrators, on a powered off VM.

### Storage and tasks
Datastore usage, **Upload an ISO image** (stored in the `iso` folder, never overwriting a file) and recent tasks.

### Hosts
Maintenance, reboot and shutdown (host in maintenance, name typed again), vSwitches and port groups, storage rescan, services, NTP and VM autostart. The network carrying a VMkernel interface is protected.

## Configuration
**Polling interval** and **Usage alert threshold** are set per instance.

## Troubleshooting
- **No host visible**: the account has no role on the inventory.
- **The ESXi license forbids this action** or **add SSH access**: free license, the API is read-only.
- With the free license, changing a VM edits its `.vmx` file: the VM must be powered off. Some actions are not available.
- **The SSH host key changed**: check it is the same host (reinstall), then have an administrator forget the old key.
- Not supported: VM console, cloning, templates, migration, distributed switches, datastore creation and ESXi updates.
