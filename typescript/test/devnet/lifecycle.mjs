import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { QubitClient } from "@qubit-labs/sdk"
import { prepareStake, prepareTransfer, walletAddress, waitForConfirmation, QubitRejectedError } from "@qubit-labs/sdk/node"

const client = new QubitClient("http://127.0.0.1:22400", {timeoutMs:3000})
const rpc = {port:20400}
function wallet(seed = randomBytes(32)) {
  const keys = Buffer.concat([seed, randomBytes(64)])
  const sign = (bytes = new Uint8Array()) => execFileSync(process.argv[2], [], {input:Buffer.concat([keys,bytes])})
  const info = sign()
  const publicKey = info.subarray(0,1952)
  return {publicKey, kemKey:info.subarray(1952), address:walletAddress(publicKey), sign}
}

let status
for (let i = 0; i < 80; i++) {
  try { status = await client.getStatus() } catch (e) {
    if (e.cause?.code !== "ECONNREFUSED") throw e
  }
  if (status?.height >= 2) break
  await delay(500)
}
assert.ok(status?.height >= 2, "devnet failed to finalize")
assert.equal(status.protocolVersion, 2)
assert.equal(status.baseFee, 10n)
const options = {chainId:status.chainId, feeCap:20n, tip:0n}
const source = wallet(Buffer.alloc(32,7))
const user = wallet()
const account = w => client.getAccount(w.address)
async function confirm(prepared) {
  // Restore a serialized receipt, as a restarted app would after losing the reply.
  const saved = JSON.parse(JSON.stringify(prepared.receipt))
  await prepared.submit(rpc)
  const result = await waitForConfirmation(client, saved, {polls:100, intervalMs:250})
  console.log("Finalized", result.height, result.hash)
}

const before = await account(source)
assert.equal(before.balance, 1000000n)
const payment = {...options, recipient:user.address, amount:500000n}
const invalid = await prepareTransfer(client, {...source, sign:()=>new Uint8Array(3309)}, payment)
await assert.rejects(invalid.submit(rpc), QubitRejectedError)
assert.deepEqual(await account(source), before)
await confirm(await prepareTransfer(client, source, payment))
const after = await account(source)
assert.equal(after.balance, before.balance - payment.amount - status.baseFee)
assert.equal(after.nonce, before.nonce + 1)
assert.equal((await account(user)).balance, payment.amount)
await confirm(await prepareTransfer(client, user, {...options, recipient:source.address, amount:100n}))
assert.equal((await account(user)).nonce, 1)
assert.equal((await account(user)).balance, payment.amount - 100n - status.baseFee)
assert.equal((await account(source)).balance, after.balance + 100n)
console.log("Verified rejection, funding, receipt recovery, fees, balances and nonces")

const stakingWallet = { publicKey:user.publicKey, signStake:user.sign }
async function stake(action) {
  await confirm(await prepareStake(client, stakingWallet, {...options, action}))
  return (await client.getValidators()).find(v => v.address === user.address)
}

const bond = await stake({kind:"bond", kemKey:user.kemKey, amount:100000n})
assert.equal(bond.status, "pending")
assert.equal(bond.bonded, 100000n)
const unbond = await stake({kind:"unbond", amount:20000n})
assert.equal(unbond.bonded, 80000n)
assert.equal(unbond.unbonding, 20000n)
const final = await account(user)
assert.equal(final.nonce, 3)
assert.equal(final.balance, payment.amount - 100n - 100000n - 3n * status.baseFee)
console.log("Verified pending bond, partial unbond and delayed withdrawal")
