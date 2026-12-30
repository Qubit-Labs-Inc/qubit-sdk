import test from "node:test"
import assert from "node:assert/strict"
import { signTransfer, transferSigningBytes } from "@qubit-labs/sdk"

const tx = {
  chainId: "ab".repeat(32), publicKey: new Uint8Array(1952), recipient: "cd".repeat(32),
  nonce: 1n, amount: 5n, feeCap: 10n, tip: 0n
}

test("the network is signed but omitted from the submitted bytes", async () => {
  const message = transferSigningBytes(tx)
  assert.notDeepEqual(message, transferSigningBytes({...tx, chainId: "00".repeat(32)}))
  const signed = await signTransfer(tx, async input => {
    assert.deepEqual(input, message)
    input.fill(0)
    return new Uint8Array(3309).fill(42)
  })
  assert.deepEqual(signed.slice(0, -3309), message.slice(43))
  assert.equal(signed.at(-1), 42)
})

test("invalid fields are rejected before a wallet is asked to sign", async () => {
  let calls = 0
  for (const change of [{recipient:"abc"}, {chainId:""}, {publicKey:new Uint8Array(32)},
    {nonce:1n << 64n}, {amount:0n}, {amount:1n << 128n}, {feeCap:-1n}, {tip:1},
    {assetId:1.1}, {assetId:2 ** 32}, {assetId:-1}]) {
    await assert.rejects(signTransfer({...tx, ...change}, () => { calls++ }))
  }
  assert.equal(calls, 0)
  await assert.rejects(signTransfer(tx, () => new Uint8Array(64)), TypeError)
})
