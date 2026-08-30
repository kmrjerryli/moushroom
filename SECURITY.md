# Security Policy

Moushroom 0.1 is a personal-use beta maintained on a best-effort basis.

## Report a vulnerability

If the repository has GitHub Private Vulnerability Reporting enabled, use **Security → Report a vulnerability**. Do not open a public issue for an unpatched vulnerability that could expose books, OAuth tokens, or Drive data.

For ordinary non-sensitive bugs, use the guided Bug report issue form.

## Secrets

Moushroom never needs a Google client secret. `VITE_GOOGLE_CLIENT_ID` is a public Web client identifier. OAuth access tokens stay in memory and must not be copied into issues, screenshots, logs, or source files.

Only current browsers receive support. Keep the browser, operating system, and personal deployment updated.
