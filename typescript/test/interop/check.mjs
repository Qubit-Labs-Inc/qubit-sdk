import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { signTransfer } from "@qubit-labs/sdk"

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
  const actual = await signTransfer({
    publicKey: wire.slice(0, 1952), chainId: "11".repeat(32), recipient: "22".repeat(32),
    amount: (1n << 100n) + 31n, nonce: (1n << 64n) - 4n,
    feeCap: (1n << 80n) + 7n, tip: 9n, assetId
  }, bytes => {
    assert.deepEqual(bytes, message)
    return wire.slice(length)
  })
  assert.deepEqual(actual, wire)
}
assert.equal(offset, fixture.length)
console.log("Native and asset transfer encoding matches Rust")
