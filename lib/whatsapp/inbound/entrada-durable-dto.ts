import { z } from "zod";

const interactiveReplySchema = z.object({ id: z.string(), title: z.string().optional() }).passthrough();
const entradaDurableMessageSchema = z
  .object({
    id: z.string(),
    from_user_id: z.string(),
    from: z.string().optional(),
    timestamp: z.string(),
    type: z.string(),
    text: z.object({ body: z.string().optional() }).passthrough().optional(),
    image: z.object({ id: z.string().optional(), caption: z.string().optional() }).passthrough().optional(),
    audio: z.object({ id: z.string().optional() }).passthrough().optional(),
    document: z.object({ id: z.string().optional(), filename: z.string().optional() }).passthrough().optional(),
    location: z.object({ latitude: z.number().optional(), longitude: z.number().optional() }).passthrough().optional(),
    system: z
      .object({ type: z.string().optional(), user_id: z.string().optional(), previous_user_id: z.string().optional() })
      .passthrough()
      .optional(),
    interactive: z
      .object({ button_reply: interactiveReplySchema.optional(), list_reply: interactiveReplySchema.optional() })
      .passthrough()
      .optional(),
    context: z.object({ id: z.string().optional(), from: z.string().optional() }).passthrough().optional(),
  })
  .passthrough();

export const entradaDurableValueSchema = z
  .object({
    contacts: z
      .array(
        z
          .object({
            user_id: z.string(),
            wa_id: z.string().optional(),
            profile: z.object({ name: z.string().optional() }).passthrough().optional(),
          })
          .passthrough(),
      )
      .optional(),
    messages: z.array(entradaDurableMessageSchema).optional(),
    statuses: z.array(z.object({ id: z.string(), status: z.string() }).passthrough()).optional(),
    user_id_update: z
      .array(
        z
          .object({
            wa_id: z.string().optional(),
            user_id: z.object({ previous: z.string().optional(), current: z.string().optional() }).passthrough().optional(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();
