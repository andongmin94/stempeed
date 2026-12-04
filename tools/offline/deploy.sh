#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Trusted operator tool for Linux. Releases are immutable siblings of the current symlink.
set -euo pipefail
usage() { echo 'usage: bash deploy.sh install KIT EXPECTED_MANIFEST_SHA256 PREFIX | activate PREFIX RELEASE_ID' >&2; exit 2; }
command=${1:-}
case "$command" in
  install)
    [[ $# == 4 && $3 =~ ^[a-f0-9]{64}$ ]] || usage
    kit=$(realpath "$2")
    fingerprint=$3
    prefix=$(realpath -m "$4")
    ;;
  activate)
    [[ $# == 3 ]] || usage
    prefix=$(realpath "$2")
    release_id=$3
    [[ $release_id =~ ^[a-f0-9]{40}(-[a-f0-9]{64})?$ ]] || usage
    ;;
  *) usage ;;
esac
[[ $prefix != / ]] || usage
mkdir -p "$prefix/releases"
exec 9>"$prefix/.install.lock"
flock -x 9
stage=$(mktemp -d "$prefix/.install.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
if [[ $command == install ]]; then
  mkdir "$stage/transfer"
  cp -- "$kit"/{SHA256SUMS,COMMIT,DEPLOY_COMMIT,node.tar.gz,source.tar.gz,npm-cache.tar.gz,deploy.sh} "$stage/transfer/"
  kit="$stage/transfer"
  (cd "$kit" && printf '%s  SHA256SUMS\n' "$fingerprint" | sha256sum -c - && sha256sum -c SHA256SUMS)
  revision=$(cat "$kit/COMMIT")
  [[ $revision =~ ^[a-f0-9]{40}$ ]] || usage
  release_id=$revision
  # Preserve the original kit's commit ID, including installations made by older installers.
  if [[ -d "$prefix/releases/$revision" ]]; then
    installed=$(cat "$prefix/releases/$revision/manifest.sha256")
    if [[ $installed != "$fingerprint" ]]; then release_id="$revision-$fingerprint"; fi
  fi
fi
release="$prefix/releases/$release_id"
if [[ $command == install && ! -d "$release" ]]; then
  mkdir "$stage/app" "$stage/node" "$stage/cache"
  tar -xzf "$kit/source.tar.gz" -C "$stage/app"
  tar -xzf "$kit/node.tar.gz" -C "$stage/node"
  tar -xzf "$kit/npm-cache.tar.gz" -C "$stage/cache"
  export PATH="$stage/node/bin:$PATH"
  (
    cd "$stage/app"
    npm ci --offline --ignore-scripts --no-audit --no-fund --cache "$stage/cache" --userconfig /dev/null
    npm run check
  )
  rm -rf -- "$stage/cache" "$stage/transfer"
  printf '%s\n' "$fingerprint" > "$stage/manifest.sha256"
  mv -T "$stage" "$release"
  stage=$(mktemp -d "$prefix/.activate.XXXXXXXX")
fi
[[ -f "$release/manifest.sha256" && -x "$release/node/bin/node" && -f "$release/app/packages/data/dist/index.js" ]]
if [[ $command == install ]]; then [[ $(cat "$release/manifest.sha256") == "$fingerprint" ]]; fi
ln -s "releases/$release_id" "$stage/current"
mv -Tf "$stage/current" "$prefix/current"
printf 'Active release: %s\n' "$release_id"
