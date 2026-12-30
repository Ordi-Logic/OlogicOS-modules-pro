## What this module does
Monitor and manage your GitHub repositories, from your account and from organizations: CI, pull requests, issues, releases and security alerts.

## Getting started
1. On GitHub, create a token under **Settings → Developer settings → Personal access tokens**.
2. Add an instance, paste the token and click **Test connection**.

### Which token
| Token | Covers | Notes |
| --- | --- | --- |
| Fine-grained (recommended) | A single account or organization | Fill in **Owner**. One instance per organization. The organization must allow this token type, sometimes after an administrator approves it. No access to repositories where you are an outside collaborator. |
| Classic | Every repository your account can access | Leave **Owner** empty. Very broad rights: protect it accordingly. An organization with SSO requires authorizing the token (**Configure SSO**). |

### Fine-grained token permissions (repository)
- Monitoring: *Metadata*, *Actions*, *Contents*, *Issues*, *Pull requests*, *Dependabot alerts*, *Code scanning alerts*, *Secret scanning alerts*, read.
- Common actions: *Actions*, *Issues*, *Pull requests* and *Contents*, write.
- Administration: *Administration*, *Secrets* and *Webhooks*, write. Creating a repository also requires the token to cover all repositories of the owner.

### Classic token scopes
`repo`, `read:org`, `security_events`; `workflow` to rerun workflows that change workflow files; `admin:repo_hook` for webhooks.

## Features
### Main view
Search and the **Owner** selector filter every tab. In **PRs and issues** and **Administration**, sections start collapsed: click a title to expand it.
- **Repositories**: visibility, default branch, open PRs and issues, last push. **Manage** opens repository administration.
- **CI**: latest run of each workflow on the default branch, failures first. **Rerun**, **Rerun failed**, **Stop**. Logs stay on GitHub (link).
- **PRs and issues**: comment, merge (merge commit, squash or rebase), create and close issues.
- **Releases**: latest published versions.
- **Security**: Dependabot, code scanning and exposed secret alerts. The value of a detected secret is never shown.
- **Administration** (administrators): create a repository, settings and visibility, archiving, default branch protection, collaborators, Actions secrets, webhooks. Protection settings not shown are preserved.

### AI assistant
Changes require approval. The value of an Actions secret, and the signing secret of a webhook (mandatory this way), are typed on the approval card, never in the conversation. Administration tools are reserved to administrators and refused to API keys.

### Widget
Failing CI, open pull requests and alerts.

### Alerts
Instance unreachable, failing workflow, new security alert, token expiring within 7 days. The pull request awaiting review for 48 hours is off by default. On the first collection of a repository (and after a server restart), existing items trigger nothing.

### Deploying from other modules
Deployment modules (Node.js) offer this instance's repositories: pick the instance, the repository, then the branch. The token stays in this module and the scope (owner, repository list) applies there too. You need access to the GitHub module and visibility on the instance; an already linked application can then be redeployed by anyone who manages it. Instances hosted on a satellite are not offered.

## Configuration
| Field | Purpose |
| --- | --- |
| Instance name | Display name. |
| Personal access token | Encrypted, never shown again. |
| Owner | Account or organization; empty = everything the token sees. |
| Watched repositories | `owner/name`, comma separated; empty = all. |
| Polling interval | 120 to 3600 s (300 by default). |
| Allow administration | Off by default. Without it, repository settings cannot be changed. |

At most 300 repositories per instance, most recently active first; 25 items per repository and list. With many repositories, the first collection takes a few minutes.

## Troubleshooting
- **Token rejected or expired**: create a new token and replace it in the instance.
- **The organization does not allow this type of token**: an organization administrator must allow or approve it.
- **Authorize the token for SSO**: **Configure SSO** button next to the token on GitHub.
- **GitHub API rate limit reached**: collection resumes by itself; lengthen the interval or restrict the watched repositories.
- **No security alerts**: feature disabled on the repository, plan without Advanced Security, or missing permission.
