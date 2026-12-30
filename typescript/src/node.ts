import { createHash } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { QubitHttpError, isAddress, signTransfer, signStake, type StakeTransaction, type QubitClient, type Transfer } from "./index.js"
import { submitLocal, type RpcOptions } from "./rpc.js"
export { QubitRejectedError, type RpcOptions } from "./rpc.js"

function digest(bytes: Uint8Array) {
  return createHash("sha3-256").update(bytes).digest("hex")
}

export function walletAddress(publicKey: Uint8Array) {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 1952)
    throw new TypeError("Expected ML-DSA-65 public key")
  return digest(publicKey)
}

export interface Wallet {
  publicKey: Uint8Array
  sign(message: Uint8Array, review: Readonly<Omit<Transfer, "publicKey"> & { sender: string }>):
    Promise<Uint8Array> | Uint8Array
}

export interface Receipt {
  chainId: string
  hash: string
  startHeight: number
  parentHash: string
}

export interface StakingWallet {
  publicKey: Uint8Array
  signStake(message: Uint8Array, review: Readonly<Omit<StakeTransaction, "publicKey"> & { sender: string }>):
    Promise<Uint8Array> | Uint8Array
}

export async function prepareStake(client: QubitClient, wallet: StakingWallet,
  request: Omit<StakeTransaction, "publicKey" | "nonce">) {
  const {chainId, feeCap, tip} = request
  const action = structuredClone(request.action)
  const sign = wallet.signStake.bind(wallet)
  const context = await prepare(client, wallet.publicKey, chainId, feeCap, 2)
  const {publicKey, sender, status, nonce} = context
  const review = Object.freeze({chainId:status.chainId, sender, nonce, feeCap, tip, action:Object.freeze(action)})
  const wire = await signStake({...review, publicKey}, message => sign(message, review))
  return pending(context, wire)
}

export async function prepareTransfer(client: QubitClient, wallet: Wallet,
  payment: Omit<Transfer, "publicKey" | "nonce">) {
  const { chainId, recipient, amount, assetId, tip, feeCap } = payment
  const sign = wallet.sign.bind(wallet)
  const context = await prepare(client, wallet.publicKey, chainId, feeCap, assetId === undefined ? 1 : 6)
  const {publicKey, sender, status, nonce} = context
  const review = Object.freeze({chainId: status.chainId, sender, recipient, amount, assetId, nonce, tip, feeCap})
  const wire = await signTransfer({...review, publicKey}, message => sign(message, review))
  return pending(context, wire)
}

async function prepare(client: QubitClient, key: Uint8Array, chainId: string, feeCap: bigint, version: number) {
  const publicKey = new Uint8Array(key)
  const sender = walletAddress(publicKey)
  const status = await client.getStatus()
  if (!isAddress(chainId) || status.chainId !== chainId.toLowerCase()) throw new Error("HTTP chain mismatch")
  if (!isAddress(status.blockHash)) throw new Error("Invalid anchor hash")
  if (status.protocolVersion < version) throw new Error("Transaction requires protocol v" + version)
  if (feeCap < status.baseFee) throw new Error("Base fee exceeds approved cap")
  const account = await client.getAccount(sender)
  return { publicKey, sender, status, nonce: BigInt(account.nonce), feeCap, version }
}

function pending(context: Awaited<ReturnType<typeof prepare>>, wire: Uint8Array) {
  const {status, feeCap, version} = context
  const receipt = Object.freeze({chainId: status.chainId, hash: digest(wire), startHeight: status.height + 1,
    parentHash: status.blockHash})
  // Keep the exact signed bytes private so the submission always matches the receipt.
  return Object.freeze({
    receipt,
    async submit(options?: RpcOptions) {
      await submitLocal(wire, receipt.chainId, version, feeCap, options)
      return receipt
    }
  })
}

export interface WatchOptions {
  polls?: number
  intervalMs?: number
  maxBlocks?: number
  signal?: AbortSignal
}

export async function waitForConfirmation(client: QubitClient, receipt: Receipt,
  {polls = 30, intervalMs = 2000, maxBlocks = 100, signal}: WatchOptions = {}) {
  const {chainId, hash, startHeight, parentHash} = receipt
  if (!isAddress(chainId) || !isAddress(hash) || !isAddress(parentHash) || !Number.isSafeInteger(startHeight) || startHeight < 1 ||
      !Number.isSafeInteger(polls) || polls < 1 || !Number.isSafeInteger(maxBlocks) || maxBlocks < 1 ||
      !Number.isInteger(intervalMs) || intervalMs < 1 || intervalMs > 2147483647)
    throw new RangeError("Invalid receipt or watch settings")
  let next = startHeight
  let previous = parentHash
  for (let poll = 0; poll < polls; poll++) {
    signal?.throwIfAborted()
    const status = await client.getStatus()
    if (status.chainId !== chainId) throw new Error("Confirmation chain mismatch")
    if (status.oldestBlock !== null && next < status.oldestBlock) throw new Error("History pruned")
    while (next <= status.height) {
      signal?.throwIfAborted()
      if (next - startHeight >= maxBlocks) throw new Error("Block scan limit reached")
      // Finality can lead disk persistence. Retry the tip without advancing the cursor.
      let block
      try {
        block = await client.getBlock(next)
      } catch (error) {
        if (next === status.height && error instanceof QubitHttpError && error.status === 404) break
        throw error
      }
      if (block.parentHash !== previous ||
          (next === status.height && block.hash !== status.blockHash)) throw new Error("Block hash mismatch")
      if (block.transactions.some(tx => tx.hash === hash))
        return { hash, height: next, blockHash: block.hash }
      previous = block.hash
      next++
    }
    if (poll + 1 < polls) await delay(intervalMs, undefined, { signal })
  }
  throw new Error("Confirmation pending after polling limit")
}
