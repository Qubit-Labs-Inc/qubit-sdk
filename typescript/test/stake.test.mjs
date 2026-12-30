import assert from "node:assert/strict"
import test from "node:test"
import { QubitHttpError, stakeSigningBytes } from "@qubit-labs/sdk"
import { prepareStake, waitForConfirmation } from "@qubit-labs/sdk/node"

const chainId = "ab".repeat(32)
const blockHash = "01".repeat(32)
const status = {chainId, blockHash, height:5, protocolVersion:2, baseFee:5n}
const client = {getStatus:async () => status, getAccount:async () => ({nonce:7})}
const publicKey = new Uint8Array(1952)
const options = {chainId, tip:0n, feeCap:10n}

test("bond review and wire use the original KEM key and amount", async () => {
  const action = {kind:"bond", kemKey:new Uint8Array(1184).fill(3), amount:55n}
  const expected = stakeSigningBytes({...options, action, nonce:7n, publicKey})
  let calls = 0
  const payment = prepareStake(client, {publicKey, signStake(message, review) {
    calls++
    assert.equal(review.action.amount, 55n)
    assert.equal(review.action.kemKey[0], 3)
    assert.equal(review.nonce, 7n)
    assert.deepEqual(message, expected)
    return new Uint8Array(3309)
  }}, {...options, action})
  action.amount = 99n
  action.kemKey.fill(0)
  assert.equal((await payment).receipt.startHeight, 6)
  assert.equal(calls, 1)
})

test("bad staking inputs and pre-v2 networks never reach the signer", async () => {
  let calls = 0
  const wallet = {publicKey, signStake() { calls++ }}
  for (const action of [{kind:"bond", kemKey:new Uint8Array(32), amount:1n},
    {kind:"unbond", amount:0n}, {kind:"unbond", amount:-1n},
    {kind:"unbond", amount:1n << 128n}, {kind:"other", amount:1n}]) {
    await assert.rejects(prepareStake(client, wallet, {...options, action}))
  }
  const old = {...client,getStatus:async () => ({...status, protocolVersion:1})}
  await assert.rejects(prepareStake(old, wallet, {...options, action:{kind:"unjail"}}), /v2/)
  await assert.rejects(prepareStake(client, {publicKey,sign(){calls++}}, {...options, action:{kind:"unjail"}}))
  assert.equal(calls, 0)
})

test("a lagging tip is reread without skipping height or masking older gaps", async () => {
  const receipt = {chainId,hash:"ff".repeat(32),startHeight:5,parentHash:"02".repeat(32)}
  const heights = []
  const missing = new QubitHttpError(404, "not yet visible")
  const reader = {...client,getBlock:async h => {
    heights.push(h)
    if (heights.length === 1) throw missing
    return {hash:blockHash, parentHash:receipt.parentHash, transactions:[{hash:receipt.hash}]}
  }}
  const result = await waitForConfirmation(reader,receipt,{polls:2,intervalMs:1})
  assert.equal(result.height, 5)
  assert.deepEqual(heights, [5,5])
  const gap = {...reader,getBlock:async () => { throw missing }}
  await assert.rejects(waitForConfirmation(gap, receipt, {polls:1}), /pending/)
  await assert.rejects(waitForConfirmation(gap, {...receipt,startHeight:4}), {status:404})
})
