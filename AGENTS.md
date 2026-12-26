# ME. — Project instructions

Use [DevDNA](https://github.com/hamailiqbal2006/DevDNA) as the development playbook. Begin with its START-HERE, AGENTS and relevant modules, then read this project's [state](docs/PROJECT_STATE.md), [roadmap](docs/DEVELOPMENT_ROADMAP.md), [requirements](docs/PRODUCT_REQUIREMENTS.md) and applicable specifications.

- Preserve the canonical ME. identity, Kinetic Editorial design, existing approved behavior and all 17 feature groups. Respect explicit approval gates.
- Keep the monorepo and typed contract boundaries; extend existing providers and services rather than creating parallel implementations without rationale.
- Separate real native learning functionality from mock Today features. Never present mock data as persisted production state.
- Work in functional, testable slices. Protect encrypted user data and apply changes with reviewed forward migrations, backups and isolated QA vaults.
- Keep local AI optional, source-grounded and transparent. Never bypass provider access controls, scrape restricted materials or circumvent DRM/ads.
- Record factual status, potential issues and test results separately. Verify native Windows flows before claiming they work.
- For Coursera, first inspect the actual local branch and reproduce the reported issue; the published Phase 03.1.3 baseline has no confirmed provider.
- Consult [security guidance](docs/SECURITY.md), [contribution guidance](CONTRIBUTING.md), and the [decision log](docs/DECISION_LOG.md). Keep the README and project state synchronized with actual milestones.

Do not rewrite approved visual work, publish private user data, add paid dependencies, or perform destructive migrations without explicit authorization.
