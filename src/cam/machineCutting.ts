import type { MaterialProfileId } from './materialProfiles'

export type MachineProfileKey = 'andy' | 'dan'
export const andyFast12Preset = {
  depth: 12.6, passes: [3.15, 6.3, 9.45, 12.6], drill: 2,
  cutFeed: 1500, finishingFeed: 1500, rampFeed: 1200, rampDegrees: 5,
} as const
export function usesAndyFast12(machine?: MachineProfileKey, profile?: MaterialProfileId): boolean {
  return machine === 'andy' && (profile === '12-2pass-2mm-depth12p4' || profile === '12-2pass-2mm-ramp20-5deg')
}
export const andyFast12Description = 'Andy FAST 12 mm: 4 x 3.15 mm to 12.6 mm; cutting/finishing F1500; ramp F1200 at 5 degrees'
