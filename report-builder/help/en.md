## What this module is for
**Report Studio** composes reports from your modules' data, archives, prints and exports them (PDF, HTML, Markdown, CSV).

## Getting started
1. Add the instance (only one).
2. In the library, **Customize** a ready-made template or create a **New template**.
3. **Generate report**.

## Features
### Template library
Templates by category, period (24 h, 7 days, 30 days or custom), AI summary and delivery.

### Report builder
Blocks: executive summary, KPI grid, module table, chart, alerts digest, free text and database extraction (read-only, grouping and subtotals). Table of contents, pagination, logo, schedule and live preview.

### Visible data
A report only reads the equipment its author can see: other users' private instances are left out. A scheduled report reads with the rights of whoever last saved the template (a template saved before this rule reads everything: save it again). An archive is only readable by people who can see every instance it includes, by its author and by administrators (archives made before this rule are still filtered by module only).

### Archives & history
View, print (also on a network printer), download, export, delete.

### Widget
Latest reports, one-click favorites and upcoming schedules.

Automatic delivery goes through connectors (storage, email, notifications) or a printer.

## Configuration
| Field | Purpose |
| --- | --- |
| Organization name | Shown on reports. |
| Paper format, orientation | A4 or Letter; portrait or landscape. |
| Archive retention (days) | 365. |
| Allow AI summary | Enabled. |

The custom logo (PNG, JPEG or SVG, 100 KB) is chosen in the settings.

## Troubleshooting
- **Unavailable sources**: the report says so; check modules and your rights.
- **Save refused**: a KPI grid needs 2 to 6 indicators.
- **Query refused**: only `SELECT` and `WITH` are accepted.
- **Printing failed**: check the printer; other deliveries continue.
