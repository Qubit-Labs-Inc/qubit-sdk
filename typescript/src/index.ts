import * as decode from "./response.js"
import { isAddress } from "./units.js"
export * from "./units.js"

export class QubitHttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "QubitHttpError"
    this.status = status
  }
}

export interface ClientOptions {
  fetch?: typeof fetch
  timeoutMs?: number
}

export class QubitClient {
  private readonly base: string
  private readonly request: typeof fetch
  private readonly timeout: number

  constructor(endpoint = "http://127.0.0.1:12400", options: ClientOptions = {}) {
    const url = new URL(endpoint)
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new TypeError("Expected an HTTP base URL without credentials, query or fragment")
    this.base = url.href.replace(/\/+$/, "") + "/v1/"
    this.request = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.timeout = options.timeoutMs ?? 10000
    if (!Number.isInteger(this.timeout) || this.timeout < 1 || this.timeout > 2147483647)
      throw new RangeError("Invalid timeout")
  }

  private async get(path: string) {
    const response = await this.request(this.base + path, { signal: AbortSignal.timeout(this.timeout) })
    const body = await response.text()
    if (!response.ok) {
      let reason = "Qubit HTTP " + response.status
      try {
        const error = JSON.parse(body)?.error
        if (typeof error === "string") reason = error
      } catch { /* A reverse proxy may send HTML instead of the node error. */ }
      throw new QubitHttpError(response.status, reason)
    }
    return decode.row(JSON.parse(body, (_, value) => {
      // Reject lossy JSON integers even inside untyped transaction extensions.
      if (typeof value === "number" && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) throw new RangeError("Unsafe JSON number")
      return value
    }))
  }

  async getStatus() { return decode.status(await this.get("status")) }
  async getPool() { return decode.pool(await this.get("pool")) }
  async getUpgrades() { return decode.upgrades(await this.get("upgrades")) }

  async getAccount(address: string) {
    if (!isAddress(address)) throw new TypeError("Expected a 64-character hex address")
    const key = address.toLowerCase()
    return decode.account(await this.get("accounts/" + key), key)
  }

  async getValidators() {
    return decode.list((await this.get("validators")).validators, decode.validator)
  }

  async getBlock(height: number) {
    if (!Number.isSafeInteger(height) || height < 0) throw new RangeError("Invalid height")
    const block = decode.block(await this.get("blocks/" + height))
    if (block.height !== height) throw new TypeError("Unexpected block height")
    return block
  }

  async getBlocks(page: BlockPage = {}) {
    return decode.list(await this.page(page), decode.block)
  }

  async getBlockSummaries(page: BlockPage = {}) {
    return decode.list(await this.page(page), decode.summary)
  }

  private async page({ limit = 20, before }: BlockPage) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new RangeError("Invalid limit")
    let path = "blocks?limit=" + limit
    if (before !== undefined) {
      if (!Number.isSafeInteger(before) || before < 1) throw new RangeError("Invalid cursor")
      path += "&before=" + before
    }
    return (await this.get(path)).blocks
  }
}

export interface BlockPage { limit?: number, before?: number }
export * from "./transfer.js"
