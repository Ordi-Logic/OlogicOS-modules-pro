## What this module is for
The **TFTP server** exposes one file manager source for PXE/iPXE network boot, with ready-to-deploy templates and DHCP setup help.

## Getting started
1. Create an instance and choose the source (write allowed to deploy templates).
2. **Templates** tab: deploy netboot.xyz for example.
3. **DHCP** tab: copy options 66 and 67 to your DHCP server.

## Features
### Server
Listening state, source, mode, transfers and **Apply now**.

### Templates
netboot.xyz, iPXE, pxelinux, GRUB, WinPE; some binaries you must provide yourself.

### DHCP
Options and examples for ISC, dnsmasq, Windows, OPNsense, pfSense, MikroTik.

### Log
Requested files and result.

### Widget
Transfers, denials and errors.

## Configuration
| Field | Purpose |
| --- | --- |
| UDP port, listen address | 69. |
| Source, root folder | Exposed files. |
| Read-only | On (recommended). |
| Announced address, HTTP base URL | For DHCP and menus. |
| Allowed and denied addresses | Fill them in. |
| Block, window, timeout, retries | 1468, 1, 3 s, 5. |
| Transfers, received size | 32, 4 per IP, 512 MB. |

TFTP has no authentication: never expose this port to the Internet. Secure Boot requires signed binaries.

## Troubleshooting
- **Client does not boot**: check DHCP, relay and UDP firewall (ephemeral ports included).
- **iPXE loop**: apply the “iPXE client” rule.
- **Read-only source**: raise its ceiling.
- **Port denied or in use**: change or free it.
