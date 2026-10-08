# Figures in R2

Every figure the database references is copied, byte for byte, from Cloudinary into the R2 bucket `quizspace-images`
(public at `https://img.unknowniitians.com`, CORS `GET/HEAD *`). The database is untouched: a figure still stores its cloud,
version, public_id and format, and `src/lib/cloudinary.ts` builds the address from them.

    R2 key = <cloud>/v<version>/<public_id>.<format>      e.g. e1khw0hs/v1790261810/qp/ds/…/sheet-1.png

- `NEXT_PUBLIC_IMAGE_HOST=https://img.unknowniitians.com` (build time) switches the site to R2 for the copied clouds
  (`MIRRORED_CLOUDS` in `src/lib/cloudinary.ts`: `e1khw0hs`, `f98fwprh`). Empty = everything from Cloudinary, as before.
- A figure that fails to load from R2 is shown from Cloudinary instead. `NEXT_PUBLIC_IMAGE_FALLBACK=off` turns that off.
- Roll back: remove `NEXT_PUBLIC_IMAGE_HOST` from `/srv/quizspace/shared/.env.local` and deploy, or `deploy/vps/deploy.sh rollback`.
- A figure from a cloud not in `MIRRORED_CLOUDS`, or uploaded later to Cloudinary only, is NOT in R2: copy it before relying on R2.

## Copying and checking (needs an R2 API key limited to the bucket: `.r2-credentials` with R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY, and `account.id`)

1. `refs.json`: the distinct figures in `questions.body` and `question_options.content` (cloud, version, public_id, format).
2. `python3 copy_to_r2.py` copies each one: validates the download (status, size, image signature), records its SHA-256 in
   `manifest.jsonl`, never overwrites a different file, safe to re-run.
3. `python3 audit.py` re-downloads every figure from the PUBLIC address and compares length and SHA-256 with the manifest, and
   re-checks a random sample against Cloudinary. It must say "ALL IDENTICAL" before the switch is on.

Done 2026-10-08: 15,554 figures (1,759 from `e1khw0hs`, 13,795 from `f98fwprh`), audit clean.
