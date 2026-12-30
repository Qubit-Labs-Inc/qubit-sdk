# Qubit SDK

Developer libraries for the [Qubit blockchain](https://github.com/Qubit-Labs-Inc/qubit-chain).
The SDK includes a read-only TypeScript client for the [node JSON API](https://github.com/Qubit-Labs-Inc/qubit-chain/blob/main/docs/API.md).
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

The callback signs the exact bytes from `transferSigningBytes(tx)` and returns a 3309-byte signature. The SDK checks the signature length only. This offline function does not verify ownership, check spendability, store keys or submit transactions. The returned Uint8Array is the signed transaction without transport framing.

The interoperability workflow compares signing bytes and complete signed transactions with Rust fixtures generated from the pinned Qubit v0.3.0 source. The fixture's public test seed must never hold funds.

## Node.js wallet and submission

Import `@qubit-labs/sdk/node` in a Node.js process beside a trusted Qubit node. The browser entry point has no TCP or Node.js imports. The caller supplies an unlocked wallet adapter, never a seed. The website's faucet claim alone cannot sign transfers.

```ts
import { QubitClient, parseQbt } from "@qubit-labs/sdk"
import { prepareTransfer, waitForConfirmation, type Wallet } from "@qubit-labs/sdk/node"

async function prepare(wallet: Wallet, chainId: string, recipient: string, feeCap: bigint) {
  const client = new QubitClient()
  const payment = await prepareTransfer(client, wallet, {
    chainId, recipient, amount: parseQbt("1"), tip: 0n, feeCap
  })
  // Save payment.receipt before submission so a lost reply is recoverable.
  return payment
}
```

1. Pin the expected chain ID independently. Pass a 1952-byte public key and a `sign(message, review)` method. The wallet must review the sender, recipient, amount, optional asset ID, fees, nonce and chain before signing the supplied bytes with ML-DSA-65. Prepare one payment per account at a time. The SDK reads the current nonce and does not reserve it.
2. Persist the JSON-safe `payment.receipt`. When ready, call `await payment.submit()`. The SDK checks chain ID, asset activation and base fee using the local binary RPC at 127.0.0.1:10400. Override the port or per-request timeout with `{ port, timeoutMs }`. The default timeout is ten seconds. Acknowledgement means the node accepted or already knew the transaction.
3. Call `await waitForConfirmation(client, payment.receipt)` using a client connected to the same node. The SDK scans full finalized blocks from the saved anchor and returns the matching hash, height and block hash. Defaults are 30 polls, 2000 ms between polls and at most 100 blocks. Pass `{ polls, intervalMs, maxBlocks, signal }` to adjust. Cancellation is checked between requests.

The node validates signatures and balances. A `QubitRejectedError` carries an explicit node refusal. A lost reply leaves the outcome unknown. Check the saved receipt before considering a retry. A polling limit, missing history or network error cannot establish failure. The SDK never resubmits automatically. Use a trusted node because the SDK does not verify consensus proofs.

## Staking

Use a separate `StakingWallet` with a 1952-byte ML-DSA-65 public key and a
`signStake(message, review)` callback. The SDK never falls back to the payment
signer. Before approving, verify the chain ID, sender, nonce, fees and action.
The bond key must be the **public** ML-KEM-768 key of the intended validator.

```ts
import { QubitClient } from "@qubit-labs/sdk"
import { prepareStake, type StakingWallet } from "@qubit-labs/sdk/node"

async function prepareBond(wallet: StakingWallet, chainId: string,
  kemKey: Uint8Array, amount: bigint, feeCap: bigint) {
  const client = new QubitClient()
  return prepareStake(client, wallet, {
    chainId, feeCap, tip: 0n,
    action: { kind: "bond", kemKey, amount }
  })
}
```

| Action | Inputs | Effect |
| --- | --- | --- |
| `bond` | Positive amount in quarks and 1184-byte public KEM key | Bond or increase stake. Check the current minimum for a new validator. |
| `unbond` | Positive amount in quarks | Begin a delayed withdrawal. A finalized request does not make the funds immediately spendable. |
| `unjail` | No additional inputs | Request reinstatement when eligible. |

All three use protocol v2 or later and the same saved receipt, explicit
submission and confirmation steps as transfers. The node decides eligibility.
Use `getValidators()` to inspect status, bonded stake and pending withdrawals.
Offline wallets can use `stakeSigningBytes` and `signStake` from the base package.

## Isolated lifecycle tests

The [devnet workflow](.github/workflows/devnet.yml) builds the pinned Rust node
and starts four validators on loopback with temporary data directories. It
uses public dev genesis funds and an ephemeral wallet. Never reuse these keys.
The test checks rejection, funding, return payment, receipt recovery, account
balances, fees, nonces, pending stake and a partial unbond. It stops before
epoch activation or withdrawal release. The [Rust fixtures](.github/workflows/interop.yml)
also check signed unjail bytes without inducing a validator outage.
