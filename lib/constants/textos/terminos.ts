import { TerminosButtonId } from "@/lib/enums/terminos-button-id";
import type { ConsentButtons } from "@/lib/fsm/core/types";

export const TERMINOS_VERSION = "2026-10-29";
export const TERMINOS_CONTENIDO = "";
export const TERMINOS_TITULO_TEXT = "Términos y condiciones";
export const TERMINOS_PROMPT_TEXT = "Antes de agendar tu cita, revisa y acepta los términos y condiciones.";
export const TERMINOS_PRIVACIDAD_WHATSAPP_TEXT =
  "Por WhatsApp solo recibimos tu número y los mensajes que nos envías para atenderte. Meta no comparte con el MINSA tu dirección IP.";
export const terminosWhatsappBodyText = (prompt: string): string => `${prompt}\n\n${TERMINOS_PRIVACIDAD_WHATSAPP_TEXT}`;
export const TERMINOS_VER_BUTTON_TEXT = "Ver términos";
export const TERMINOS_BUTTONS: ConsentButtons = [
  { id: TerminosButtonId.ACCEPT, title: "Acepto" },
  { id: TerminosButtonId.DECLINE, title: "No acepto" },
];
export const TERMINOS_CHECKBOX_LABEL = "Acepto los términos y condiciones";
export const TERMINOS_ACCEPT_LABEL = "Continuar";
export const TERMINOS_REOPEN_LABEL = "Revisar términos y condiciones";
export const TERMINOS_RECHAZADOS_TEXT =
  "Le informamos que no es posible registrar su cita sin la aceptación previa de los términos y condiciones del servicio. Si decide continuar con su solicitud en otro momento, no dude en contactarse nuevamente.";
