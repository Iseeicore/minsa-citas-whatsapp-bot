import { NextRequest, NextResponse, after } from "next/server";
import type { WhatsAppWebhookPayload } from "@/lib/whatsapp/webhook/payload";
import { processValue } from "@/lib/whatsapp/webhook/process";
import { logger } from "@/lib/observability/logger";
import { apiError } from "@/lib/http/api-error";
import { ApiErrorCode } from "@/lib/enums/api-error-code";
import { HttpStatus } from "@/lib/enums/http-status";
import { parseJsonOr } from "@/lib/utils/safe-json";
import { isValidMetaSignature } from "@/lib/security/meta-signature";
import { isValidMetaVerifyToken } from "@/lib/security/meta-verify-token";
import { META_SIGNATURE_HEADER } from "@/lib/constants/meta-signature";
import { META_HUB_CHALLENGE_PARAM, META_HUB_MODE_PARAM, META_HUB_VERIFY_TOKEN_PARAM } from "@/lib/constants/meta-webhook-params";
import { MetaWebhookMode } from "@/lib/enums/meta-webhook-mode";
import { getEntradaDurableStartupState } from "@/lib/config/entrada-durable";
import { persistEntradaDurableWebhook } from "@/lib/whatsapp/webhook/entrada-durable";
import { drainEntradasDurables, getEntradaDurableService } from "@/lib/composition/entrada-durable";
import { mapErrorCause } from "@/lib/db/error-cause";
import { whatsappVerificationOptions } from "@/lib/composition/custodia-verificacion-whatsapp";

export const runtime = "nodejs";

export const maxDuration = 60;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get(META_HUB_MODE_PARAM);
  const verifyToken = searchParams.get(META_HUB_VERIFY_TOKEN_PARAM);
  const challenge = searchParams.get(META_HUB_CHALLENGE_PARAM);

  if (mode === MetaWebhookMode.SUBSCRIBE && isValidMetaVerifyToken(verifyToken)) {
    return new NextResponse(challenge ?? "", { status: HttpStatus.OK });
  }

  return apiError(ApiErrorCode.FORBIDDEN);
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();

  if (!isValidMetaSignature(rawBody, request.headers.get(META_SIGNATURE_HEADER))) {
    return apiError(ApiErrorCode.FORBIDDEN);
  }

  const parsed = parseJsonOr(rawBody, undefined);
  if (parsed === undefined) return apiError(ApiErrorCode.INVALID_BODY);
  const payload = parsed as WhatsAppWebhookPayload;

  if (getEntradaDurableStartupState()?.enabled) {
    try {
      await persistEntradaDurableWebhook(payload, getEntradaDurableService());
    } catch (error) {
      logger.error("webhook.durable_persistence_failed", { diagnostico: mapErrorCause(error).getDiagnostic() });
      return apiError(ApiErrorCode.INTERNAL);
    }
    after(async () => {
      try {
        await drainEntradasDurables();
      } catch (error) {
        logger.error("webhook.durable_acceleration_failed", { diagnostico: mapErrorCause(error).getDiagnostic() });
      }
    });
    return NextResponse.json({ received: true }, { status: HttpStatus.OK });
  }

  after(async () => {
    for (const entry of payload.entry ?? []) {
      try {
        for (const change of entry.changes ?? []) {
          if (change.value) {
            await processValue(change.value, whatsappVerificationOptions);
          }
        }
      } catch (error) {
        logger.error("webhook.entry_failed", { error });
      }
    }
  });

  return NextResponse.json({ received: true }, { status: HttpStatus.OK });
}
