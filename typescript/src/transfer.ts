import { isAddress } from "./units.js"

interface Envelope {
  chainId: string
  publicKey: Uint8Array
  nonce: bigint
  feeCap: bigint
  tip: bigint
}

export interface Transfer extends Envelope {
  recipient: string
  amount: bigint
  /** Omit for native QBT. Asset amounts use the asset's own base units. */
  assetId?: number
}

export type TransferSigner = (message: Uint8Array) => Uint8Array | Promise<Uint8Array>

function bytes(value: Uint8Array, size: number) {
  if (!(value instanceof Uint8Array) || value.length !== size)
    throw new TypeError("Expected " + size + " bytes")
  return value
}

function hex32(value: string) {
  if (!isAddress(value)) throw new TypeError("Expected 32 bytes of hex")
  return Uint8Array.from(value.match(/../g)!, pair => parseInt(pair, 16))
}

function le(value: bigint, size: number) {
  if (typeof value !== "bigint" || value < 0n || value >= (1n << BigInt(size * 8)))
    throw new RangeError("Expected unsigned " + size * 8 + "-bit bigint")
  const result = new Uint8Array(size)
  for (let i = 0; i < size; i++) {
    result[i] = Number(value & 255n)
    value >>= 8n
  }
  return result
}

function join(...parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((n, part) => n + part.length, 0))
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

const domain = new TextEncoder().encode("qubit-tx/v3")

export type StakeAction =
  | { kind: "bond", kemKey: Uint8Array, amount: bigint }
  | { kind: "unbond", amount: bigint }
  | { kind: "unjail" }

export interface StakeTransaction extends Envelope {
  action: StakeAction
}

function signingBytes(tx: Envelope, body: Uint8Array) {
  return join(domain, hex32(tx.chainId), bytes(tx.publicKey, 1952), le(tx.nonce, 8),
    le(tx.feeCap, 16), le(tx.tip, 16), body)
}

export function stakeSigningBytes(tx: StakeTransaction): Uint8Array {
  const action = tx.action
  if (action.kind === "unjail") return signingBytes(tx, Uint8Array.of(3))
  if (action.amount === 0n) throw new RangeError("Stake amount must be positive")
  const amount = le(action.amount, 16)
  if (action.kind === "bond")
    return signingBytes(tx, join(Uint8Array.of(1), bytes(action.kemKey, 1184), amount))
  if (action.kind === "unbond") return signingBytes(tx, join(Uint8Array.of(2), amount))
  throw new TypeError("Unknown staking action")
}

export function transferSigningBytes(tx: Transfer): Uint8Array {
  const { assetId, amount } = tx
  if (amount === 0n) throw new RangeError("Transfer amount must be positive")
  if (assetId !== undefined && (!Number.isInteger(assetId) || assetId < 0 || assetId > 0xffffffff))
    throw new RangeError("Expected u32 asset ID")
  const tag = assetId === undefined ? Uint8Array.of(0) : join(Uint8Array.of(8), le(BigInt(assetId), 4))
  return signingBytes(tx, join(tag, hex32(tx.recipient), le(amount, 16)))
}

/** The caller supplies an ML-DSA-65 signer. This checks length only, never broadcasts. */
export async function signTransfer(tx: Transfer, sign: TransferSigner): Promise<Uint8Array> {
  return attachSignature(transferSigningBytes(tx), sign)
}

export async function signStake(tx: StakeTransaction, sign: TransferSigner): Promise<Uint8Array> {
  return attachSignature(stakeSigningBytes(tx), sign)
}

async function attachSignature(message: Uint8Array, sign: TransferSigner) {
  // Keep a snapshot across wallet approval. Only the signature covers the prefix.
  const wire = message.slice(domain.length + 32)
  return join(wire, bytes(await sign(message), 3309))
}
