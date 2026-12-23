## What this module is for
The **Automation engine** runs “if event then actions” rules across all modules: module tools, notifications, emails, webhooks, files and reports.

## Getting started
1. Add the instance (only one).
2. Clone a template (created disabled) or create an automation.
3. **Simulate (Dry Run)**, then enable.

## Features
### My automations
Enable, run now, simulate, edit, delete. A webhook URL is shown only once; **Rotate token** creates a new one.

### Builder
- **Trigger**: module event, schedule (cron or fixed interval), incoming webhook or manual.
- **Conditions**: event data, time window or module state, combined with AND/OR.
- **Actions**: MCP tool, delay, notification, email, HTTP webhook, file, report, parallel group; `{{…}}` variables.
- Guards: cooldown, hourly maximum, loop depth.

### History
Step-by-step detail, resolved arguments and results, filters by status and rule.

### Templates
Temperature alert, unknown device, nightly maintenance, emergency shutdown.

### Widget
Active rules, successes and errors over 24 h, pinned macros.

A rule containing destructive actions asks for confirmation when enabled.

## Configuration
| Field | Purpose |
| --- | --- |
| History retention (days) | 30. |
| Concurrent runs maximum | 5. |
| Maximum run duration (s) | 600. |

## Troubleshooting
| Message | What to do |
| --- | --- |
| The rule is incomplete | Fill in the “to fill in” parameters. |
| Skipped (cooldown, cap, loop) | Adjust the guards. |
| Skipped (conditions) | Compare with the **last observed payload**. |
| Forbidden host | The webhook address is refused. |
| Tool not found | The module is missing or disabled. |
