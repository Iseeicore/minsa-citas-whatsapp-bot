import { PerimeterAction } from "@/lib/enums/perimeter-action";
import type { EntradaDurableEvent, EntradaDurableService } from "@/lib/types/whatsapp/entrada-durable.types";
import { sendFixedReply } from "@/lib/whatsapp/webhook/answer";
import type { WhatsAppValue, WhatsAppWebhookPayload } from "@/lib/whatsapp/webhook/payload";
import { screenWhatsAppMessage } from "@/lib/whatsapp/inbound/whatsapp-perimeter";

function splitEntradaDurableEvents(whatsappValue: WhatsAppValue): EntradaDurableEvent[] {
  const durableEvents: EntradaDurableEvent[] = [];
  for (const whatsappMessage of whatsappValue.messages ?? [])
    durableEvents.push({
      clave: `mensaje:${whatsappMessage.id}`,
      valor: {
        messages: [whatsappMessage],
        contacts: whatsappValue.contacts?.filter((contact) => contact.user_id === whatsappMessage.from_user_id),
      },
    });
  for (const messageStatus of whatsappValue.statuses ?? [])
    durableEvents.push({ clave: `estado:${messageStatus.id}:${messageStatus.status}`, valor: { statuses: [messageStatus] } });
  if (whatsappValue.user_id_update?.length)
    durableEvents.push({
      clave: `identidad:${JSON.stringify(whatsappValue.user_id_update)}`,
      valor: { user_id_update: whatsappValue.user_id_update },
    });
  return durableEvents;
}

async function persistEntradaDurableEvent(service: EntradaDurableService, durableEvent: EntradaDurableEvent): Promise<number> {
  const whatsappMessage = durableEvent.valor.messages?.[0];
  if (whatsappMessage) {
    const decision = await screenWhatsAppMessage(whatsappMessage);
    if (decision.action === PerimeterAction.DROP) return 0;
    if (decision.action === PerimeterAction.REJECT) {
      await sendFixedReply(whatsappMessage.from_user_id, decision.reply);
      return 0;
    }
  }
  await service.saveEntradaDurable(durableEvent.valor, durableEvent.clave);
  return 1;
}

export async function persistEntradaDurableWebhook(
  payload: WhatsAppWebhookPayload,
  entradaDurableService: EntradaDurableService,
): Promise<number> {
  let persistedCount = 0;
  const webhookChanges = (payload.entry ?? []).flatMap((webhookEntry) => webhookEntry.changes ?? []);
  for (const webhookChange of webhookChanges) {
    if (!webhookChange.value) continue;
    for (const durableEvent of splitEntradaDurableEvents(webhookChange.value))
      persistedCount += await persistEntradaDurableEvent(entradaDurableService, durableEvent);
  }
  return persistedCount;
}
