import assert from "node:assert/strict"
import { QubitClient, QubitHttpError } from "@qubit-labs/sdk"

const client = new QubitClient(process.argv[2] ?? "https://qbt-api.vickypulsican.com")
const status = await client.getStatus()
assert.equal(status.chainId, "af0b09beebb1567bc33bc6880b0dbb0f8a5950c063e7303d51e68ddda08d2fdc")
// The latest list may lag status while the indexer persists a block.
const [tip] = await client.getBlockSummaries({limit: 1, before: status.height})
assert.ok(tip.height < status.height && tip.height >= status.height - 3)
const validators = await client.getValidators()
assert.ok(validators.some(v => v.status === "active"))
await client.getAccount(validators[0].address)
await client.getUpgrades()
console.log("Verified height", tip.height, "validators", validators.length, "protocol", status.protocolVersion)
try {
  await client.getPool()
  console.log("Pool available")
} catch (e) {
  if (!(e instanceof QubitHttpError && e.status === 404 && status.protocolVersion < 7)) throw e
  console.log("Pool unavailable before v7")
}
const block = await client.getBlock(tip.height).catch(async error => {
  const endpoint = process.argv[2] ?? "https://qbt-api.vickypulsican.com"
  const data = await (await fetch(endpoint + "/v1/blocks/" + tip.height)).json()
  console.log("Block fields", Object.keys(data), typeof data.timestamp, Array.isArray(data.transactions))
  throw error
})
assert.equal(block.hash, tip.hash)
assert.equal(block.transactions.length, tip.transactionCount)
console.log("Full block matches summary")
