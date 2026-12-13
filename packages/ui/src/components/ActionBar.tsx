import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useMission, type MissionContextValue } from '../mission-context.js';
import { createSlot, cx, Slot, useLabel, useLabels, useSlotClass } from '../registry.js';

export interface ActionItem {
  id: string;
  icon: ReactNode;
  label: string;
  onSelect(ctx: MissionContextValue): void;
  /** Hidden when this returns false (e.g. no mining tool fitted). */
  visible?(ctx: MissionContextValue): boolean;
  title?: string;
  /**
   * Put this behind the "More" tray instead of showing it on the console.
   * Only used when a host supplies `items`; the stock bar follows the
   * vehicle's HUD profile instead.
   */
  menu?: boolean;
}

export interface ActionBarProps {
  /** Replace the action set outright. */
  items?: ActionItem[];
  /** Append to the default action set. */
  extraItems?: ActionItem[];
  /** Drop default actions by id. */
  omit?: string[];
  className?: string;
  style?: CSSProperties;
}

/**
 * Every action the stock UI can run. The console shows only the ids that the
 * vehicle's HUD profile puts on the console (see `vehicle-hud.ts`); the rest
 * wait behind the single More key, so the bottom of the screen never grows a
 * wall of buttons.
 */
export const DEFAULT_ACTIONS: ActionItem[] = [
  {
    id: 'mine',
    icon: '⛏',
    label: 'Mine',
    onSelect: (ctx) => ctx.actions.mine(),
    visible: (ctx) => ctx.hud?.can.mine ?? false,
  },
  {
    id: 'photo',
    icon: '📷',
    label: 'Photo',
    onSelect: (ctx) => ctx.actions.photo(),
    visible: (ctx) => ctx.hud?.can.photo ?? false,
  },
  {
    id: 'scan',
    icon: '📡',
    label: 'Scan',
    onSelect: (ctx) => ctx.actions.scan(),
    visible: (ctx) => ctx.hud?.can.scan ?? false,
  },
  { id: 'build', icon: '🏗', label: 'Build', onSelect: (ctx) => ctx.setPanel('build'), menu: true },
  { id: 'craft', icon: '⚗️', label: 'Craft', onSelect: (ctx) => ctx.setPanel('craft'), menu: true },
  { id: 'place', icon: '🧱', label: 'Place', onSelect: (ctx) => ctx.actions.placeBlock(), menu: true },
  { id: 'repair', icon: '🔧', label: 'Repair', onSelect: (ctx) => ctx.actions.repair(), menu: true },
  { id: 'deposit', icon: '📥', label: 'Deposit', onSelect: (ctx) => ctx.actions.deposit(), menu: true },
  { id: 'cargo', icon: '🎒', label: 'Hold', onSelect: (ctx) => ctx.setPanel('cargo'), menu: true },
];

function DefaultActionBar({ items, extraItems, omit, className, style }: ActionBarProps) {
  const ctx = useMission();
  const labels = useLabels();
  const moreLabel = useLabel('action.more', 'More');
  const profile = ctx.hud?.vehicle;
  const rootClass = cx('tk-actions', useSlotClass('ActionBar'), className);
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const base = items ?? DEFAULT_ACTIONS.filter((a) => !omit?.includes(a.id));
  const all = (extraItems ? [...base, ...extraItems] : base).filter((a) => a.visible?.(ctx) ?? true);
  const byId = new Map(all.map((a) => [a.id, a]));

  // A host-supplied set keeps its own split. The stock bar asks the vehicle
  // profile which ids belong on the console and which ones wait in the tray.
  const consoleItems = items
    ? all.filter((a) => !a.menu)
    : (profile?.console ?? []).map((id) => byId.get(id)).filter((a): a is ActionItem => Boolean(a));
  const hostTray = items
    ? all.filter((a) => a.menu)
    : (profile?.tray ?? []).map((id) => byId.get(id)).filter((a): a is ActionItem => Boolean(a));
  const extras = items ? [] : all.filter((a) => extraItems?.some((e) => e.id === a.id) && !a.menu);
  const trayItems = [...hostTray, ...extras];

  const hasArm = (ctx.hud?.arm ?? 0) > 0;
  const components = ctx.hud?.components ?? [];
  const armLevel = ctx.hud?.arm ?? 0;

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const run = (item: ActionItem) => {
    item.onSelect(ctx);
    setMenuOpen(false);
  };

  return (
    <div
      className={rootClass}
      style={style}
      ref={containerRef}
      data-vehicle={profile?.key}
      data-layout={profile?.layout}
    >
      <Slot name="actionBar.start" />
      <div
        className="tk-action-grid"
        role="group"
        aria-label={profile ? `${profile.name} actions` : 'Actions'}
        data-count={consoleItems.length}
      >
        {consoleItems.map((a) => (
          <button
            key={a.id}
            type="button"
            className="tk-action"
            title={a.title ?? a.label}
            onClick={() => run(a)}
          >
            <span className="tk-action-icon">{a.icon}</span>
            <span className="tk-action-label">{labels[`action.${a.id}`] ?? a.label}</span>
          </button>
        ))}
        <button
          type="button"
          className="tk-action tk-action-more"
          title={moreLabel}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span className="tk-action-icon">⚙</span>
          <span className="tk-action-label">{moreLabel}</span>
        </button>
      </div>
      <Slot name="actionBar.end" />

      {menuOpen && (
        <>
          <div className="tk-tray-backdrop" onClick={() => setMenuOpen(false)} role="presentation" />
          <div className="tk-tray" role="menu" aria-label={moreLabel}>
            <span className="tk-tray-head">{moreLabel}</span>

            {/* The rover is a stack of separate parts. List them, so a fit or
                an upgrade is visible as hardware and not just a number. */}
            {components.length > 0 && (
              <div className="tk-tray-block" role="group" aria-label="Components">
                <span className="tk-tray-block-head">
                  <span>Components</span>
                  <span className="tk-tray-block-meta">{components.length} FITTED</span>
                </span>
                <div className="tk-components">
                  {components.map((c) => (
                    <span className="tk-component" key={`${c.slot}-${c.name}`} title={c.slot}>
                      <span className="tk-component-slot">{c.slot}</span>
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* A fitted arm gets its own block. A rover with no arm gets one
                plain row, so the whole pose group never shows for nothing. */}
            {hasArm ? (
              <div className="tk-tray-block" role="group" aria-label="Manipulator arm">
                <span className="tk-tray-block-head">
                  <span>Arm</span>
                  <span className="tk-tray-block-meta">
                    LV {armLevel} · {(ctx.hud?.armTool ?? 'Scoop').toUpperCase()}
                  </span>
                </span>
                <div className="tk-tray-row">
                  <button type="button" title="Swing aft" onClick={() => ctx.actions.armSwing(-0.2)}>
                    ◀ Swing
                  </button>
                  <button type="button" title="Swing forward" onClick={() => ctx.actions.armSwing(0.2)}>
                    Swing ▶
                  </button>
                </div>
                <div className="tk-tray-row">
                  <button type="button" title="Lower arm" onClick={() => ctx.actions.armLift(-0.2)}>
                    ▼ Lift
                  </button>
                  <button type="button" title="Raise arm" onClick={() => ctx.actions.armLift(0.2)}>
                    Lift ▲
                  </button>
                </div>
                <button type="button" onClick={() => ctx.actions.armTool(1)}>
                  ⇄ Tool: {ctx.hud?.armTool ?? 'Scoop'}
                </button>
                {armLevel < 3 && (
                  <button type="button" onClick={() => ctx.actions.upgradeArm()}>
                    🔧 Fit arm · Lv {armLevel + 1}
                  </button>
                )}
              </div>
            ) : (
              <div className="tk-tray-block">
                <button type="button" onClick={() => ctx.actions.upgradeArm()}>
                  🔧 Fit arm · Lv 1
                </button>
              </div>
            )}

            {trayItems.length > 0 && (
              <div className="tk-tray-block">
                {trayItems.map((a) => (
                  <button key={a.id} type="button" role="menuitem" title={a.title} onClick={() => run(a)}>
                    <span className="tk-tray-icon">{a.icon}</span>
                    {labels[`action.${a.id}`] ?? a.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export const ActionBar = createSlot('ActionBar', DefaultActionBar);
