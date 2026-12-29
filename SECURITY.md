# Security Policy

## Reporting a Vulnerability

The U1-AI team takes security seriously and appreciates responsible, good-faith disclosure from the security research community.

**Do NOT open a public GitHub issue, pull request, or discussion for an unpatched security vulnerability.**

Instead, please report vulnerabilities privately through GitHub Private Security Advisories:

- **Primary Reporting Channel:** <https://github.com/U1-AU/U1-AI/security/advisories/new>
- **RFC 9116 Discovery File:** `public/.well-known/security.txt`

### What to Include in Your Report

To help us triage and remediate issues quickly, please include:

1. A clear description of the vulnerability and affected component(s) or file paths.
2. Step-by-step reproduction instructions or a minimal, non-destructive proof-of-concept (PoC).
3. Potential security impact and suggested CVSS v3.1 vector (if known).
4. Any relevant environment details (OS, Node.js version, commit hash, or release version).

> **Never commit or include real secrets:** Never commit API keys, access tokens, `.env*` files, private keys, certificates, database files, or personal/production credentials to this repository, and always redact any live secrets from vulnerability reports and proof-of-concept logs.

## Supported Versions

Security fixes are released for the current major line on `main`:

| Version | Supported |
| ------- | --------- |
| `3.x` (`main`) | Yes |
| `< 3.0` | No (upgrade to latest `3.x`) |

## Response SLAs & Remediation Targets

We aim to meet the following response and remediation targets upon receiving a valid report:

| Milestone / Severity (CVSS v3.1) | Target Timeline |
| -------------------------------- | --------------- |
| Initial Acknowledgement | Within 48 hours (2 business days) |
| Triage & Severity Assessment | Within 5 business days |
| **Critical** (`9.0 – 10.0`) | Patch target within 7 days |
| **High** (`7.0 – 8.9`) | Patch target within 14 days |
| **Medium** (`4.0 – 6.9`) | Patch target within 30 days |
| **Low** (`0.1 – 3.9`) | Patch target within 90 days |

## Coordinated Vulnerability Disclosure Window (90 Days)

We follow a standard **90-day coordinated disclosure window** from initial acknowledgement:

- Once a report is triaged (`triaged`), we work with the reporter to validate the fix (`patched`) and prepare a public advisory (`disclosed`).
- If a fix is released prior to day 90, we coordinate advisory publication to give users a reasonable window to upgrade.
- If a complex architectural fix requires additional time near day 90 and active remediation is underway, we may request a mutually agreed good-faith extension.
- If a vulnerability is confirmed to be actively exploited in the wild, we prioritize an emergency patch and accelerated advisory disclosure.

## Safe Harbor

We support good-faith security research conducted in accordance with this policy. If you make a good-faith effort to comply with this policy:

- We consider your research authorized and will not initiate legal action or pursue law enforcement referral for good-faith testing within scope.
- Please test only against local instances or assets you own and control.
- Do not access, modify, retain, or exfiltrate data belonging to other users. If you inadvertently encounter sensitive data during testing, stop immediately, purge any local copy, and notify us in the advisory.

## Out-of-Scope Issues

The following are generally out of scope for coordinated security advisories:

- Denial-of-service (DoS/DDoS) attacks, resource exhaustion floods, or automated high-volume scanner traffic.
- Social engineering, phishing, or physical attacks against maintainers or users.
- Vulnerabilities in third-party services, upstream cloud providers, or external model providers outside this repository's control.
- Theoretical or best-practice findings without a concrete, reproducible security impact.
- Self-XSS or attacks requiring the user to knowingly execute untrusted local code with full shell privileges outside a documented sandbox boundary.
- Missing optional hardening headers on local-only development endpoints without demonstrable exploitability.
