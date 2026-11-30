import { getVerificacionWebService } from "@/lib/composition/verificacion-web";
import { getSession } from "@/lib/fsm/session/session-store";
import type { WhatsappVerificationOptions } from "@/lib/types/verificacion/custodia-verificacion-whatsapp.types";
import { assertEntradaDurableActive } from "@/lib/whatsapp/inbound/entrada-durable-context";
import { createCustodiaVerificacionWhatsapp } from "@/lib/whatsapp/webhook/custodia-verificacion-whatsapp";

const custodiaVerificacionWhatsapp = createCustodiaVerificacionWhatsapp({
  getSession: (sender) => getSession(sender),
  assertDurableEntry: assertEntradaDurableActive,
  purgeCompletedVerificacionCustody: (requestReference) => getVerificacionWebService().purgeCompletedVerificacionCustody(requestReference),
});

export const whatsappVerificationOptions: WhatsappVerificationOptions = { now: Date.now, custody: custodiaVerificacionWhatsapp };
