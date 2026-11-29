import { MenuChoice } from "@/lib/enums/menu-choice";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";

export const VERIFICACION_SERVICE_BY_PURPOSE: Readonly<Record<PropositoVerificacion, MenuChoice>> = {
  [PropositoVerificacion.CITA]: MenuChoice.AGENDAR_CITA,
  [PropositoVerificacion.REFERENCIAS]: MenuChoice.CONSULTAR_REFERENCIA,
};
