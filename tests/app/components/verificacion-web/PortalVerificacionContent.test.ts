import { PortalVerificacionContent } from "@/app/components/verificacion-web/PortalVerificacionContent";
import { PORTAL_STEP_FOCUS_SELECTOR } from "@/lib/constants/verificacion/portal-navigation";
import { PortalVerificacionStep } from "@/lib/enums/verificacion/portal/portal-verificacion-step";
import type { PortalVerificacionViewActions } from "@/lib/types/verificacion/portal-verificacion-browser-state.types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const efectos = vi.hoisted(() => ({ enfocar: vi.fn(), buscarMensaje: vi.fn(), ejecutar: undefined as (() => void) | undefined }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useRef: () => ({ current: { querySelector: efectos.buscarMensaje } }),
  useEffect: (ejecutar: () => void) => {
    efectos.ejecutar = ejecutar;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  efectos.buscarMensaje.mockReturnValue({ focus: efectos.enfocar });
});
function createPortalAtStep(step: PortalVerificacionStep): PortalVerificacionViewActions {
  return {
    open: true,
    loading: false,
    view: { paso: step },
    submitDocumento: vi.fn(),
    submitCodigo: vi.fn(),
    requestCodigoResend: vi.fn(),
    cancelVerificacion: vi.fn(),
    getSesion: vi.fn(),
    closePortal: vi.fn(),
  };
}
describe("foco del paso del portal de verificación", () => {
  it.each([PortalVerificacionStep.VINCULO, PortalVerificacionStep.FINISHED, PortalVerificacionStep.UNAVAILABLE])(
    "enfoca el mensaje al entrar en %s",
    (step) => {
      PortalVerificacionContent({ portal: createPortalAtStep(step) });
      efectos.ejecutar?.();
      expect(efectos.buscarMensaje).toHaveBeenCalledWith(PORTAL_STEP_FOCUS_SELECTOR);
      expect(efectos.enfocar).toHaveBeenCalledOnce();
    },
  );
  it.each([PortalVerificacionStep.DOCUMENTO, PortalVerificacionStep.CODIGO])("conserva el foco propio del formulario en %s", (step) => {
    PortalVerificacionContent({ portal: createPortalAtStep(step) });
    efectos.ejecutar?.();
    expect(efectos.enfocar).not.toHaveBeenCalled();
  });
});
