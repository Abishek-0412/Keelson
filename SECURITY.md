# Security Policy

## Reporting a vulnerability

Please use GitHub Private Vulnerability Reporting on this repository.
Do not open a public issue for security defects.

## Data scope

Threat model and controls: [docs/security.md](docs/security.md).

Throughline stores project decisions and architecture notes.
Do not store secrets, tokens, private keys, or personal data in memories.
High-confidence secret patterns are blocked on write and on import.
Tools can read and write only the Throughline store. They never read
.env files, environment variables, or the rest of your filesystem.

## Supported versions

Only the latest `main` is supported while the project is before 1.0.

## Project security controls

- Dependabot alerts and weekly updates, `npm audit` in CI, CodeQL on `main`
- Frozen lockfile installs (`npm ci`); GitHub Actions pinned to commit SHAs
- `.env` is gitignored; real secrets live in GitHub Actions secrets or the host dashboard
