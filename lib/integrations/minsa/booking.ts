import { logger } from "@/lib/observability/logger";
import type { BookAppointmentParams, BookAppointmentResult } from "@/lib/integrations/minsa/types";
import { minsaDigitalUrl, postWithBearer, isRealMinsaEnabled } from "@/lib/integrations/minsa/wire";
import { MinsaEndpoint } from "@/lib/enums/minsa-endpoint";
import { ACTIVE_CITA_MESSAGE, ALREADY_HAS_APPOINTMENT_MESSAGE, MINSA_ERROR_CODE } from "@/lib/constants/regex/integrations";
import { MINSA_WEEKLY_LIMIT_CODE } from "@/lib/constants/minsa-error-codes";
import { BookingStatus } from "@/lib/enums/booking-status";
import { stringOrUndefined } from "@/lib/utils/text-values";
import { parseJsonOr } from "@/lib/utils/safe-json";
import { isRecord } from "@/lib/utils/type-guards";
import { BOOKING_LOG_BODY_LIMIT, NETWORK_FAILURE_STATUS } from "@/lib/constants/limits/minsa";
import { HttpStatus } from "@/lib/enums/http-status";
import { isServerErrorStatus } from "@/lib/utils/http-status";

const UNPARSABLE_BODY = Symbol("unparsable_body");

function minsaMessageOf(body: string): string | undefined {
  const parsed = parseJsonOr(body, null) as { message?: unknown } | null;
  return stringOrUndefined(parsed?.message);
}

function minsaErrorCodeOf(message: string): string | undefined {
  return MINSA_ERROR_CODE.exec(message)?.[1];
}

function businessRejectionOf(message: string): BookingStatus.WEEKLY_LIMIT | BookingStatus.ALREADY_HAS_APPOINTMENT | undefined {
  if (minsaErrorCodeOf(message) === MINSA_WEEKLY_LIMIT_CODE) return BookingStatus.WEEKLY_LIMIT;
  if (ALREADY_HAS_APPOINTMENT_MESSAGE.test(message)) return BookingStatus.ALREADY_HAS_APPOINTMENT;
  return undefined;
}

function logBookingFailure(params: BookAppointmentParams, httpStatus: number, body: string): void {
  logger.error("minsa.book_appointment.failed", {
    endpoint: MinsaEndpoint.CITAS,
    status: httpStatus,
    minsaMessage: minsaMessageOf(body),
    response: body.slice(0, BOOKING_LOG_BODY_LIMIT),
    payload: {
      codigoRenipress: params.codigoRenipress,
      codigoUps: params.codigoUps,
      fechaCita: params.fechaCita,
      horaCita: params.horaCita,
      referenciaId: params.referenciaId,
      canal: params.canal,
    },
  });
}

function postBooking(params: BookAppointmentParams, bearer: string): Promise<Response> {
  return postWithBearer(
    MinsaEndpoint.CITAS,
    {
      codigo_renipress: params.codigoRenipress,
      codigo_ups: params.codigoUps,
      fecha_cita: params.fechaCita,
      hora_cita: params.horaCita,
      numero_documento_paciente: params.numeroDocumentoPaciente,
      ...(params.referenciaId ? { referencia_id: params.referenciaId } : {}),
      canal: params.canal,
    },
    bearer,
  );
}

export async function bookAppointment(params: BookAppointmentParams, bearer: string): Promise<BookAppointmentResult> {
  if (isRealMinsaEnabled()) {
    let response: Response;
    try {
      response = await postBooking(params, bearer);
    } catch (error: unknown) {
      logger.error("minsa.book_appointment.failed", { endpoint: MinsaEndpoint.CITAS, status: NETWORK_FAILURE_STATUS, error });
      return { status: BookingStatus.UNAVAILABLE };
    }
    if (response.status === HttpStatus.UNAUTHORIZED) return { status: BookingStatus.UNAUTHORIZED };

    let rawBody: string;
    try {
      rawBody = await response.text();
    } catch (error: unknown) {
      logger.error("minsa.book_appointment.failed", { endpoint: MinsaEndpoint.CITAS, status: response.status, error });
      return { status: BookingStatus.ERROR };
    }

    const minsaMessage = minsaMessageOf(rawBody);
    const rejection = minsaMessage ? businessRejectionOf(minsaMessage) : undefined;
    if (minsaMessage && rejection) {
      logger.warn("minsa.booking_rejected", {
        endpoint: MinsaEndpoint.CITAS,
        httpStatus: response.status,
        minsaCode: minsaErrorCodeOf(minsaMessage),
        minsaMessage,
      });
      return { status: rejection, message: minsaMessage };
    }

    if (minsaMessage && ACTIVE_CITA_MESSAGE.test(minsaMessage)) {
      return { status: BookingStatus.DUPLICATE, message: minsaMessage };
    }

    if (isServerErrorStatus(response.status)) {
      logBookingFailure(params, response.status, rawBody);
      return { status: BookingStatus.UNAVAILABLE };
    }

    if (!response.ok) {
      logBookingFailure(params, response.status, rawBody);
      return { status: BookingStatus.ERROR };
    }

    const body = parseJsonOr(rawBody, UNPARSABLE_BODY);
    if (body === UNPARSABLE_BODY) {
      logBookingFailure(params, response.status, rawBody);
      return { status: BookingStatus.ERROR };
    }

    const message = isRecord(body) ? stringOrUndefined(body.message) : undefined;
    const url = isRecord(body) && isRecord(body.data) ? stringOrUndefined(body.data.url) : undefined;
    if (url) return { status: BookingStatus.BOOKED, url, message };

    logBookingFailure(params, response.status, rawBody);
    return { status: BookingStatus.REJECTED, message };
  }

  return {
    status: BookingStatus.BOOKED,
    url: minsaDigitalUrl("/citas/confirmacion/FAKE123") ?? "",
    message: "Cita registrada correctamente",
  };
}
