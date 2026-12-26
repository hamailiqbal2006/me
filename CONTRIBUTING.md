# Contributing to ME.

This repository is an active personal project. Keep changes focused on the approved product scope and the current functional slice.

1. Read [AGENTS.md](AGENTS.md), [project state](docs/PROJECT_STATE.md), the [roadmap](docs/DEVELOPMENT_ROADMAP.md), and the relevant specification.
2. Reproduce a problem and identify its root cause. Use a focused branch and make the smallest useful change; preserve approved design and existing data.
3. For contracts or behavior changes, update the corresponding specification and add regression tests. For significant architecture changes, record an ADR.
4. Run the applicable commands in the [README verification section](README.md#verification). Distinguish mock/browser checks from native Windows tests; use an isolated vault and never commit real personal data.
5. Review the diff, verify links and status claims, and open a pull request with evidence, limitations and rollback considerations where relevant.

Do not commit API keys, private database files, model weights, account cookies, raw personal logs or unauthorized course/character assets. See [SECURITY.md](SECURITY.md).
