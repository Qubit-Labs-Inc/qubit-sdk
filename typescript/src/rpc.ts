import { createConnection } from "node:net"
import { Buffer } from "node:buffer"

export class QubitRejectedError extends Error {}

// One connection per request, matching qubit-node's rpc/client.rs. Bound both
// elapsed time and response size even when a peer trickles a partial header.
function request(port: number, payload: Buffer, timeoutMs: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port })
    const timer = setTimeout(() => fail(new Error("RPC timeout")), timeoutMs)
    const reply = Buffer.alloc(4100)
    let received = 0
    function fail(error: Error) {
      clearTimeout(timer)
      socket.destroy()
      reject(error)
    }
    socket.once("error", fail)
    socket.once("end", () => fail(new Error("Incomplete RPC response")))
    socket.once("connect", () => {
      const header = Buffer.alloc(4)
      header.writeUInt32LE(payload.length)
      socket.write(Buffer.concat([header, payload]))
    })
    socket.on("data", chunk => {
      if (typeof chunk === "string" || chunk.length > reply.length - received) return fail(new Error("Oversized RPC reply"))
      received += chunk.copy(reply, received)
      if (received < 4) return
      const size = reply.readUInt32LE()
      if (!size || size > 4096 || received > size + 4) return fail(new Error("Invalid RPC frame"))
      if (received < size + 4) return
      clearTimeout(timer)
      socket.destroy()
      const data = reply.subarray(4, received)
      if (data[0] === 2 && size >= 5 && data.readUInt32LE(1) === size - 5) {
        reject(new QubitRejectedError(data.toString("utf8", 5)))
      } else resolve(data)
    })
  })
}

export interface RpcOptions {
  port?: number
  timeoutMs?: number
}

export async function submitLocal(wire: Uint8Array, chainId: string, version: number,
  feeCap: bigint, { port = 10400, timeoutMs = 10000 }: RpcOptions = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 ||
      !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647)
    throw new RangeError("Invalid RPC settings")

  // The HTTP reader and the local submission node can point at different chains.
  const info = await request(port, Buffer.from([12]), timeoutMs)
  if (info.length !== 69 || info[0] !== 12) throw new Error("Invalid chain info")
  if (info.toString("hex", 1, 33) !== chainId) throw new Error("RPC chain mismatch")
  if (info.readUInt32LE(33) < version) throw new Error("RPC requires protocol v" + version)
  const fee = info.readBigUInt64LE(53) + (info.readBigUInt64LE(61) << 64n)
  if (fee > feeCap) throw new Error("Base fee exceeds approved cap")

  try {
    const result = await request(port, Buffer.concat([Buffer.from([1]), wire]), timeoutMs)
    if (result.length !== 1 || result[0] !== 1) throw new Error("Invalid submit reply")
  } catch (cause) {
    if (cause instanceof QubitRejectedError) throw cause
    throw new Error("Submission uncertain. Check finality before retrying.", { cause })
  }
}
