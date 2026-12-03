#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Build a transfer kit from tracked sources and a dedicated, empty npm cache.
set -euo pipefail
if [[ $# != 3 ]]; then echo 'usage: bash prepare.sh GIT_REF LINUX_NODE_DISTRIBUTION NEW_KIT_DIR' >&2; exit 2; fi
revision=$(git rev-parse --verify --end-of-options "$1^{commit}")
runtime=$(realpath "$2")
kit=$(realpath -m "$3")
[[ ! -e "$kit" && ! -L "$kit" && -x "$runtime/bin/node" && -x "$runtime/bin/npm" && -f "$runtime/LICENSE" ]]
export PATH="$runtime/bin:$PATH"
node -e 'if (process.platform !== "linux" || process.versions.node.split(".")[0] < 22) process.exit(1)'
stage=$(mktemp -d "$(dirname "$kit")/.prepare.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/source" "$stage/kit"
git archive --format=tar.gz --output="$stage/kit/source.tar.gz" "$revision"
tar -xzf "$stage/kit/source.tar.gz" -C "$stage/source"
(
  cd "$stage/source"
  npm ci --ignore-scripts --no-audit --no-fund --cache "$stage/cache" --userconfig /dev/null
)
tar -czf "$stage/kit/npm-cache.tar.gz" -C "$stage/cache" _cacache
tar -czf "$stage/kit/node.tar.gz" -C "$runtime" .
printf '%s\n' "$revision" > "$stage/kit/COMMIT"
# The release manager is versioned separately so it can also install an older app revision.
tools_root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
git -C "$tools_root" rev-parse HEAD > "$stage/kit/DEPLOY_COMMIT"
git -C "$tools_root" show HEAD:tools/offline/deploy.sh > "$stage/kit/deploy.sh"
(
  cd "$stage/kit"
  sha256sum COMMIT DEPLOY_COMMIT source.tar.gz npm-cache.tar.gz node.tar.gz deploy.sh > SHA256SUMS
)
# Publish only complete kits. The requested output directory must be new.
mv -T "$stage/kit" "$kit"
sha256sum "$kit/SHA256SUMS"
