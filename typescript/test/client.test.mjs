import test from "node:test"
import assert from "node:assert/strict"
import { QubitClient, QubitHttpError, parseQbt, formatQbt, isAddress } from "@qubit-labs/sdk"

const address = "ab".repeat(32)
const account = { address, balance: "1000000000000000001", nonce: 0 }
const block = { height: 9, hash: "aa", parent_hash: "bb", timestamp: null, proposer: null,
  transactions: [{ type: "transfer", hash: "cc", amount: account.balance }] }

function client(path, body, status = 200) {
  return new QubitClient("https://example.org/node/", {
    fetch: async (url, options) => {
      assert.equal(url, "https://example.org/node/v1/" + path)
      assert.ok(options.signal instanceof AbortSignal)
      return Response.json(body, { status })
    }
  })
}

test("one quark and large amounts round trip exactly", () => {
  assert.equal(parseQbt("0.000000000000000001"), 1n)
  assert.equal(formatQbt(1230000000000000000n), "1.23")
  for (const n of [0n, 1n, 10n ** 18n, 2n ** 128n - 1n]) assert.equal(parseQbt(formatQbt(n)), n)
  for (const s of ["", "1e6", "-1", "1.0000000000000000001", 1]) assert.throws(() => parseQbt(s))
})

test("invalid requests fail before fetch", async () => {
  let calls = 0
  const c = new QubitClient(undefined, { fetch: () => { calls++ } })
  assert.equal(isAddress(address), true)
  await assert.rejects(c.getAccount("../pool"), TypeError)
  await assert.rejects(c.getBlocks({limit: 51}), RangeError)
  await assert.rejects(c.getBlocks({before: -1}), RangeError)
  await assert.rejects(c.getBlock(2 ** 53), RangeError)
  assert.equal(calls, 0)
})

test("account supports legacy and activated ledgers", async () => {
  const read = body => client("accounts/" + address, body).getAccount(address.toUpperCase())
  assert.equal((await read(account)).assetBalances, undefined)
  const result = await read({...account, asset_balances: {"1":"123"}, pool_shares: "0"})
  assert.equal(result.balance, parseQbt("1.000000000000000001"))
  assert.equal(result.assetBalances.get("1"), 123n)
  assert.equal(result.poolShares, 0n)
  await assert.rejects(read({...account, balance: 42}), TypeError)
  await assert.rejects(read({...account, nonce: 2 ** 53}), RangeError)
  await assert.rejects(read({...account, address: "ff".repeat(32)}), TypeError)
})

test("historical blocks, exclusive cursor and transaction fields", async () => {
  const [b] = await client("blocks?limit=1&before=10", {blocks:[block]}).getBlocks({limit:1,before:10})
  assert.deepEqual(b, await client("blocks/9", block).getBlock(9))
  assert.equal(b.timestamp, null)
  assert.equal(b.transactions[0].raw.amount, account.balance)
  await assert.rejects(client("blocks/8", block).getBlock(8), TypeError)
})

test("status, validators, upgrade and pool", async () => {
  const status = await client("status", { chain_id:"aa", height:9, block_hash:"aa",
    software_version:"0.3.0", protocol_version:8, oldest_block:1, epoch_blocks:1000,
    next_epoch_height:1000, base_fee:"10", min_bond:null, total_supply:null }).getStatus()
  assert.equal(status.baseFee, 10n)
  const [v] = await client("validators", {validators:[{address, id:"123", name:null, status:"active",
    seat:0, voting_power:"10", bonded:"10", unbonding:"0", missed_blocks:0}]}).getValidators()
  assert.equal(v.bonded, 10n)
  assert.equal((await client("upgrades", {height:9,next_version:8,upgrade_required:false,proposals:[]}).getUpgrades()).nextVersion, 8)
  assert.equal((await client("pool", {native:"1",secondary:"2",total_shares:"3"}).getPool()).totalShares, 3n)
})

test("node errors preserve status and reason", async () => {
  await assert.rejects(client("pool", {error:"inactive"}, 404).getPool(),
    e => e instanceof QubitHttpError && e.status === 404 && e.message === "inactive")
  await assert.rejects(client("validators", {}).getValidators(), TypeError)
})

test("indexer metrics and compact lists preserve the full block contract", async () => {
  const data = {chain_id:"aa", height:9, block_hash:"aa", protocol_version:3, oldest_block:1,
    epoch_blocks:1000, next_epoch_height:1000, base_fee:"1", min_bond:null, total_supply:null, avg_block_s:5.42}
  assert.equal((await client("status", data).getStatus()).softwareVersion, undefined)
  await assert.rejects(client("status", {...data, height:1.1}).getStatus(), TypeError)
  const c = client("blocks?limit=20", {blocks:[{height:9,hash:"aa",txs:2,signatures:4}]})
  assert.equal((await c.getBlockSummaries())[0].transactionCount, 2)
  await assert.rejects(c.getBlocks(), TypeError)
  const full = client("blocks?limit=20", {blocks:[{...block,signatures:4}]})
  assert.equal((await full.getBlockSummaries())[0].transactionCount, 1)
})

test("a missing block timestamp stays unknown even if the indexer supplies seen_at", async () => {
  const result = await client("blocks/9", {...block, timestamp:undefined, seen_at:123}).getBlock(9)
  assert.equal(result.timestamp, null)
})
