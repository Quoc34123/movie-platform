# Legal sample seed

Complete the remaining sample-content portion of Phase 02 after merged PR #3. The user requested a new branch and continued implementation of the supplied roadmap. Execution stays inline in the existing linked worktree, starting from `b3c9f66` on `feature/foundation-sample-seed`.

## Deliverable

One PowerShell command seeds the existing no-op job plus one legally reusable video fixture and its movie metadata/attribution document into local MinIO. The fixture is the unmodified official Sintel 480p trailer, 4,372,373 bytes, SHA-256 `b670602fa00934ca27c4351bb0efe7ea7a07fae57284e44226025eeed7c51254`. The binary stays out of Git. A tracked manifest records title, year, type, source, license, attribution, size, checksum and private object keys.

Use [Blender's source file](https://download.blender.org/durian/trailer/sintel_trailer-480p.mp4) and [sharing terms](https://durian.blender.org/sharing/): CC BY 3.0, with the required Blender Foundation credit and license/source links. Preserve source bytes and trailer credits. Do not use project logos or imply endorsement. No TMDB data or credentials are needed for this fixture.

## Design choices delegated to the builder

- Store the video and JSON manifest in a dedicated `movie-platform-samples` bucket under `sintel/`. This is a development fixture for later Catalog/Media ingestion, not a published catalog movie, playable asset or viewer endpoint. Those modules do not yet own business tables.
- Use a digest-pinned official AWS CLI container as a local S3 client. Run only its supported `aws` entrypoint; do not depend on shell utilities inside that image. The tool talks only to `http://minio:9000`; credentials come from Compose environment, never command arguments or reports. The client is tools-profile-only and uses read-only fixture mounts.
- A core storage seeder handles manifest validation, bounded HTTPS download, local checksum verification, S3 conditional creation, authenticated verification and anonymous denial. A small local orchestration script also invokes the existing SQL job seed. Existing SQL seeding remains available.
- Cache verified source bytes under ignored `.artifacts/`. Stage downloads under unique temporary names; validate length and SHA-256 before publishing to cache or storage. A valid cached file makes later runs independent of the Blender download server. Reject a corrupted cache before any storage mutation.
- Existing objects with the expected size, SHA-256 checksum and content type are unchanged. Refuse mismatched objects or an existing bucket policy rather than overwrite content or change permissions. Missing bucket/object errors are distinguished from authentication/network failures. Conditional `PutObject` prevents races from overwriting an existing key.
- Verify storage checksums returned by MinIO and require anonymous object reads to be denied. Never enable public bucket access. Preserve the no-op job's deduplication behavior.

## Acceptance and failure cases

An isolated MinIO test proves first creation, unchanged repeat run, intact attribution/metadata, corruption rejection, authentication failure, anonymous denial, refusal of existing public policy and refusal to overwrite conflicting content. The complete existing operations smoke calls the one-command seed twice, verifies the seeded job and records fixture results alongside monitoring evidence. CI runs the isolated seed checks and retains reports. Existing application tests and API contracts keep their behavior.

Keep existing developer containers/data untouched: tests use unique Compose project names, temporary overrides and fresh volumes, and remove only their own resources. Remote CI for PR #3 is existing baseline evidence; this branch must obtain its own results. A source/network/tool failure is a failed check, never a passing seed.

## Boundaries

No Catalog/Media database schema, API, admin upload, HLS, Identity, R2 account provisioning or production deployment in this slice. Sample metadata is a portable fixture, not invented production rows. Phase 01 design gates remain open. The plan's one-command seed requirement does not require hiding the existing low-level SQL tool.

## Checked primary references

- [Blender sharing terms](https://durian.blender.org/sharing/)
- [Blender project download page](https://durian.blender.org/download/)
- [AWS CLI container interfaces and version pinning](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-docker.html)
- [S3 conditional PutObject and integrity checks](https://docs.aws.amazon.com/cli/latest/reference/s3api/put-object.html)

AWS CLI `2.39.6` image digest was resolved locally on 2026-12-04: `sha256:eccdb3ec77e159d43ca6a750a70738c546883138be7f094498294a1477ec7e42`.
