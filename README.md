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

Tests use simulated responses and run without a node. To check the public testnet, run `node examples/testnet.mjs` from the typescript directory after building. This sends read-only requests to the community indexer. You can pass a different Qubit testnet base URL. A pool 404 is expected before protocol v7.

Use `getBlockSummaries()` for compact indexer pages or node lists. It returns height, hash, signature count and transaction count. Use `getBlock(height)` for the full record. A missing timestamp is returned as null. Indexers may omit `softwareVersion`.

## Offline transfers

Supply the sender's 1952-byte public key and a trusted ML-DSA-65 signer. Check the network ID independently and review the recipient, amount, nonce and fees before approving. Amounts, nonce, fee cap and tip are unsigned bigint values. Include a numeric `assetId` only for an activated asset transfer.

```ts
import { signTransfer, parseQbt, type TransferSigner } from "@qubit-labs/sdk"

async function buildPayment(publicKey: Uint8Array, recipient: string, chainId: string,
  nonce: bigint, feeCap: bigint, sign: TransferSigner) {
  return signTransfer({
    publicKey, recipient, chainId, nonce, feeCap, tip: 0n, amount: parseQbt("1.25")
  }, sign)
}
```

The callback signs the exact bytes from `transferSigningBytes(tx)` and returns a 3309-byte signature. The SDK checks the signature length only. It does not verify ownership, check spendability, store keys or submit transactions. The returned Uint8Array is the signed transaction without transport framing.

The interoperability workflow compares signing bytes and complete signed transactions with Rust fixtures generated from the pinned Qubit v0.3.0 source. The fixture's public test seed must never hold funds.
