import { OTP_MAX_LENGTH, OTP_MIN_LENGTH } from "@/lib/constants/limits/identity";
import { TipoDocumento } from "@/lib/enums/tipo-documento";

export const PORTAL_CONNECTION_ERROR_TEXT = "No pudimos comunicarnos con el portal. Intenta nuevamente.";
export const PORTAL_TITLE_TEXT = "Verifica tu identidad";
export const PORTAL_VINCULO_TITLE_TEXT = "Confirma desde tu WhatsApp";
export const PORTAL_VINCULO_NOTICE_TEXT =
  "Si no reconoces este número, cancela la verificación. No compartas el enlace ni el mensaje de confirmación.";
export const PORTAL_UNAVAILABLE_TEXT = "No se pudo continuar con esta verificación. Regresa al bot y solicita otro enlace si es necesario.";
export const PORTAL_DOCUMENTO_INVALID_FORMAT_TEXT = "Revisa los dígitos y la longitud del documento seleccionado.";
export const PORTAL_CODIGO_INVALID_FORMAT_TEXT = `El código debe contener entre ${OTP_MIN_LENGTH} y ${OTP_MAX_LENGTH} dígitos.`;
export const PORTAL_CONTINUE_TEXT = "Continuar";
export const PORTAL_CONFIRM_CODIGO_TEXT = "Confirmar código";
export const PORTAL_RESEND_CODIGO_TEXT = "Enviar otro código";
export const PORTAL_RETURN_WHATSAPP_TEXT = "Confirmar en WhatsApp";
export const PORTAL_CANCEL_TEXT = "Cancelar verificación";
export const PORTAL_CLOSE_TEXT = "Cerrar";
export const PORTAL_RETRY_TEXT = "Reintentar";
export const PORTAL_PROCESSING_TEXT = "Procesando…";
export const PORTAL_DOCUMENTO_LABEL_TEXT = "Número de documento";
export const PORTAL_DOCUMENTO_TYPE_LABEL_TEXT = "Tipo de documento";
export const PORTAL_CODIGO_LABEL_TEXT = "Código de verificación";
export const PORTAL_REGISTRO_TEXT = "Crear o revisar mi cuenta en Minsa Digital";
export const PORTAL_SOURCE_PHONE_TEXT = "WhatsApp desde el que solicitaste la verificación:";
export const PORTAL_SOURCE_PHONE_UNAVAILABLE_TEXT =
  "No tenemos disponible el número de tu WhatsApp. Confirma únicamente desde el mismo chat en el que solicitaste este enlace.";
export const PORTAL_VINCULO_PHONE_UNAVAILABLE_NOTICE_TEXT =
  "Si no solicitaste este enlace en ese chat, cancela la verificación. No compartas el enlace ni el mensaje de confirmación.";
export const PORTAL_SESION_REQUIRED_TEXT = "Abre el enlace que te envió el bot para iniciar la verificación.";
export const PORTAL_DOCUMENTO_TYPES = [
  { value: TipoDocumento.DNI, label: "DNI" },
  { value: TipoDocumento.CARNET_EXTRANJERIA, label: "Carné de extranjería" },
] as const;
