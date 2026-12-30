import assert from "node:assert/strict"
import test from "node:test"
import { createServer } from "node:net"
import { once } from "node:events"
import { createHash } from "node:crypto"
import { prepareTransfer, waitForConfirmation, QubitRejectedError, walletAddress } from "@qubit-labs/sdk/node"

const chainId = "ab".repeat(32)
const anchor = "01".repeat(32)
const payment = {chainId, recipient:"cd".repeat(32), amount:9n, feeCap:7n, tip:1n}
const wallet = {publicKey:new Uint8Array(1952), sign:() => new Uint8Array(3309)}
const reader = {
  getStatus: async () => ({chainId, height:10, blockHash:anchor, baseFee:5n, protocolVersion:3}),
  getAccount: async () => ({nonce:12})
}

async function mockRpc(t, {network = chainId, fee = 5n, reply = [1]} = {}) {
  const requests = []
  const server = createServer(socket => {
    let data = Buffer.alloc(0)
    socket.on("data", part => {
      data = Buffer.concat([data, part])
      if (data.length < 4 || data.length < data.readUInt32LE() + 4) return
      assert.equal(data.readUInt32LE(), data.length - 4)
      requests.push(data.subarray(4))
      if (data[4] === 1 && !reply) return socket.end()
      const payload = data[4] === 12 ? Buffer.alloc(69) : Buffer.from(reply)
      if (data[4] === 12) {
        payload[0] = 12
        payload.write(network, 1, "hex")
        payload.writeUInt32LE(3, 33)
        payload.writeBigUInt64LE(fee, 53)
      }
      const header = Buffer.alloc(4)
      header.writeUInt32LE(payload.length)
      socket.write(header.subarray(0, 2))
      setImmediate(() => socket.end(Buffer.concat([header.subarray(2), payload])))
    })
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => server.close())
  return {port:server.address().port, requests}
}

test("wallet approval precedes explicit framed submission", async t => {
  const rpc = await mockRpc(t)
  let message
  const prepared = await prepareTransfer(reader, {...wallet, sign(bytes, review) {
    assert.equal(review.nonce, 12n)
    assert.equal(review.sender, walletAddress(wallet.publicKey))
    assert.ok(Object.isFrozen(review))
    message = bytes.slice()
    return wallet.sign()
  }}, payment)
  assert.equal(rpc.requests.length, 0)
  const receipt = await prepared.submit(rpc)
  assert.equal(receipt.startHeight, 11)
  assert.deepEqual(rpc.requests.map(x => x[0]), [12, 1])
  const wire = rpc.requests[1].subarray(1)
  assert.deepEqual(wire, Buffer.concat([message.subarray(43), wallet.sign()]))
  assert.equal(receipt.hash, createHash("sha3-256").update(wire).digest("hex"))
})

test("network, protocol and fee failures stop before signing", async () => {
  let calls = 0
  for (const change of [{chainId:anchor}, {assetId:1}, {feeCap:4n}])
    await assert.rejects(prepareTransfer(reader, {...wallet,sign(){calls++}}, {...payment,...change}))
  assert.equal(calls, 0)
})

test("RPC preflight blocks stale fees and a second network", async t => {
  const prepared = await prepareTransfer(reader, wallet, payment)
  for (const settings of [{network:anchor}, {fee:8n}]) {
    const rpc = await mockRpc(t, settings)
    await assert.rejects(prepared.submit(rpc), /mismatch|cap/)
    assert.equal(rpc.requests.length, 1)
  }
})

test("rejection and lost acknowledgement are distinct and never retried", async t => {
  const prepared = await prepareTransfer(reader, wallet, payment)
  const rejected = await mockRpc(t, {reply:[2,3,0,0,0,98,97,100]})
  await assert.rejects(prepared.submit(rejected), QubitRejectedError)
  const dropped = await mockRpc(t, {reply:null})
  await assert.rejects(prepared.submit(dropped), /uncertain/)
  assert.equal(dropped.requests.length, 2)
})

test("scan finalized blocks once and match only the signed hash", async () => {
  const {receipt} = await prepareTransfer(reader, wallet, payment)
  const seen = []
  const source = {
    getStatus: async () => ({chainId,height:12,blockHash:"last",oldestBlock:1}),
    getBlock: async h => {
      seen.push(h)
      return h === 11 ? {parentHash:anchor,hash:"mid",transactions:[{hash:"other"}]}
        : {parentHash:"mid",hash:"last",transactions:[{hash:receipt.hash}]}
    }
  }
  assert.equal((await waitForConfirmation(source, receipt)).height, 12)
  assert.deepEqual(seen, [11,12])
  await assert.rejects(waitForConfirmation(source, {...receipt,parentHash:chainId}), /hash mismatch/)
  await assert.rejects(waitForConfirmation(source, {...receipt,chainId:anchor}), /chain mismatch/)
  await assert.rejects(waitForConfirmation(source, receipt, {maxBlocks:1}), /limit/)
  await assert.rejects(waitForConfirmation(reader, receipt, {polls:1}), /pending/)
  await assert.rejects(waitForConfirmation(source, receipt, {signal:AbortSignal.abort()}), {name:"AbortError"})
})
