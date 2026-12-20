# Contributing to stellar402

Thanks for your interest in contributing to **stellar402**! This project builds open, auditable HTTP 402 (x402) pay-per-query infrastructure on Stellar and Soroban.

---

## Drips Stellar Wave Workflow

This repository welcomes contributors through **Drips Stellar Wave**:

1. **Browse open issues** labeled `stellar-wave` (or review the curated backlog in [docs/WAVE_ISSUES.md](docs/WAVE_ISSUES.md)). Issues are tagged by complexity tier:
   - `trivial` (**100 pts**, also labeled `good first issue`)
   - `medium` (**150 pts**)
   - `high` (**200 pts**)
2. **Apply to an issue** via the Drips Wave portal or by commenting on the GitHub issue with a brief implementation plan and estimated timeline.
3. **Wait for assignment** before opening a PR so two contributors do not duplicate work.
4. **Submit one focused PR per issue** referencing the issue in the PR body using `Closes #<issue-number>`.
5. **Respond promptly to review feedback** — once CI and maintainer checks pass, the PR is merged and points are awarded automatically through Drips Wave.

---

## Local Development Setup

Prerequisites:
- Node.js `>= 20.9` and `pnpm` `10.x`
- Rust toolchain with `wasm32v1-none` target (`rustup target add wasm32v1-none`)
- Stellar CLI `>= 28` (`stellar --version`)

```bash
pnpm install
cp .env.example .env.local
```

> **Important:** Do not regenerate or delete `stellar/Cargo.lock` unless necessary — it pins `ed25519-dalek` to `2.2.0` to avoid `rand_core` compilation failures in `soroban-env-host`.

---

## Branch & PR Conventions

1. Create a descriptive branch from `main`:
   - `feat/short-description`
   - `fix/short-description`
   - `docs/short-description`
   - `contracts/short-description`
2. Keep each PR scoped to **one issue**.
3. Use clear commit messages (Conventional Commits such as `feat:`, `fix:`, `test:`, `docs:` are recommended).
4. Include `Closes #<issue-number>` in your PR description along with a summary of what changed and the exact verification output you ran.

---

## Required Local Validation

Run all relevant checks before opening or updating a pull request:

```bash
# 1. Soroban smart contracts (Rust unit tests + WASM build)
pnpm contracts:test          # cargo test --manifest-path stellar/Cargo.toml
pnpm contracts:build         # cd stellar && stellar contract build

# 2. TypeScript, linting, and Next.js production build
pnpm typecheck               # tsc --noEmit
pnpm lint                    # eslint .
pnpm build                   # next build
```

If your change touches live testnet flows or data providers, also verify with `pnpm stellar:smoke` or `pnpm buy xlm-spot` against testnet and note the transaction hash in your PR description.

---

## Pull Request Checklist

- [ ] PR references an assigned issue with `Closes #<issue-number>`
- [ ] `pnpm contracts:test` and `pnpm contracts:build` pass (when touching `stellar/`)
- [ ] `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass with zero errors
- [ ] Tests added or updated for new behavior
- [ ] Documentation (`README.md` or inline comments) updated if public behavior changed
- [ ] No secret keys (`S…`), `.env.local`, or credentials committed

---

## Security & Code of Conduct

- **Security:** Do not report vulnerabilities in public issues — see [SECURITY.md](SECURITY.md).
- **Code of Conduct:** Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- **License:** Contributions are licensed under the repository's [MIT License](LICENSE).
