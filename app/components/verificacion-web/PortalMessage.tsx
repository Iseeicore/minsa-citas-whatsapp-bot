import { PORTAL_STEP_FOCUS_ATTRIBUTES } from "@/lib/constants/verificacion/portal-navigation";
import type { ReactNode } from "react";

export function PortalMessage({ children, focusable = false }: { children: ReactNode; focusable?: boolean }) {
  return (
    <p
      role="status"
      aria-live="polite"
      tabIndex={focusable ? -1 : undefined}
      {...(focusable ? PORTAL_STEP_FOCUS_ATTRIBUTES : {})}
      className="text-sm leading-relaxed text-sb-navy"
    >
      {children}
    </p>
  );
}
