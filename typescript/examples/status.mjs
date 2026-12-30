import { QubitClient, formatQbt } from "@qubit-labs/sdk"

const client = new QubitClient(process.argv[2])
const status = await client.getStatus()
console.log("Chain", status.chainId)
console.log("Finalized height", status.height)
console.log("Base fee", formatQbt(status.baseFee), "QBT")
