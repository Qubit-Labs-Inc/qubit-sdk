export const QUARKS_PER_QBT = 10n ** 18n

export function parseQbt(value: string): bigint {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,18})?$/.test(value)) {
    throw new TypeError("Expected unsigned QBT with at most 18 decimal places")
  }
  const [whole, fraction = ""] = value.split(".")
  return BigInt(whole + fraction.padEnd(18, "0"))
}

export function formatQbt(quarks: bigint): string {
  if (typeof quarks !== "bigint" || quarks < 0n) throw new TypeError("Expected unsigned bigint")
  const fraction = (quarks % QUARKS_PER_QBT).toString().padStart(18, "0").replace(/0+$/, "")
  return String(quarks / QUARKS_PER_QBT) + (fraction ? "." + fraction : "")
}

export function isAddress(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value)
}
