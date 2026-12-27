import type { CSSProperties, ReactNode } from "react";

interface ScanSceneProps {
  /** where the rings are centred, in % of the scene (the token sits there) */
  focusX?: string;
  focusY?: string;
  /** where the horizon crosses, in % from the top */
  horizon?: string;
  rings?: boolean;
  sweep?: boolean;
  children?: ReactNode;
}

/**
 * The full-bleed scene behind a hero: a horizon seen from above, the scan rings around the token,
 * lit in the colour of the verdict (set a tone-* class on an ancestor). Pure CSS, no image to load.
 */
export default function ScanScene({ focusX, focusY, horizon, rings = true, sweep = false, children }: ScanSceneProps) {
  // only what the caller set: a screen can also move the horizon per breakpoint with a [--horizon:..] class on its section
  const style = {
    ...(focusX ? { "--focus-x": focusX } : {}),
    ...(focusY ? { "--focus-y": focusY } : {}),
    ...(horizon ? { "--horizon": horizon } : {}),
  } as CSSProperties;
  return (
    <div className="scene" style={style} aria-hidden="true">
      <div className="scene-stars" />
      <div className="scene-limb" />
      <div className="scene-lights" />
      {rings && <div className="scene-rings">{sweep && <div className="scene-sweep" />}</div>}
      {children}
      <div className="scene-fade" />
    </div>
  );
}
