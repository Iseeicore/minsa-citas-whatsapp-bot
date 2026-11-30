import type { VerificacionServiceDirectory } from "@/lib/types/verificacion/verificacion-services.types";

export type VerificacionWebFlowDependencies = {
  isEnabled(): boolean;
  services: VerificacionServiceDirectory;
};
