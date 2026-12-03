# Security

Stempeed is pre-alpha; there is no supported production/LTS release or promised response SLA.
Do not deploy this scaffold against live institutional data.

Do not disclose credentials, personal data or exploit details in a public issue.
Use GitHub private vulnerability reporting **if enabled**. Otherwise arrange a private reporting
channel with the repository owner before sharing sensitive details; no dedicated security mailbox is configured here.

The sample server is loopback-only development tooling, not a production web server.
Client-side state, disabled controls and future agent permissions are not substitutes for server-side authorization.
No telemetry or external AI connection is included in the runtime.

For a private report, identify the affected commit, configuration and synthetic reproduction conditions.
The maintainer records the affected revisions, verifies a regression test, and identifies the fixed
revision and rollback path before updating deployment instructions. Operators retain their approved
kit fingerprint, previous application revision and database backup separately. The pilot SSO issuer,
enterprise role mapping, MCP host and audit-file access are managed by the installing organization.
