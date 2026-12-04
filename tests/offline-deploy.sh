#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Exercise the installer with a dependency-free app and the test machine's Linux runtime.
set -euo pipefail
installer=$(realpath "$(dirname "$0")/../tools/offline/deploy.sh")
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p app runtime/bin cache kit
ln -s "$(command -v node)" runtime/bin/node
ln -s "$(command -v npm)" runtime/bin/npm
echo '{"name":"offline-fixture","version":"1.0.0","scripts":{"check":"mkdir -p packages/data/dist && touch packages/data/dist/index.js"}}' > app/package.json
(cd app && npm install --package-lock-only --offline --ignore-scripts --no-audit --no-fund)
tar -czf kit/source.tar.gz -C app .
tar -czf kit/npm-cache.tar.gz -C cache .
cp "$installer" kit/deploy.sh
commit=$(printf '%040d' 1)
printf '%s\n' "$commit" | tee kit/COMMIT > kit/DEPLOY_COMMIT

install_runtime() {
  printf '%s\n' "$1" > runtime/build
  tar -czf kit/node.tar.gz -C runtime .
  (cd kit && sha256sum COMMIT DEPLOY_COMMIT source.tar.gz npm-cache.tar.gz node.tar.gz deploy.sh > SHA256SUMS)
  hash=$(sha256sum kit/SHA256SUMS | cut -d' ' -f1)
  bash "$installer" install kit "$hash" site
}
install_runtime original
[[ $(readlink site/current) == "releases/$commit" ]]
install_runtime rebuilt
rebuilt="$commit-$hash"
[[ $(readlink site/current) == "releases/$rebuilt" && $(cat site/current/node/build) == rebuilt ]]
bash "$installer" install kit "$hash" site
[[ $(find site/releases -mindepth 1 -maxdepth 1 -type d | wc -l) == 2 ]]
bash "$installer" activate site "$commit"
[[ $(cat site/current/node/build) == original ]]
bash "$installer" activate site "$rebuilt"
[[ $(cat site/current/node/build) == rebuilt ]]

# A registered service group can run a verified kit installed with a private umask.
group=$(id -gn)
service=new-parent/service
(umask 077; bash "$installer" install kit "$hash" "$service" "$group")
for directory in new-parent "$service" "$service/releases" "$service/current" "$service/current/app"; do
  [[ $(stat -Lc '%a:%G' "$directory") == "750:$group" ]]
done
[[ $(stat -Lc '%a:%G' "$service/current/app/packages/data/dist/index.js") == "640:$group" ]]

# The same verified release can be granted group access without rebuilding or duplicating it.
parents=$(stat -Lc '%a:%u:%g' site site/releases)
bash "$installer" install kit "$hash" site "$group"
[[ $(stat -Lc '%a:%u:%g' site site/releases) == "$parents" ]]
[[ $(readlink site/current) == "releases/$rebuilt" && $(stat -Lc '%a:%G' site/current) == "750:$group" ]]
[[ $(find site/releases -mindepth 1 -maxdepth 1 -type d | wc -l) == 2 ]]
