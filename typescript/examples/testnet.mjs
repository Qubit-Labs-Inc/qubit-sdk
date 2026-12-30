import { QubitClient } from "@qubit-labs/sdk"
const base = "https://qbt-api.vickypulsican.com"
const client = new QubitClient(base, {fetch: async (url, options) => {
  const res = await fetch(url, {...options, redirect:"error"})
  console.log(url, res.status, JSON.stringify((await res.clone().text()).slice(0,850)))
  return res
}})
for (const read of [()=>client.getStatus(),()=>client.getBlocks({limit:1}),()=>client.getValidators(),()=>client.getAccount("0".repeat(64)),()=>client.getUpgrades(),()=>client.getPool()]) {
  try { await read() } catch(e) { console.error(e.message, e.cause?.code); process.exitCode=1 }
}
