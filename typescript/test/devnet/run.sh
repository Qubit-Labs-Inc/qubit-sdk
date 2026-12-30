#!/usr/bin/env bash
set -euo pipefail
root=$(mktemp -d)
pids=()
cleanup() {
  local status=$?
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  wait || true
  if ((status)); then tail -n 12 "$root"/*.log; fi
  rm -rf -- "$root"
}
trap cleanup EXIT
for id in 0 1 2 3; do
  peers=()
  for other in 0 1 2 3; do
    if ((id != other)); then peers+=("$other@127.0.0.1:$((19400+other))"); fi
  done
  RUST_LOG=info "$1/qubit-node" --dev-keys --id "$id" --staking-from 1 --epoch-blocks 1000 \
    --data-dir "$root/node-$id" --listen "127.0.0.1:$((19400+id))" \
    --bootstrap-peers "$(IFS=,; echo "${peers[*]}")" >"$root/$id.log" 2>&1 &
  pids+=("$!")
done
timeout 150s node test/devnet/lifecycle.mjs "$1/examples/sdk_signer"
