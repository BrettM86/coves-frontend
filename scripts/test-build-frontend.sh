#!/usr/bin/env bash
set -euo pipefail

# Never contact a daemon, even if a child shell drops the Docker stub.
unset DOCKER_CONTEXT
export DOCKER_HOST=unix:///nonexistent/coves-build-test.sock
VERSION=stale docker compose --env-file /dev/null -f docker-compose.prod.yml config --no-env-resolution --format json |
    jq -e '.services.frontend | .image == "coves/frontend:stale" and .pull_policy == "never" and (has("build") | not)'

repo=$(mktemp -d)
trap 'rm -rf "$repo"' EXIT
local_vars=$(git rev-parse --local-env-vars)
while read -r name; do unset "$name"; done <<< "$local_vars"
git clone -q --shared --no-tags . "$repo"
cp scripts/deploy.sh "$repo/scripts/"
cd "$repo"
expected_revision=$(git rev-parse HEAD)
expected_tag=$(git rev-parse --short HEAD)
export expected_revision expected_tag
export VERSION=stale
printf 'ORIGIN=https://example.invalid\nPUBLIC_INSTANCE_URL=test\nADDRESS_HEADER=test\n' > .env.prod
echo dirty > Dockerfile
git add Dockerfile
touch stray

docker() {
    echo "$*" >> calls
    case "$1" in
        build)
            test "$*" = "build --load --target node --label org.opencontainers.image.revision=$expected_revision -t coves/frontend:$expected_tag ${!#}"
            git show HEAD:Dockerfile | cmp - "${!#}/Dockerfile"
            test ! -e "${!#}/stray" && test ! -e "${!#}/.env.prod" || exit 1
            test "${FAIL_BUILD:-0}" = 0 ;;
        inspect)
            if [[ $* == *Health* ]]; then echo healthy; else echo "coves/frontend:$VERSION"; fi ;;
        ps) echo coves-prod-frontend ;;
    esac
}
curl() { echo "Content-Security-Policy: script-src 'nonce-test'"; }
export -f docker curl
if FAIL_BUILD=1 bash scripts/deploy.sh; then exit 1; fi
test ! -e .env
! grep -q ' up ' calls || exit 1
bash scripts/deploy.sh
grep -qx "VERSION=$expected_tag" .env
test "$(grep -c '^build ' calls)" = 2
