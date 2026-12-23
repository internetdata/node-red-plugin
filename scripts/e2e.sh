#!/bin/bash
# The package as a user installs it, in Node-RED's own images, each beside the other: npm pack, npm install into /data,
# the example flows and a few of our own, against a stand-in for the API.
#   bash scripts/e2e.sh [<node-red tag>...]
# With KEEP=1 the last one stays up and prints its address, to look at the editor.
set -euo pipefail

node="${NODE_IMAGE:-node:24-slim}"
tags=("$@")
[ "${#tags[@]}" -gt 0 ] || tags=(5.0.12 4.1.19-22)

here="$(cd "$(dirname "$0")/.." && pwd)"
examples=("$here"/examples/*.json)
examples=("${examples[@]##*/}")
examples=("${examples[@]%.json}")
network="internetdata-node-red-$$"
work="$(mktemp -d)"
clean() {
    docker ps -aq --filter "network=$network" | xargs -r docker rm -f > /dev/null
    docker network rm "$network" > /dev/null
    docker run --rm -v "$work:/w" "$node" sh -c 'rm -rf /w/*' > /dev/null 2>&1 || true
    rm -rf "$work"
}
[ "${KEEP:-}" = 1 ] || trap clean EXIT
docker network create "$network" > /dev/null
mkdir "$work/pack"
docker run --rm -v "$here:/src:ro" -v "$work/pack:/pack" -w /src "$node" npm pack --silent --pack-destination /pack > /dev/null

run() {
    local tag="$1" host="nr-${1//./-}" data="$work/$1"
    mkdir "$data"
    cp "$work"/pack/*.tgz "$data/package.tgz"
    cat > "$data/settings.js" <<'JS'
module.exports = { flowFile: 'flows.json', credentialSecret: false, uiPort: 1880, httpServerOptions: { 'trust proxy': 'loopback, uniquelocal' }, logging: { console: { level: 'info' } } };
JS
    echo '{"name":"flows","private":true}' > "$data/package.json"
    docker run --rm --detach --network "$network" --network-alias "api-$host" \
        -v "$here/scripts/stand-in.mjs:/stand-in.mjs:ro" "$node" node /stand-in.mjs > /dev/null
    # As whoever runs this, so that the next line may open them to Node-RED's own user.
    docker run --rm --user "$(id -u):$(id -g)" -v "$here:/src:ro" -v "$data:/data" "$node" \
        node /src/scripts/flows.mjs /src/examples /data "http://api-$host:9001"
    chmod -R a+rwX "$data"
    docker run --rm -v "$data:/data" -w /data --entrypoint npm "nodered/node-red:$tag" \
        install --no-audit --no-fund --ignore-scripts /data/package.tgz > "$data/npm.log" 2>&1 || { cat "$data/npm.log"; return 1; }
    docker run --rm --detach --name "$network-$host" --network "$network" --network-alias "$host" -e TEST_KEY=free -v "$data:/data" \
        "nodered/node-red:$tag" > /dev/null
    docker run --rm --network "$network" -v "$here:/src:ro" "$node" node /src/scripts/visit.mjs "$host" "${examples[@]}" ||
        { docker logs "$network-$host" 2>&1 | tail -30; return 1; }
}

runs=()
for tag in "${tags[@]}" ; do
    run "$tag" > "$work/$tag.log" 2>&1 &
    runs+=($!)
done
failed=0
for i in "${!tags[@]}" ; do
    if wait "${runs[$i]}"; then
        echo "ok: Node-RED ${tags[$i]} runs the nodes ($(tail -1 "$work/${tags[$i]}.log"))"
        continue
    fi
    failed=1
    { echo "Node-RED ${tags[$i]}:"; cat "$work/${tags[$i]}.log"; } >&2
done
[ "${KEEP:-}" != 1 ] || echo "up: docker network $network, http://nr-${tags[-1]//./-}:1880, files in $work"
exit "$failed"
