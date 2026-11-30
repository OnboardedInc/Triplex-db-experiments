# Downloads ledger (Sam's standing permission of 2026-11-10: up to 19.0 GiB in total, any lane)

Budget basis: 38.07 GiB free on the Mac's data volume at 2026-11-10 13:51 UTC; half is 19.03 GiB. Sizes are the image sizes
Docker reports after the pull (uncompressed, so an upper bound on what was fetched). Decision text:
`lab/research/SAM-decisions-2026-11-09.md`.

| When (UTC) | What | Why | Size | Running total |
| --- | --- | --- | --- | --- |
| 2026-11-10 12:22 | `apache/kafka:4.1.1` | XTDB shared log (lane X) | 0.22 GiB | 0.22 GiB |
| 2026-11-10 13:52 | `ghcr.io/xtdb/xtdb-aws:2.2.0` (`sha256:d7989bfa11f9…`) | XTDB with Kafka log and S3 storage modules (lane X) | 0.16 GiB | 0.38 GiB |
| 2026-11-10 13:52 | `cgr.dev/chainguard/minio:latest` (`sha256:fb893e36fc36…`) | S3-compatible object store for two-node XTDB | 0.05 GiB | 0.43 GiB |
| 2026-11-10 13:52 | `chrislusf/seaweedfs:3.97` (`sha256:bb05d66d2963…`) | fallback S3-compatible object store | 0.06 GiB | 0.49 GiB |
| 2026-11-10 21:0x | Temurin JDK 21.0.13 for macOS arm64 (tarball, checksum verified) | DX-N1 native mode (ended by Sam; files removed 21:45 UTC) | 0.19 GiB | 0.68 GiB |
| 2026-11-10 21:0x | Postgres.app 2.9.6 with Postgres 17 (dmg, checksum verified) | DX-N1 native mode (ended by Sam; files removed 21:45 UTC) | 0.11 GiB | 0.79 GiB |
| 2026-11-13 17:0x | `github.com/morluto/rea` at `cdc4541e` (shallow git clone, anonymous; MIT), kept outside the repository under the project tools folder | "reverse-engineer anything" skill for the transactor study DX-RE1 (Sam asked for it by name) | 0.14 GiB | 0.93 GiB |
| 2026-11-24 19:59 | `node:22.23.2-bookworm-slim` and `python:3.13-slim-bookworm` (Docker Hub, anonymous), pulled again | The orchestrator's disk clean-up at 19:47 UTC removed both base images from the lab VM by mistake while builders needed them | 0.56 GiB | 1.49 GiB |
| 2026-11-24 about 20:1x | `ghcr.io/xtdb/xtdb:2.2.0` (anonymous), pulled again by the Publish-beside-saves builder | The same clean-up removed it; the lab's disk checks start from it (the XTDB lane itself stays closed) | 0.15 GiB | 1.64 GiB |
| 2026-11-30 afternoon | `ubuntu:24.04` (Docker Hub, anonymous), pulled by the server preparation builder and removed by ID after use | The self-delete timer's tests on Linux (bash 5.2); not announced beforehand by the builder | 0.43 GiB | 2.07 GiB |
