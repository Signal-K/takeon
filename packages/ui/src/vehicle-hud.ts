import type { RoverSpec } from '@takeon/engine';

/**
 * Per-vehicle HUD profiles.
 *
 * Every chassis class gets its own HUD: its own console actions, its own
 * meters and its own console shape. The structure stays the same on every
 * vehicle — status on top, drive and actions on one console at the bottom —
 * so the layout is consistent even when the contents differ.
 *
 * A host can override any profile through `HudBar`/`ActionBar` props, and a
 * custom chassis falls back to the `scout` profile.
 */

export type VehicleKey = 'scout' | 'lab' | 'hauler';

/** Action ids the console and tray can place. These match `DEFAULT_ACTIONS`. */
export type HudActionId =
  | 'mine'
  | 'photo'
  | 'scan'
  | 'cargo'
  | 'deposit'
  | 'build'
  | 'craft'
  | 'place'
  | 'repair';

export type HudMeterId = 'battery' | 'durability' | 'cargo';

export interface VehicleHudProfile {
  key: VehicleKey;
  /** Short name for the status strip. */
  name: string;
  /** Role tag, e.g. RECON, shown under the name. */
  tag: string;
  /**
   * Console shape. `compact` is a narrow drive pad with two actions, `split`
   * gives science actions the same width as drive, `wide` gives a heavy
   * vehicle two big action keys.
   */
  layout: 'compact' | 'split' | 'wide';
  /** Accent for this vehicle's console stripe and selected keys. */
  accent: string;
  /** Actions on the main console, left to right. At most three. */
  console: HudActionId[];
  /** Actions that live behind the More key, in order. */
  tray: HudActionId[];
  /** Meters in the status strip, left to right. */
  meters: HudMeterId[];
}

const PROFILES: Record<VehicleKey, VehicleHudProfile> = {
  scout: {
    key: 'scout',
    name: 'Scout',
    tag: 'Recon',
    layout: 'compact',
    accent: '#b86c15',
    console: ['scan', 'mine'],
    tray: ['photo', 'cargo', 'build', 'craft', 'place', 'repair', 'deposit'],
    meters: ['battery', 'durability'],
  },
  lab: {
    key: 'lab',
    name: 'Field Lab',
    tag: 'Science',
    layout: 'split',
    accent: '#2f7668',
    console: ['photo', 'scan', 'mine'],
    tray: ['cargo', 'build', 'craft', 'place', 'repair', 'deposit'],
    meters: ['battery', 'durability', 'cargo'],
  },
  hauler: {
    key: 'hauler',
    name: 'Hauler',
    tag: 'Freight',
    layout: 'wide',
    accent: '#8a4b1f',
    console: ['mine', 'cargo', 'deposit'],
    tray: ['photo', 'scan', 'build', 'craft', 'place', 'repair'],
    meters: ['battery', 'durability', 'cargo'],
  },
};

/** The HUD profile for a chassis id, e.g. `chassis-lab`. */
export function vehicleKeyOf(chassis: string | null | undefined): VehicleKey {
  switch (chassis) {
    case 'chassis-lab':
      return 'lab';
    case 'chassis-hauler':
      return 'hauler';
    default:
      return 'scout';
  }
}

/** The HUD profile for a rover spec. Unknown chassis fall back to the Scout. */
export function vehicleHud(spec: Partial<RoverSpec> | null | undefined): VehicleHudProfile {
  return PROFILES[vehicleKeyOf(spec?.chassis)];
}

/** Every profile, for a host that wants to theme all vehicles up front. */
export function listVehicleHudProfiles(): VehicleHudProfile[] {
  return Object.values(PROFILES);
}
