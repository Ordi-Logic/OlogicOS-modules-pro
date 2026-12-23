## What this module is for
**Traefik** installs or attaches a Traefik reverse proxy and publishes your OlogicOS services.

## Getting started
1. Add an instance and choose the mode: Docker, Linux binary or existing Traefik.
2. Set the **Base domain** and Let's Encrypt if needed.
3. **Install / apply** (or **Publish / apply**).

## Features
### Overview
Health, published and unpublished services with the reason, certificates.

### Exposed services
Tick **Expose**, with subdomain and domain.

### Manual routes
Routes to services outside OlogicOS and middlewares: authentication, HTTPS, IP list, rate limit, prefix, security headers.

### Logs
Traefik messages.

### Live
Active routers and services.

### Widget
State, published routes and errors.

## Configuration
| Field | Purpose |
| --- | --- |
| Mode, target host, version | `docker`, `native` or `external`. |
| HTTP, HTTPS, API ports | 80, 443, 8099. |
| API password | 12 characters minimum. |
| Base and additional domains | Published names. |
| Publish exposed services | On. |
| Let's Encrypt, email, DNS provider and token | `none`, `http`, `tls`, `dns`. |
| Existing Traefik: API URL, publishing, directory, entrypoints | Attachment; only an `ologicos-….yml` file is written. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| No base domain set | Fill it in. |
| Host not reachable | Check the upstream address. |
| Directory not watched | Check `providers.file.directory`. |
| API authentication refused | Check user and password. |
