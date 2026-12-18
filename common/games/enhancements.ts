/** Bits 0–8 and 15 are permissions. Bits 9–14 hold the selection limit minus 12.
 * Bit 16 marks version 1 so older clients never interpret a future schema as this one. */
export const permissions = {
  zoom: 1,
  buildings: 2,
  groups: 4,
  army: 8,
  idle: 16,
  cycle: 32,
  production: 64,
  autoMine: 1 << 15,
  recovery: 128,
  rejoin: 256,
} as const
export type Enhancement = keyof typeof permissions
export const CLASSIC = 1 << 16
export const CASUAL = CLASSIC | permissions.autoMine | (36 << 9) | 511
export function selectionLimit(value: number) {
  return 12 + ((value >> 9) & 63)
}
export function withLimit(value: number, limit: number) {
  if (!Number.isInteger(limit) || limit < 12 || limit > 48)
    throw new RangeError('Invalid unit limit')
  return (value & ~(63 << 9)) | ((limit - 12) << 9)
}
export function validEnhancements(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= CLASSIC &&
    value <= CASUAL &&
    selectionLimit(value) <= 48 &&
    (!(value & permissions.production) || !!(value & permissions.buildings))
  )
}
export function toggle(value: number, key: Enhancement) {
  const next = value ^ permissions[key]
  if (key === 'production' && next & permissions.production) return next | permissions.buildings
  return next & permissions.buildings ? next : next & ~permissions.production
}
export function presetName(value = CLASSIC) {
  if (value === CLASSIC) return 'Classic'
  return value === CASUAL ? 'Casual' : 'Custom'
}
