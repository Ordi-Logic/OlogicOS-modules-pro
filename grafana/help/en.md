## What this module does
Monitor and manage an existing Grafana installation: health, dashboards, alerts, data sources, accounts and plugins.

## Getting started
1. In Grafana, open **Administration → Users and access → Service accounts**, create an account with the `Admin` role, then add a token. A lower role limits the available features.
2. Add an instance with the **Grafana address** and the **Service account token**, then **Test connection**.
3. Optional: enter the **Server administrator** (login and password). Grafana requires it for server accounts, organizations and plugin installation.

A service account token is limited to one organization. To follow several, create one instance per organization.

## Features
### Overview
Version, organization, database state, counters, current alerts and data source checks.

### Dashboards
Search and filter by folder, open in Grafana, **Export** one dashboard or **Export all** (500 dashboards and 8 MB at most), **Import** a JSON file, **Delete**. A file with `__inputs` variables must be imported from Grafana.

### Alerting
Alert rules (pause, resume, delete), **Silences** (create, expire) and contact points (name and type only). File-provisioned rules cannot be changed. Rules are created in Grafana.

### Administration
Reserved for the OlogicOS `admin` role: data sources, users, service accounts, organizations, plugins. Note: **Remove** on a member who has no other organization deletes their account (Grafana behaviour). A new token value is shown only once. Changing a data source address requires entering its secret again. Plugin installation must also be allowed by Grafana.

### Server
Optional link to the container (Docker module) or Linux service (Linux hosts module) hosting Grafana: state, logs, restart, and start and stop for a container. Your permissions on these modules apply. Package or image updates are done in those modules.

### Widget
State, version, firing alerts and failing sources. With several instances, one line per instance.

## Configuration
- **Accept a self-signed certificate**: enabled by default.
- **Polling interval**: 15 to 3600 seconds (60 by default).

## Troubleshooting
- *Token or password rejected*: the token expired or the service account is disabled.
- *Insufficient Grafana permissions*: give the service account the `Admin` role.
- *Unexpected response*: check the address, including the sub-path if Grafana is published under a prefix.
- *Source not testable*: this data source type has no health check in Grafana.
