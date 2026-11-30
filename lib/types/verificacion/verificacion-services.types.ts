import type { MenuChoice } from "@/lib/enums/menu-choice";
import type { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";

export interface VerificacionServiceDirectory {
  forVerificationPurpose(purpose: PropositoVerificacion): {
    id: MenuChoice;
    isEnabled(): boolean;
    disabledReply(): string;
  };
}
