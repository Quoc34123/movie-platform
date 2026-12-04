# Legal sample seed verification — 2026-12-04

Scope: the remaining Phase 02 sample-content fixture on `feature/foundation-sample-seed`, based on merged PR #3 (`b3c9f66`). This creates private development objects and fixture metadata; it does not create Catalog/Media tables, a viewer endpoint, HLS or Identity.

## Source and integrity

The [official Sintel trailer](https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4) was retrieved over HTTPS from Blender on 2026-12-04. Measured length: **4,372,373 bytes**. SHA-256: `b670602fa00934ca27c4351bb0efe7ea7a07fae57284e44226025eeed7c51254`. The original bytes and credits are preserved; no video binary is committed.

[Blender's sharing terms](https://durian.blender.org/sharing/) license project material under CC BY 3.0 and specify attribution. The checked-in manifest carries the source/project/license links, copyright notice and modification statement. The same JSON is stored next to the video and cached with it. Metadata is normalized to UTF-8/LF so checkout line endings do not change its storage checksum.

The official AWS CLI `2.39.6` image was resolved to `sha256:eccdb3ec77e159d43ca6a750a70738c546883138be7f094498294a1477ec7e42`. Its only invoked executable is the supported AWS CLI entrypoint. The tools-profile client is non-root, read-only, resource bounded, and uses the fixed local MinIO endpoint. Credentials are environment inputs, not command arguments or report fields. See [AWS's image interface/version guidance](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-docker.html).

## Verification record

- Baseline: merged `develop` workflow [47282130147](https://github.com/Quoc34123/movie-platform/actions/runs/47282130147) passed. Local Compose config validation passed. No Java/frontend business code changes in this branch.
- Task 1 RED: the focused test failed with `Legal sample seeder has not been implemented` before the core script existed.
- Initial Task 1 GREEN: isolated real-MinIO checks passed first creation, unchanged repeat, stored metadata/attribution, private anonymous denial, corrupted-cache rejection, invalid credentials, refusal of an existing public policy and refusal to overwrite conflicting bytes. Cleanup removed the owned project. Metadata cache normalization was then added and is included in final verification below.
- Task 2 RED: the expanded full smoke failed with `Local sample orchestration has not been implemented` before the one-command wrapper existed.

- Final focused test after metadata normalization: **passed**, exit zero. Fresh private objects were created, both repeat runs left them unchanged, and all cache/credential/policy/content failure checks passed. Its project was removed.
- Full operations smoke `movie-ops-de118b6b49`: **passed**, exit zero. Bad-cache orchestration left the queue empty. Valid runs created **two objects then zero objects**, retained both LastModified values, and SQL reported **one inserted job then zero duplicates**. Eight saved API assertions, six private-management path checks, two scrape targets, Grafana and correlated JSON logging also passed. Project-label queries confirmed no remaining containers, volumes or networks after cleanup.
- `Test-SecurityScans.ps1`: **passed**, no source secrets; the frontend dependency High/Critical gate passed. Compose configuration and `git diff --check` also passed.

Raw evidence stays under ignored `.artifacts/`; CI retains reports for seven days. The branch workflow also runs the focused checks, full smoke, unchanged backend/frontend checks and application runtime-image scans on Linux/PowerShell 7. Follow [branch Actions results](https://github.com/Quoc34123/movie-platform/actions?query=branch%3Afeature%2Ffoundation-sample-seed) for remote outcomes, which are separate from the local results above.

## Reproduce

After starting the stack:

```powershell
.\scripts\Seed-Local.ps1
```

Isolated verification, with no existing stack data touched:

```powershell
.\tests\resilience\Test-LegalSampleSeed.ps1
.\tests\resilience\Test-FoundationOperations.ps1
.\tests\security\Test-SecurityScans.ps1
```

Run heavy checks sequentially on the 7.7 GB development host. The focused test needs only its own MinIO project; full operations testing owns a separate complete Compose project. Both clean their own volumes/networks/containers.

## Failure and ownership boundaries

The seed hashes source bytes before any storage operation. Missing objects are distinguished from authorization/network errors. Every existing key is preflighted before creating either object. Conditional/checksummed puts prevent overwrites, authenticated heads verify stored size/checksum/type, and anonymous heads must return 403. Existing policies and mismatched objects cause failure without being replaced. A failed SQL job seed can leave verified media objects; rerunning resumes safely, with no cross-storage transaction claim.

The AWS CLI is a development tool; the existing application runtime-image scan evidence covers backend/frontend images, not all third-party Compose/tool images. No R2, production credentials, provider provisioning or production performance result is claimed. Phase 01's complete design review remains open; later Catalog/Media ingestion must use those modules' public interfaces rather than treating this fixture as a ready movie.

## Implementation decisions

- Portable metadata/video fixtures precede business-table ingestion; the cost is that this seed does not make a movie browsable yet.
- The official pinned AWS CLI is a local tools-only client; the cost is another ephemeral image to download and run.
- A PowerShell wrapper provides the complete seed while preserving the old SQL command; the complete seed therefore requires that wrapper rather than the legacy SQL-only command.
- Existing backend/frontend suites run again in remote CI because their code did not change; local verification concentrates on the new storage/orchestration behavior. This does not claim a fresh local Java/frontend test run.
- Native PowerShell records the execution ledger because the installed Git Bash helpers previously returned no artifacts; those helper scripts are not exercised by this work.

## Final review

A fresh read-only review of `b3c9f66..335a816` found no confirmed Critical or Important defects. One Minor finding was retained: fixed JSON report paths preserve an earlier success after a later failed attempt. The README now explicitly defines them as last-success reports and requires checking the current command exit code. Attempt timestamps and failure reports are deferred; this does not affect failure exit codes or CI gates.

The review did not independently establish legal sufficiency, hostile concurrent policy changes, execution on every platform, external image security, or future business modules. Rulings: official source/license links and attribution are recorded without claiming a legal opinion; object checks are not an atomic transaction with administrator policy edits; actual local execution is recorded above and remote CI remains a separate gate; a pinned tool image is not a claim that every third-party image is vulnerability-free; Identity, Catalog ingestion and HLS remain outside this slice.

## Remote portability regression

The first branch workflow [47286495559](https://github.com/Quoc34123/movie-platform/actions/runs/47286495559) passed backend, frontend and source scans, but the real-MinIO test exposed Unix expansion of the bare `*` conditional-upload argument into repository filenames. AWS CLI rejected those filenames with exit 252. The condition is now passed as one `--if-none-match=*` argument, retaining the create-only rule. The same focused integration suite is the regression check; Windows verification and a fresh Linux workflow must both pass before delivery. See [PowerShell's Unix native wildcard behavior](https://learn.microsoft.com/en-us/powershell/scripting/whats-new/unix-support).
