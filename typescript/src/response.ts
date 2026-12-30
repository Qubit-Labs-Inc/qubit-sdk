type Row = Record<string, unknown>

function invalid(): never {
  throw new TypeError("Invalid Qubit API response")
}

export function row(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid()
  return value as Row
}

export function list<T>(value: unknown, decode: (item: unknown) => T): T[] {
  return Array.isArray(value) ? value.map(decode) : invalid()
}

function text(value: unknown) {
  return typeof value === "string" && value.length ? value : invalid()
}

export function uint(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : invalid()
}

function amount(value: unknown) {
  return typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : invalid()
}

export function status(r: Row) {
  return {
    chainId: text(r.chain_id), height: uint(r.height), blockHash: text(r.block_hash),
    softwareVersion: r.software_version === undefined ? undefined : text(r.software_version), protocolVersion: uint(r.protocol_version),
    oldestBlock: r.oldest_block === null ? null : uint(r.oldest_block),
    epochBlocks: uint(r.epoch_blocks), nextEpochHeight: uint(r.next_epoch_height),
    baseFee: amount(r.base_fee), minBond: r.min_bond === null ? null : amount(r.min_bond),
    totalSupply: r.total_supply === null ? null : amount(r.total_supply)
  }
}

export function account(r: Row, address: string) {
  if (text(r.address).toLowerCase() !== address) invalid()
  const assets = new Map<string, bigint>()
  if (r.asset_balances !== undefined) {
    for (const [id, balance] of Object.entries(row(r.asset_balances))) {
      if (!/^\d+$/.test(id)) invalid()
      assets.set(id, amount(balance))
    }
  }
  return {
    address, balance: amount(r.balance), nonce: uint(r.nonce),
    assetBalances: r.asset_balances === undefined ? undefined : assets,
    poolShares: r.pool_shares === undefined ? undefined : amount(r.pool_shares)
  }
}

export function validator(value: unknown) {
  const r = row(value)
  return {
    id: text(r.id), address: text(r.address), name: r.name == null ? null : text(r.name),
    status: text(r.status), seat: r.seat === null ? null : uint(r.seat),
    bonded: amount(r.bonded), votingPower: amount(r.voting_power),
    unbonding: amount(r.unbonding), missedBlocks: uint(r.missed_blocks)
  }
}

export function block(value: unknown) {
  const r = row(value)
  return {
    height: uint(r.height), hash: text(r.hash), parentHash: text(r.parent_hash),
    timestamp: r.timestamp === null ? null : uint(r.timestamp),
    proposer: r.proposer === null ? null : text(r.proposer),
    transactions: list(r.transactions, item => {
      const tx = row(item)
      // Preserve version-specific fields until each transaction has a dedicated decoder.
      return { hash: text(tx.hash), type: text(tx.type), raw: tx }
    })
  }
}

export function pool(r: Row) {
  return { native: amount(r.native), secondary: amount(r.secondary), totalShares: amount(r.total_shares) }
}

export function upgrades(r: Row) {
  return {
    height: uint(r.height), nextVersion: uint(r.next_version),
    upgradeRequired: typeof r.upgrade_required === "boolean" ? r.upgrade_required : invalid(),
    proposals: list(r.proposals, row), raw: r
  }
}

export function summary(value: unknown) {
  const r = row(value)
  const transactionCount = Array.isArray(r.transactions) ? r.transactions.length : uint(r.txs)
  return { height: uint(r.height), hash: text(r.hash), signatures: uint(r.signatures), transactionCount }
}
