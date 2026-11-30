import { VerificacionWebButtonId } from "@/lib/enums/botones/verificacion-web-button-id";

export const VERIFICACION_WEB_LINK_TEXT =
  "Por tu seguridad, verifica tu identidad en el portal de Minsa Responde. Ingresa tu documento y el código de verificación únicamente en esa página.";
export const VERIFICACION_WEB_LINK_BUTTON_TEXT = "Verificar identidad";
export const VERIFICACION_WEB_WAIT_TEXT = "Continúa la verificación en el portal. No envíes tu documento ni el código por WhatsApp.";
export const VERIFICACION_WEB_UNAVAILABLE_TEXT =
  "No pudimos generar el enlace de verificación. Puedes solicitar otro enlace o cancelar este proceso.";
export const VERIFICACION_WEB_DISABLED_TEXT =
  "La verificación web no está disponible en este momento. Puedes cancelar el proceso desde WhatsApp.";
export const VERIFICACION_WEB_CANCELLATION_FAILED_TEXT =
  "No pudimos confirmar la cancelación. Puedes volver a intentarlo o solicitar otro enlace.";
export const VERIFICACION_WEB_VINCULO_FAILED_TEXT =
  "No pudimos confirmar la verificación en esta conversación. Puedes volver a intentarlo o solicitar otro enlace.";
export const VERIFICACION_WEB_NO_PENDING_REQUEST_TEXT =
  "Esta conversación no tiene una verificación pendiente. Continúa usando las opciones del chat.";
const VERIFICACION_WEB_CANCEL_TEXT = "Cancelar";
const VERIFICACION_WEB_RESEND_TEXT = "Enviar otro enlace";
export const VERIFICACION_WEB_BUTTONS = [
  { id: VerificacionWebButtonId.CANCEL, title: VERIFICACION_WEB_CANCEL_TEXT },
  { id: VerificacionWebButtonId.RESEND, title: VERIFICACION_WEB_RESEND_TEXT },
];
export const VERIFICACION_WEB_CANCEL_BUTTONS = VERIFICACION_WEB_BUTTONS.filter(({ id }) => id === VerificacionWebButtonId.CANCEL);
