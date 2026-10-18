# Secret scan, 2026-10-18

Scan of the full git history of `sycu8/wildfire-map` before the repository is made public. No history was rewritten. No secret value is written in this file.

Public HEAD for this report is `origin/main` at `0e2484b86bc9e024d7d9c295708da4f62ee59aff` (2026-10-18 16:09:34 +0000).

## Result

No credential value is present in any commit on any branch, or in the extra commits GitHub still serves by SHA after branch tips moved. A history rewrite is not required to remove a leaked secret. The matches below are names, empty placeholders, a path template, a four-digit year, and GitHub Actions secret references.

GitHub secret-scanning alerts were not readable with this token (HTTP 403). That check is still worth running in the GitHub UI before the repo is public.

## How this was scanned

Tools, all run locally. Trufflehog verification was left off so a match would not be sent to a provider.

| Tool | What it covered | Result |
| --- | --- | --- |
| gitleaks 8.30.1 | `gitleaks git --redact=100 --log-opts='--all --reflog --full-history'` | 50 commits, 14.62 MB, report `[]`, log line `no leaks found` |
| trufflehog 3.99.2 | `trufflehog git file:///workspace --json --no-verification --no-update` | 1,352 chunks, 13.19 MB, 0 unverified, 0 verified |
| Custom walk | Every commit from `git rev-list --all` (48) and every reflog-only commit (12). Line scan for the patterns below. Matched text was discarded after classification. | 0 values classed as credential material |

gitleaks reported 50 commits. `git rev-list --all --reflog` lists 60 objects, including 6 merge commits. The custom walk read all 60.

Branch tips scanned:

- `origin/main`
- `origin/fix/backfill-noaa`
- `origin/fix/backfill-stream`
- `origin/fix/data-pipeline`
- `origin/fix/engine-spike`
- `origin/fix/pr5-regression-tests`
- `origin/fix/v1-backend`
- `origin/fix/v1-web`
- `origin/proto/look`

No tags. The stash is empty. This clone had no ignored `.env` or `.dev.vars` file on disk. Root `.gitignore` ignores `.env` and `.env.*` and keeps `.env.example`. `pipeline/.gitignore` ignores `.dev.vars`.

Patterns in the custom walk: private-key blocks; AWS access-key ids; GitHub, GitLab, Slack, Google, Stripe, and npm token shapes; JWTs; `Authorization: Bearer`; `FIRMS_MAP_KEY` and `MAP_KEY` assignments; `EARTHDATA_TOKEN`, `EARTHDATA_USERNAME`, `EARTHDATA_PASSWORD`; `CF_API_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_TOKEN`, `CF_TOKEN`, `WRANGLER_TOKEN`; generic `api_key`, `api_token`, `secret`, `password`, and `access_token` assignments of 8 or more characters; a FIRMS area-API URL with a 20-character path key; filenames `.env`, `.env.*`, `.dev.vars`, private keys, and `credentials.json`. Commit messages were included.

## Credential values

None. Nothing in this class is live in HEAD, because nothing was found.

## Matches reviewed

These are the lines a grep for those names will hit. Each one was classified from its shape. The value itself is omitted.

### GitHub Actions references

The workflow files pass a secret name into the environment. The value stays in GitHub Actions secrets.

| File | Line in HEAD | Name | Live in HEAD | Where it appears |
| --- | --- | --- | --- | --- |
| `.github/workflows/backfill.yml` | 27 | `secrets.CLOUDFLARE_API_TOKEN` | yes | Same expression from `26ea15a37a2e9df58a2c9e5bdd20a78a844b770d` (2026-10-18 11:58:07 +0000) through HEAD. Older revisions of this file use lines 17 and 22. |
| `.github/workflows/backfill.yml` | 29 | `secrets.FIRMS_MAP_KEY` | yes | Same span. Older revisions use lines 19 and 24. |
| `.github/workflows/backfill.yml` | 30 | `secrets.EARTHDATA_TOKEN` | yes | Same span. Older revisions use lines 20 and 25. |
| `.github/workflows/deploy.yml` | 25 | `secrets.CLOUDFLARE_API_TOKEN` | yes | Same expression from `26ea15a37a2e9df58a2c9e5bdd20a78a844b770d` through HEAD. An older revision also used line 20. |
| `.github/workflows/deploy.yml` | 22 in older revisions | `secrets.FIRMS_MAP_KEY` | no | Present in `883601a4730839c2c2e92d409a99fcd3756460ef` and `fde962298c9b25ac4dc6083032d0e87201b3fac4` only. HEAD `deploy.yml` does not set `FIRMS_MAP_KEY`. |
| `.github/workflows/sentinel-mosaic.yml` | 24 | `secrets.CLOUDFLARE_API_TOKEN` | yes | Present in HEAD and in the commits that contain this workflow. |
| `.github/workflows/fwi-open-data.yml` | 44 | `secrets.CDSAPI_KEY` | yes | Present in HEAD. Introduced with the FWI workflow (`59ad9dc` / `433c083` touch the name). |

`CLOUDFLARE_ACCOUNT_ID` in `backfill.yml:28`, `deploy.yml:26`, and `sentinel-mosaic.yml:25` is a quoted 32-character hex resource id. It is an account identifier, not an API token. It is live in HEAD. The id is not copied here.

### Example files

| Commit | File | Line | Type | Live in HEAD |
| --- | --- | --- | --- | --- |
| `7164118c7d83c4cae91a3c451a2b922825ecb1d8` | `pipeline/.dev.vars.example` | 4 | `FIRMS_MAP_KEY=` empty | yes, the empty assignment is still line 4 |
| `81ca83e64e37fa52181bf76041ffad19f705d704` | `pipeline/.dev.vars.example` | 4 and 10 | `FIRMS_MAP_KEY=` and `EARTHDATA_TOKEN=` empty | yes |
| `aad6457eae7b5d3ae05dd192f23a2d38e4263003` | `web/.env.example` | 1 | `VITE_SATELLITE_TILES` set to a `/tiles/.../{z}/{x}/{y}` path template | no, that assignment is gone |
| `aad6457eae7b5d3ae05dd192f23a2d38e4263003` | `web/.env.example` | 2 | `VITE_SENTINEL_YEAR` set to a four-digit year | no |
| `3a601e3b672c12f6e2d1ea1e0e09b0e1a91549bd` and every descendant through `0e2484b86bc9e024d7d9c295708da4f62ee59aff` | `web/.env.example` | 1–6 | comments only, including commented path templates | yes, the file is still comments only |

Descendants of `aad6457eae` that still contain the comment-only `web/.env.example` include `3a601e3b672c12f6e2d1ea1e0e09b0e1a91549bd`, `bb804b4f73b392170c3f845bdae6d5589bfe346e`, `0f1f3378231a3168bcd2a9ca3a46d478fec5cd29`, `9cfb63a93efccf9ae58c4328e09ec1185f05bb74`, `9178c1b25f59a32636b526655854c4009a49155c`, `8e44f3553f5bbf8614542c9eb7832b83d55a219d`, `f005496ea8afa23590ba3e1fe6d6e39d94674c29`, `fbb931c99cdb362860344fe525ecc2393d745551`, `f4d65d198c9aaf9b72b601113212bfbc308aea0b`, `f4f1b70d09f937daa7462d1a90b865c0e0825e25`, `8406565c744dcde061b4c8e4687d139e1a557050`, `200864ab7ea372dbd82cfb11bb195d3227a89a16`, and HEAD `0e2484b86bc9e024d7d9c295708da4f62ee59aff`.

No commit adds `.env`, `.env.local`, `.dev.vars`, a `.pem`, or `credentials.json`.

### Placeholders and empty shell examples

| Commit span | File | Line | Type | Live in HEAD |
| --- | --- | --- | --- | --- |
| `81ca83e64e37fa52181bf76041ffad19f705d704` through HEAD (44 commits on the branch history, plus the 12 SHAs below) | `pipeline/src/firms/archive.ts` | 10 | Comment showing `Authorization: Bearer` with an angle-bracket placeholder whose body is letters and underscores | yes |
| README revisions, including HEAD | `pipeline/README.md` | 52 | `export EARTHDATA_TOKEN=` followed by a shell comment. The assigned value is empty. Line 50 in some older revisions is the same example. | yes |
| Reflog-only commits listed below | `docs/runbook.md` | 18 and 19 | `export FIRMS_MAP_KEY=` and `export EARTHDATA_TOKEN=` followed by comments | no |
| Reflog-only commits listed below | `pipeline/scripts/backfill-area.ts` | 10 and 11 | Comment lines that mention those two names | no. The script is not in HEAD. |

### Names in prose and code

`MAP_KEY`, `EARTHDATA`, `CLOUDFLARE_API_TOKEN`, `.dev.vars`, and `.env` also appear as names in docs, tests, and source, with no assigned secret. At HEAD that includes `pipeline/README.md`, `docs/deploy.md`, `docs/runbook.md`, `docs/architecture.md`, `docs/LICENSES.md`, `pipeline/src/worker.ts`, `pipeline/src/firms/catalog.ts`, `pipeline/src/config.ts`, `pipeline/src/log.ts`, `pipeline/wrangler.jsonc`, `basemap/build_sentinel_mosaic.py`, and `prototypes/engine-spike/`. `prototypes/engine-spike/public/data/firms-vietnam.json` (blob `e25e4770c707`, also historically at `public/data/firms-vietnam.json`) contains the letters `MAP_KEY` once inside a sentence. That file has no token of 24 or more characters.

`SPIKE.md` at the old repo root mentions `MAP_KEY` and is not in HEAD. `prototypes/engine-spike/SPIKE.md` is the copy that is in HEAD.

## Commits GitHub still serves that are not on a branch tip

These 12 commits are in the local reflog and are not reachable from any branch tip. The GitHub commits API still returns HTTP 200 for `7d7926edf6453ac53f74efe35f4c3db7238661ce`, `cfae0431406c654a3daeec4ae7e9e004497ad03a`, `55148a54ce232839eba857ad5385ea210194713b`, and `d838c8815b52fa7796eca4c3456223bd804bb045`. The same walk found no credential value in any of the 12:

- `50dc24a6f4259d6f21f714a1771931301ea554da`
- `55148a54ce232839eba857ad5385ea210194713b`
- `5c3456a18b6271b50b0fd766d4e09b1b8fb3a8dd`
- `664fc08f6e26509939125d031665bd97db2cb830`
- `7d7926edf6453ac53f74efe35f4c3db7238661ce`
- `a1a2f2a652dd62949a0568e3556a99d6761f9dcb`
- `af3d2a6b165b22ce191e62e95397af5a25486fef`
- `ca5c59b311f9120372f71c11888c394245bc54fb`
- `cce26f8fc385b7c7f9d050427a1df7219b928f0b`
- `cfae0431406c654a3daeec4ae7e9e004497ad03a`
- `d838c8815b52fa7796eca4c3456223bd804bb045`
- `df5b50ff0e513f188fc6d23b763c158452a4cf04`

They are previous PR heads from the 2026-10-18 rebases. Making the repository public can leave them fetchable by SHA until GitHub garbage-collects them.

## What a history rewrite would need

Do not rewrite for this scan. There is no leaked value to remove, and no rotation is indicated by anything stored in git. The Actions secrets (`CLOUDFLARE_API_TOKEN`, `FIRMS_MAP_KEY`, `EARTHDATA_TOKEN`, `CDSAPI_KEY`) live in GitHub's secret store, not in a commit.

If a later scan finds a value, or if those 12 SHAs must disappear before the repo is public, a rewrite has to do all of the following. This document does not perform any of it.

1. Rotate the affected credential first. A force-push does not invalidate a token that was already copied, and it does not clear GitHub's cache of the old object.
2. Mirror-clone the repo and rewrite with `git filter-repo` (a path drop or a replace-text of the exact value). Every branch tip above has to be rewritten, not only `main`. There are no tags to move.
3. Force-push each rewritten branch. Open pull requests that point at the old tips have to be retargeted. Anyone with a clone has to re-clone. Forks keep the old objects until those forks are deleted or rewritten.
4. A force-push of the branch tips does not delete the 12 SHAs listed above. GitHub will keep serving them until garbage collection. Purging them takes a GitHub Support request to remove cached views and unreferenced objects, or deleting the repository and pushing a fresh history.
5. Expire GitHub Actions caches and artifacts. Workflow logs were not part of this git scan. If a log ever printed a token, the log has to be deleted separately.
6. After the purge, re-run this scan against the new history, including `git rev-list --all --reflog` and a fetch of every SHA the commits API still returns.

`prototypes/` was not removed. It is in history on `origin/proto/look`, `origin/fix/engine-spike`, and `main`, and this scan did not find a credential in it.
