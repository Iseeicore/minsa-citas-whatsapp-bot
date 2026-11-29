import { VERIFICACION_QUERY_KINDS } from "@/lib/constants/verificacion/consultas";
import { QueryKind } from "@/lib/enums/query-kind";
import { SessionChannel } from "@/lib/enums/session-channel";
import { SessionState } from "@/lib/enums/session-state";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionQueryField } from "@/lib/enums/verificacion/verificacion-query-field";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { VerificacionVinculoOutcome } from "@/lib/enums/verificacion/verificacion-vinculo-outcome";
import { DisabledServiceQueryError } from "@/lib/errors/disabled-service-query-error";
import { InvalidVerificacionQueryResultError } from "@/lib/errors/invalid-verificacion-query-result-error";
import { MissingSlotError } from "@/lib/errors/missing-slot-error";
import { UnhandledQueryKindError } from "@/lib/errors/unhandled-query-kind-error";
import type { QueryEffect, QueryResultEvent, Session } from "@/lib/fsm/core/types";
import {
  verificacionGeneracionSchema,
  verificacionPurposeSchema,
  verificacionQueryResultSchema,
  verificacionQueryTextSchema,
  verificacionResumeStateSchema,
} from "@/lib/fsm/core/verificacion-web-query-dto";
import { getSolicitudVerificacionReference } from "@/lib/fsm/session/solicitud-verificacion-slots";
import type { VerificacionQueryResult, VerificacionWebQueryDependencies } from "@/lib/types/verificacion/verificacion-web-query.types";
import type { VerificacionEmissionResult } from "@/lib/types/verificacion/verificacion-web-service.types";
import type { VerificacionVinculoResult } from "@/lib/types/verificacion/vinculo-verificacion-service.types";
import { isEnumMember } from "@/lib/utils/type-guards";
import { verificacionIdSchema } from "@/lib/verificacion/solicitud-id-dto";

export function isVerificacionQueryResultEvent(event: QueryResultEvent): event is QueryResultEvent & { result: VerificacionQueryResult } {
  return isEnumMember(QueryKind, event.queryKind) && VERIFICACION_QUERY_KINDS.has(event.queryKind);
}

function readVerificacionPurpose(query: QueryEffect): PropositoVerificacion {
  const parsedPurpose = verificacionPurposeSchema.safeParse(query.payload[VerificacionQueryField.PURPOSE]);
  if (!parsedPurpose.success) throw new MissingSlotError(VerificacionQueryField.PURPOSE, query.kind);
  return parsedPurpose.data;
}

function readVerificacionQueryText(query: QueryEffect, field: VerificacionQueryField): string {
  const parsedText = verificacionQueryTextSchema.safeParse(query.payload[field]);
  if (!parsedText.success) throw new MissingSlotError(field, query.kind);
  return parsedText.data;
}

function readVerificacionQueryId(query: QueryEffect, field: VerificacionQueryField): string {
  const parsedId = verificacionIdSchema.safeParse(query.payload[field]);
  if (!parsedId.success) throw new MissingSlotError(field, query.kind);
  return parsedId.data;
}

function issueLinkForQuery(
  dependencies: VerificacionWebQueryDependencies,
  query: QueryEffect,
  sender: string,
): Promise<VerificacionEmissionResult> {
  if (!dependencies.isVerificacionEnabled()) return Promise.resolve({ tipo: VerificacionEmissionOutcome.UNAVAILABLE });
  const proposito = readVerificacionPurpose(query);
  const owner = dependencies.services.forVerificationPurpose(proposito);
  if (!owner.isEnabled()) throw new DisabledServiceQueryError(query.kind, owner.id);
  const parsedResumeState = verificacionResumeStateSchema.safeParse(query.payload[VerificacionQueryField.RESUME_STATE]);
  if (!parsedResumeState.success) throw new MissingSlotError(VerificacionQueryField.RESUME_STATE, query.kind);
  const operationId =
    query.payload[VerificacionQueryField.OPERATION_ID] === undefined
      ? undefined
      : readVerificacionQueryId(query, VerificacionQueryField.OPERATION_ID);
  return dependencies.verificacionService.issueVerificacionLink({
    waId: sender,
    proposito,
    estadoReanudacion: parsedResumeState.data,
    ...(operationId ? { operacionId: operationId } : {}),
  });
}

function cancelSolicitudForQuery(dependencies: VerificacionWebQueryDependencies, query: QueryEffect, sender: string) {
  const proposito = readVerificacionPurpose(query);
  const parsedGeneracion = verificacionGeneracionSchema.safeParse(query.payload[VerificacionQueryField.GENERATION]);
  if (!parsedGeneracion.success) throw new MissingSlotError(VerificacionQueryField.GENERATION, query.kind);
  return dependencies.verificacionService.cancelVerificacionRequest({
    waId: sender,
    proposito,
    generacion: parsedGeneracion.data,
    solicitudId: readVerificacionQueryId(query, VerificacionQueryField.REQUEST_ID),
    operacionId: readVerificacionQueryId(query, VerificacionQueryField.OPERATION_ID),
  });
}

function confirmVinculoForQuery(
  dependencies: VerificacionWebQueryDependencies,
  query: QueryEffect,
  session: Session,
  sender: string,
): Promise<VerificacionVinculoResult> {
  if (
    !dependencies.isVerificacionEnabled() ||
    session.state !== SessionState.CITA_AWAITING_WEB_VERIFICATION ||
    session.channel !== SessionChannel.WHATSAPP ||
    !dependencies.isPersistenceEnabled() ||
    !dependencies.vinculoService
  )
    return Promise.resolve({ tipo: VerificacionVinculoOutcome.REJECTED });
  const solicitudReference = getSolicitudVerificacionReference(session, sender);
  if (!solicitudReference) return Promise.resolve({ tipo: VerificacionVinculoOutcome.REJECTED });
  const owner = dependencies.services.forVerificationPurpose(solicitudReference.proposito);
  if (!owner.isEnabled()) throw new DisabledServiceQueryError(query.kind, owner.id);
  return dependencies.vinculoService.confirmVinculoVerificacion({
    ...solicitudReference,
    nonce: readVerificacionQueryText(query, VerificacionQueryField.NONCE),
  });
}

async function resolveVerificacionQuery(
  dependencies: VerificacionWebQueryDependencies,
  query: QueryEffect,
  session: Session,
  sender: string,
): Promise<VerificacionQueryResult> {
  const queryResult = await executeVerificacionQuery(dependencies, query, session, sender);
  const parsedResult = verificacionQueryResultSchema.safeParse(queryResult);
  if (!parsedResult.success) throw new InvalidVerificacionQueryResultError();
  return parsedResult.data;
}

async function executeVerificacionQuery(
  dependencies: VerificacionWebQueryDependencies,
  query: QueryEffect,
  session: Session,
  sender: string,
) {
  const canQuery = session.channel === SessionChannel.WHATSAPP && dependencies.isPersistenceEnabled();
  const resolvers: Record<VerificacionQueryResult["consulta"], () => Promise<VerificacionQueryResult>> &
    Partial<Record<QueryEffect["kind"], () => Promise<VerificacionQueryResult>>> = {
    [QueryKind.CONFIRM_VERIFICACION_VINCULO]: async () => ({
      consulta: QueryKind.CONFIRM_VERIFICACION_VINCULO,
      resultado: await confirmVinculoForQuery(dependencies, query, session, sender),
    }),
    [QueryKind.ISSUE_VERIFICACION_WEB]: async () => ({
      consulta: QueryKind.ISSUE_VERIFICACION_WEB,
      resultado: canQuery ? await issueLinkForQuery(dependencies, query, sender) : { tipo: VerificacionEmissionOutcome.UNAVAILABLE },
    }),
    [QueryKind.CANCEL_VERIFICACION_WEB]: async () => ({
      consulta: QueryKind.CANCEL_VERIFICACION_WEB,
      resultado: canQuery ? await cancelSolicitudForQuery(dependencies, query, sender) : VerificacionSolicitudOutcome.NOT_ALLOWED,
    }),
  };
  const resolveQuery = resolvers[query.kind];
  if (!resolveQuery) throw new UnhandledQueryKindError(query.kind);
  return resolveQuery();
}

export function createVerificacionWebQuery(dependencies: VerificacionWebQueryDependencies) {
  return {
    resolveVerificacionQuery: (query: QueryEffect, session: Session, sender: string) =>
      resolveVerificacionQuery(dependencies, query, session, sender),
  };
}
