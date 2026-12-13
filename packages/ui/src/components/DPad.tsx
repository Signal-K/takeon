import { useCallback, useEffect, useRef, type CSSProperties } from 'react';
import { useMission } from '../mission-context.js';
import { createSlot, cx, useLabel, useSlotClass } from '../registry.js';

export interface DPadProps {
  className?: string;
  style?: CSSProperties;
}

/** How often a held direction steps again, in ms. */
const REPEAT_MS = 120;

/**
 * Touch drive pad. Directions are screen-relative — the engine maps them onto
 * world axes for the current view rotation, so "up" is always up.
 *
 * The isometric camera shows the world on a diagonal, so the arrows are drawn
 * on those axes: a plain up/down/left/right pad reads as if North were up the
 * screen, which it is not. Each button still sends one of the four world
 * directions through `actions.move`, and the view rotation remaps them.
 *
 * The pad is sticky: press and hold to keep driving, release to stop. One tap
 * still moves one tile.
 */
function DefaultDPad({ className, style }: DPadProps) {
  const { actions } = useMission();
  const label = useLabel('dpad.aria', 'Drive controls');
  const centre = useLabel('dpad.centre', 'Centre camera');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) {
      clearInterval(timer.current);
      timer.current = null;
    }
  }, []);

  // Never leave a repeat running: a dropped pointer still stops the rover.
  useEffect(() => {
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', stop);
    return () => {
      stop();
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('blur', stop);
    };
  }, [stop]);

  const press = (dir: 0 | 1 | 2 | 3) => {
    stop();
    actions.move(dir);
    timer.current = setInterval(() => actions.move(dir), REPEAT_MS);
  };

  const drive = (dir: 0 | 1 | 2 | 3, text: string, name: string) => (
    <button
      type="button"
      onPointerDown={(e) => {
        e.preventDefault();
        press(dir);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={name}
    >
      {text}
    </button>
  );

  return (
    <div className={cx('tk-dpad', useSlotClass('DPad'), className)} style={style} aria-label={label}>
      <span className="tk-blank" />
      {drive(3, '↗', useLabel('dpad.ne', 'Drive up-right'))}
      <span className="tk-blank" />
      {drive(2, '↖', useLabel('dpad.nw', 'Drive up-left'))}
      <button type="button" onPointerDown={actions.centreCamera} aria-label={centre}>
        ◎
      </button>
      {drive(0, '↘', useLabel('dpad.se', 'Drive down-right'))}
      <span className="tk-blank" />
      {drive(1, '↙', useLabel('dpad.sw', 'Drive down-left'))}
      <span className="tk-blank" />
    </div>
  );
}

export const DPad = createSlot('DPad', DefaultDPad);
