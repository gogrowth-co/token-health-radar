import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Where the scene's horizon goes: a fixed distance under a block of text, measured, so the lit line never runs through a
 * sentence whatever the words, the screen or the font. Returns a px value for <ScanScene horizon>.
 */
export function useHorizonUnder(section: RefObject<HTMLElement>, block: RefObject<HTMLElement>, gap = 32, deps: unknown[] = []) {
  const [horizon, setHorizon] = useState<string | undefined>(undefined);
  useLayoutEffect(() => {
    const s = section.current, b = block.current;
    if (!s || !b) return;
    const place = () => setHorizon(`${Math.round(b.getBoundingClientRect().bottom - s.getBoundingClientRect().top + gap)}px`);
    place();
    const ro = new ResizeObserver(place);
    ro.observe(s); ro.observe(b);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, block, gap, ...deps]);
  return horizon;
}
