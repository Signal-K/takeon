import type { CSSProperties } from 'react';
import { useMission } from '../mission-context.js';
import { createSlot, cx, Slot, useLabel, useSlotClass } from '../registry.js';
import { Chip, Meter } from './primitives.js';

export interface HudBarProps {
  /** Hide individual meters when the host wants a leaner bar. */
  show?: { battery?: boolean; durability?: boolean; cargo?: boolean; daylight?: boolean; weather?: boolean };
  className?: string;
  style?: CSSProperties;
}

/**
 * Status strip: one band across the top. Left to right: the vehicle's name
 * and role, the gauges its HUD profile asks for, the environment, and the
 * view controls. A single row at mission width.
 */
function DefaultHudBar({ show, className, style }: HudBarProps) {
  const { hud, actions, minimapVisible, setMinimapVisible, setPanel } = useMission();
  const rotateLabel = useLabel('hud.rotate', 'Rotate view (R)');
  const viewLabel = useLabel('hud.view', 'Switch between the 3D diorama and the 2D map');
  const mapLabel = useLabel('hud.map', 'Toggle map');
  const endLabel = useLabel('hud.end', 'End');
  const batteryLabel = useLabel('hud.battery', 'Power');
  const durabilityLabel = useLabel('hud.durability', 'Hull');
  const cargoLabel = useLabel('hud.cargo', 'Hold');
  const rootClass = cx('tk-hudbar', useSlotClass('HudBar'), className);
  if (!hud) return null;

  const on = (key: keyof NonNullable<HudBarProps['show']>) => show?.[key] !== false;
  const sun = hud.daylight > 0.5 ? '☀' : hud.daylight > 0 ? '◐' : '☾';
  const sunLabel = hud.daylight > 0.5 ? 'Day' : hud.daylight > 0 ? 'Dusk' : 'Night';
  const profile = hud.vehicle;
  const meters = profile.meters.filter((id) => on(id));

  const gauges = {
    battery: (
      <Meter
        key="battery"
        icon="⚡"
        label={batteryLabel}
        value={hud.battery}
        max={hud.batteryMax}
        dangerBelow={0.2}
      />
    ),
    durability: (
      <Meter
        key="durability"
        icon="🛡"
        label={durabilityLabel}
        value={hud.durability}
        max={hud.durabilityMax}
        tone="good"
        dangerBelow={0.25}
      />
    ),
    cargo: (
      <Meter key="cargo" icon="▣" label={cargoLabel} value={hud.cargoUsed} max={hud.cargoMax} tone="warn" />
    ),
  };

  return (
    <div
      className={rootClass}
      style={{ ...style, '--tk-vehicle-accent': profile.accent } as CSSProperties}
      data-vehicle={profile.key}
    >
      <Slot name="hudBar.start" />
      <div className="tk-vehicle" title={`${profile.name} · ${profile.tag}`}>
        <span className="tk-vehicle-name">{profile.name}</span>
        <span className="tk-vehicle-tag">{profile.tag}</span>
      </div>

      <div className="tk-rack">{meters.map((id) => gauges[id])}</div>

      <span className="tk-spacer" />

      <div className="tk-readout">
        {on('daylight') && (
          <Chip title={`Daylight ${Math.round(hud.daylight * 100)}%`}>
            <b>{sun}</b> <span className="tk-chip-text">{sunLabel}</span>
          </Chip>
        )}
        {on('weather') && hud.weather && (
          <Chip tone="warn" title={hud.weather.name}>
            <b>{hud.weather.icon}</b> <span className="tk-chip-text">{hud.weather.name}</span>
          </Chip>
        )}
      </div>

      <div className="tk-hudbar-controls" role="group" aria-label="View">
        <Slot name="hudBar.end" />
        <button
          type="button"
          className="tk-btn tk-btn-icon"
          onClick={() => actions.toggleView()}
          title={viewLabel}
          aria-label={viewLabel}
        >
          {hud.view === 'flat' ? '▦' : '⬔'}
        </button>
        <button
          type="button"
          className="tk-btn tk-btn-icon"
          onClick={actions.rotateView}
          title={rotateLabel}
          aria-label={rotateLabel}
        >
          ⟳
        </button>
        <button
          type="button"
          className="tk-btn tk-btn-icon"
          onClick={() => setMinimapVisible(!minimapVisible)}
          title={mapLabel}
          aria-label={mapLabel}
          aria-pressed={minimapVisible}
        >
          ⬡
        </button>
        <button type="button" className="tk-btn tk-btn-end" onClick={() => setPanel('end')}>
          {endLabel}
        </button>
      </div>
    </div>
  );
}

export const HudBar = createSlot('HudBar', DefaultHudBar);
