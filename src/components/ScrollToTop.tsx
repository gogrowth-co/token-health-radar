import { useLayoutEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/** A new page opens at its top. Back and forward keep the browser's own position, and a link to an #anchor keeps its target. */
export default function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== "POP" && !hash) window.scrollTo(0, 0);
    // only a change of page counts, not a change of filters in the address
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  return null;
}
