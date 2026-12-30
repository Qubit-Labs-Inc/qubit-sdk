import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { signTransfer } from "@qubit-labs/sdk"

import { walletAddress, prepareTransfer } from "@qubit-labs/sdk/node"

const fixture = new Uint8Array(readFileSync(process.argv[2]))
let offset = 0
function take(size) {
  const part = fixture.slice(offset, offset + size)
  offset += size
  assert.equal(part.length, size)
  return part
}

for (const assetId of [undefined, 257]) {
  const length = assetId === undefined ? 2041 : 2045
  const message = take(11 + 32 + length)
  const wire = take(length + 3309)
  const sender = Buffer.from(take(32)).toString("hex")
  const hash = Buffer.from(take(32)).toString("hex")
  const payment = {
    publicKey: wire.slice(0, 1952), chainId: "11".repeat(32), recipient: "22".repeat(32),
    amount: (1n << 100n) + 31n, nonce: assetId === undefined ? (1n << 64n) - 4n : 12n,
    feeCap: (1n << 80n) + 7n, tip: 9n, assetId
  }
  const sign = bytes => {
    assert.deepEqual(bytes, message)
    return wire.slice(length)
  }
  assert.deepEqual(await signTransfer(payment, sign), wire)
  assert.equal(walletAddress(payment.publicKey), sender)
  if (assetId !== undefined) {
    const reader = {
      getStatus: async () => ({chainId:payment.chainId, height:1, blockHash:"ab".repeat(32),
        baseFee:1n, protocolVersion:6}),
      getAccount: async address => {
        assert.equal(address, sender)
        return {nonce:12}
      }
    }
    const prepared = await prepareTransfer(reader, {publicKey:payment.publicKey, sign}, payment)
    assert.equal(prepared.receipt.hash, hash)
  }
}
assert.equal(offset, fixture.length)
console.log("Native and asset transfer encoding matches Rust")
