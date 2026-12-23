## What this module is for
**Chart Studio** overlays metrics from any module on a common time grid, with a dual Y axis, thresholds and templates.

## Getting started
1. Create an instance: it is one board.
2. **Edit** → **+ Add chart**, then series (module, instance, metric).
3. **Save**.

## Features
### Board
Time range from 15 min to 30 d, zoom, CSV and PNG export, duplication.

### Editor
Up to 6 charts: line, area, bar, gauge or KPI. Aggregation, unit, left or right axis, multiplier, offset, threshold and color. French and English titles, live preview.

### Sources
- A module **metric**.
- A read-only **database**: table, SELECT query, find or aggregation.
- **Custom probes**: extract a value from an event, for modules without history.

### Templates
Energy and thermal, bandwidth, compute health (depending on installed modules).

### Widget
The board's charts.

## Configuration
| Field | Purpose |
| --- | --- |
| Refresh (s) | 30. |
| Default time range | `1h`, `6h` (default), `24h` or `7d`. |

## Troubleshooting
- **Partial data**: the kept history is shorter than the requested window.
- **Access to module denied**: you lack access to the series' module.
- **Source not found**: the instance was deleted.
- **Slow query**: with SQL, add `ORDER BY date DESC` (5000 rows at most).
