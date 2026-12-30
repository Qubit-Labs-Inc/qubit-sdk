# Qubit SDK

Developer libraries for the [Qubit blockchain](https://github.com/Qubit-Labs-Inc/qubit-chain).
Phase 1 provides a read-only TypeScript client for the [node JSON API](https://github.com/Qubit-Labs-Inc/qubit-chain/blob/main/docs/API.md).
It ships ESM JavaScript and TypeScript declarations with no runtime dependencies.

## Try it locally

With Node.js 22 or 24, run the following from this repository.

```sh
cd typescript
npm ci
npm test
node examples/status.mjs
```

The example expects a node at http://127.0.0.1:12400. Pass a different base URL as the first argument.
The package name is provisional. Publication to npm is disabled.

```ts
import { QubitClient, formatQbt, parseQbt } from "@qubit-labs/sdk"

const client = new QubitClient()
const status = await client.getStatus()
console.log(status.chainId, status.height, formatQbt(status.baseFee))
const blocks = await client.getBlocks({ limit: 5 })
console.log(blocks.map(block => block.hash))
console.log(parseQbt("0.000000000000000001")) // 1n
```

## Client behavior

- Pass the node base URL without `/v1`. The optional second argument accepts `timeoutMs` (default 10000) and a custom `fetch`.
- `getAccount(address)` accepts 64 hex characters. Native balances use bigint quarks. Asset balances and pool shares are undefined before activation. Asset amounts use their own base units.
- `getBlock(height)` and `getBlocks({ limit, before })` return finalized blocks. The cursor is exclusive and the limit is 1–50. Older timestamps and proposers can be null. Transaction-specific fields remain in `raw`.
- `getValidators()` returns validator records. Use stable IDs or addresses across epochs.
- `getPool()` returns reserves and total shares. A pre-activation node can return HTTP 404.
- `getUpgrades()` returns readiness information with proposal details in the original wire format.
- HTTP failures raise `QubitHttpError` with a numeric status. The client rejects unsafe numeric integers. Raw JSON amount strings remain strings.
- Check the chain ID before reusing cached data after a testnet reset.

Tests use simulated responses and run without a node. Signing, key management and transaction submission are outside this phase.
