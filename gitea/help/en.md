## What this module does
Monitor and administer the repositories of a Gitea server: CI (Gitea Actions), pull requests, issues and releases.

## Getting started
1. In Gitea, open **Settings → Applications** and create a token.
2. Add an instance, enter the Gitea address and the token, then click **Test connection**.

The address must match the one configured in Gitea (`ROOT_URL`), otherwise links to Gitea are not shown.

To install a Gitea server from OlogicOS: **Application catalog → Gitea**. Finish the installation in Gitea right away by creating the administrator account.

### Token scopes
| Use | Scopes to tick |
| --- | --- |
| Monitoring | `read:user`, `read:repository`, `read:issue`, `read:organization` |
| Day-to-day actions | plus `write:repository`, `write:issue` |
| Administration | plus `write:organization` (repository in an organization), `write:user` (personal repository) |

The token's account also needs the matching rights on the repository: administration requires being its administrator.

### Gitea versions
| Version | Available |
| --- | --- |
| 1.24 | Repositories, PRs, issues, releases, administration |
| 1.25 | Plus the workflow list |
| 1.26 | Plus rerun |
| 29 | Plus cancelling a running workflow |

Forgejo is not supported.

## Features
### Main view
Search and the **Owner** selector filter every tab.
- **Repositories**: visibility, default branch, open PRs and issues, last activity. **Manage** opens the repository administration.
- **CI**: latest run of each workflow on the default branch, failures first. **Rerun**, **Rerun failed**, **Cancel**. Logs stay on Gitea (link).
- **PRs and issues**: comment, merge (commit, squash or rebase), open and close issues.
- **Releases**: latest published versions.
- **Administration** (administrators): create a repository, settings and visibility, archiving, default branch protection, collaborators, Actions secrets, webhooks (https URL).

Protection applies to the rule named after the branch: a pattern rule (`release/*`) is not shown. Without required reviews, a rule created here still allows direct pushes; with reviews, they are blocked.

### AI assistant
Changes require approval. The value of an Actions secret and a webhook signing secret are typed on the approval card, never in the conversation. Administration tools are restricted to administrators and refused to API keys.

### Widget
Failing CI and open pull requests.

### Alerts
Instance unreachable and failing workflow. Pull request awaiting review for 48 hours is disabled by default. On the first collection of a repository (and after a server restart), existing items trigger nothing.

### Deploying from other modules
Deployment modules (Node.js) offer this instance's repositories: pick the instance, the repository, then the branch. The token stays in this module and the scope (owner, repository list) applies there too. You need access to the Gitea module and visibility on the instance; an already linked application can then be redeployed by anyone who manages it. Instances hosted on a satellite are not offered.

## Configuration
| Field | Purpose |
| --- | --- |
| Instance name | Display name. |
| Gitea address | `http(s)://host[:port][/path]`. |
| Access token | Encrypted, never shown again. Must be re-entered when the address changes. |
| Owner | Account or organization; empty = everything the token sees. |
| Followed repositories | `owner/name`, comma separated; empty = all. |
| Ignore certificate errors | Off by default. Tick only for a self-signed certificate on a trusted network. |
| Collection interval | 120 to 3600 s (300 by default). |
| Allow administration | Off by default. Without it, repository settings cannot be changed. |

At most 300 repositories per instance; 25 items per repository and list.

## Troubleshooting
- **Token rejected or expired**: create a new token and replace it in the instance.
- **Insufficient rights**: missing token scope, or account without rights on the repository.
- **Not supported by this version**: upgrade Gitea (table above).
- **Secrets over `http`**: with an `http` address, the token and secrets travel unencrypted; prefer `https`.
