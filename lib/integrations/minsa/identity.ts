import type { ValidateUserResult, VerifyCodeResult } from "@/lib/integrations/minsa/types";
import { FAKE_BEARER, FAKE_CARNET_EXTRANJERIA, FAKE_DNI, FAKE_OTP, FAKE_TWOFA_ID } from "@/lib/integrations/minsa/fake-data";
import type { RawRow } from "@/lib/integrations/minsa/row-readers";
import { postSigned, isRealMinsaEnabled } from "@/lib/integrations/minsa/wire";
import { MinsaEndpoint } from "@/lib/enums/minsa-endpoint";
import { HttpStatus } from "@/lib/enums/http-status";
import type { TipoDocumento } from "@/lib/enums/tipo-documento";
import { ValidateUserStatus } from "@/lib/enums/validate-user-status";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import { isString, isRecord } from "@/lib/utils/type-guards";
import { logger } from "@/lib/observability/logger";
import { MINSA_NO_INSURANCE_CODE } from "@/lib/constants/minsa-error-codes";
import { parseJsonOr } from "@/lib/utils/safe-json";
import { readString } from "@/lib/utils/record-readers";

const FAKE_DOCUMENTS: readonly string[] = [FAKE_DNI, FAKE_CARNET_EXTRANJERIA];

const DOCUMENT_NOT_VALID_STATUSES: ReadonlySet<number> = new Set([
  HttpStatus.BAD_REQUEST,
  HttpStatus.NOT_FOUND,
  HttpStatus.UNPROCESSABLE_CONTENT,
]);
const CODE_INVALID_STATUSES: ReadonlySet<number> = new Set([
  HttpStatus.BAD_REQUEST,
  HttpStatus.UNAUTHORIZED,
  HttpStatus.UNPROCESSABLE_CONTENT,
]);

function rootAndData(endpoint: MinsaEndpoint, body: unknown): { root: RawRow; data: RawRow } | undefined {
  if (!isRecord(body)) {
    logger.error("minsa.contract_mismatch", { endpoint, reason: "body_not_object" });
    return undefined;
  }
  return { root: body, data: isRecord(body.data) ? body.data : {} };
}

async function minsaCodeOf(response: Response): Promise<string | undefined> {
  const body = parseJsonOr(await response.text(), null);
  return isRecord(body) ? readString(body, "code") : undefined;
}

function validityFlags(root: RawRow, data: RawRow): unknown[] {
  return [root.valido, root.success, data.valido, root.is_valid];
}

function parseValidateUser(body: unknown): ValidateUserResult {
  const parts = rootAndData(MinsaEndpoint.VALIDAR_USUARIO, body);
  if (!parts) return { status: ValidateUserStatus.ERROR };

  const flags = validityFlags(parts.root, parts.data);
  if (!flags.includes(true)) {
    if (flags.includes(false)) return { status: ValidateUserStatus.NOT_VALID };
    logger.error("minsa.contract_mismatch", { endpoint: MinsaEndpoint.VALIDAR_USUARIO, reason: "no_explicit_answer" });
    return { status: ValidateUserStatus.ERROR };
  }

  const twofaId = parts.root.twofa_id ?? parts.data.twofa_id;
  return isString(twofaId) ? { status: ValidateUserStatus.VALID, twofaId } : { status: ValidateUserStatus.ERROR };
}

function parseVerifyCode(body: unknown): VerifyCodeResult {
  const parts = rootAndData(MinsaEndpoint.VERIFICAR_CODIGO, body);
  if (!parts) return { status: VerifyCodeStatus.ERROR };
  if (parts.root.success === false) return { status: VerifyCodeStatus.INVALID };

  const token = parts.root.token ?? parts.data.token;
  if (parts.root.success === true && isString(token)) return { status: VerifyCodeStatus.VERIFIED, token };

  logger.error("minsa.contract_mismatch", {
    endpoint: MinsaEndpoint.VERIFICAR_CODIGO,
    reason: parts.root.success === true ? "token_missing" : "no_explicit_answer",
  });
  return { status: VerifyCodeStatus.ERROR };
}

export async function validateUser(
  numeroDocumento: string,
  tipoDocumento: TipoDocumento,
  signal?: AbortSignal,
): Promise<ValidateUserResult> {
  if (isRealMinsaEnabled()) {
    const response = await postSigned(
      MinsaEndpoint.VALIDAR_USUARIO,
      {
        numero_documento: numeroDocumento,
        tipo_documento: tipoDocumento,
        conversation_id: process.env.MINSA_CONVERSATION_ID_PLACEHOLDER,
      },
      signal,
    );

    if (DOCUMENT_NOT_VALID_STATUSES.has(response.status)) {
      return { status: ValidateUserStatus.NOT_VALID };
    }
    if (response.status === HttpStatus.FORBIDDEN && (await minsaCodeOf(response)) === MINSA_NO_INSURANCE_CODE) {
      return { status: ValidateUserStatus.NO_INSURANCE };
    }
    if (!response.ok) {
      return { status: ValidateUserStatus.ERROR };
    }

    return parseValidateUser(await response.json());
  }

  if (FAKE_DOCUMENTS.includes(numeroDocumento)) {
    return { status: ValidateUserStatus.VALID, twofaId: FAKE_TWOFA_ID };
  }
  return { status: ValidateUserStatus.NOT_VALID };
}

export async function verifyCode(twofaId: string, code: string, signal?: AbortSignal): Promise<VerifyCodeResult> {
  if (isRealMinsaEnabled()) {
    const response = await postSigned(
      MinsaEndpoint.VERIFICAR_CODIGO,
      {
        conversation_id: process.env.MINSA_CONVERSATION_ID_PLACEHOLDER,
        twofa_id: twofaId,
        code,
      },
      signal,
    );

    if (CODE_INVALID_STATUSES.has(response.status)) {
      return { status: VerifyCodeStatus.INVALID };
    }
    if (!response.ok) {
      return { status: VerifyCodeStatus.ERROR };
    }

    return parseVerifyCode(await response.json());
  }

  if (twofaId === FAKE_TWOFA_ID && code === FAKE_OTP) {
    return { status: VerifyCodeStatus.VERIFIED, token: FAKE_BEARER };
  }
  return { status: VerifyCodeStatus.INVALID };
}
