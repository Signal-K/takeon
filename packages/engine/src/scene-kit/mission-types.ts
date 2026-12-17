/** Mission requirements shared by the mission board, rocket assembly and launch gate. */
export interface MissionRequirements {
  cargoMin?: number;
  maxOrbit?: number;
  minerals?: Record<string, number>;
  drillTier?: number;
}

export interface MissionOption {
  id: string;
  title?: string;
  brief?: string;
  kind?: 'contract' | 'free-ops' | 'transport' | 'survey';
  target?: string;
  deliveryTarget?: string;
  locked?: boolean;
  requires?: MissionRequirements;
  payout?: { credits?: number; xp?: number; francs?: number; affinity?: number };
}

/** Generic starter catalog shared by the mission board and the mission selector. */
export const DEFAULT_MISSION_OPTIONS: readonly MissionOption[] = [
  {
    id: 'relay-bennu-vesta',
    title: 'Belt Courier Run',
    kind: 'transport',
    target: 'bennu',
    deliveryTarget: 'vesta',
    requires: { cargoMin: 5, maxOrbit: 3, minerals: { iron: 3, carbon: 2 } },
    payout: { credits: 180, xp: 30 },
  },
  {
    id: 'free-mining',
    title: 'Mining trip',
    kind: 'free-ops',
    target: 'moon',
    requires: { cargoMin: 1, maxOrbit: 2 },
    payout: { credits: 0, xp: 10 },
  },
];
