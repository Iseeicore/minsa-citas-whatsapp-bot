import { resolveDistritoAiDetailed } from "@/lib/fsm/parsing/ai/distrito";
import { resolveFechaAi, type FechaAiOption } from "@/lib/fsm/parsing/ai/fecha";
import { analyzeMainMenuIntent } from "@/lib/fsm/parsing/ai/main-menu-intent";
import { extractSelectionHints } from "@/lib/fsm/parsing/ai/selection-hints";
import { analyzeFotoIntent } from "@/lib/fsm/parsing/ai/incidencia-foto-intent";
import { configuredLlmProvider, lookupLlmClient } from "@/lib/fsm/parsing/ai/llm-registry";
import { handle } from "@/lib/fsm/core/handlers";
import { isQueryEffect } from "@/lib/fsm/core/handlers-shared";
import { bookAppointment } from "@/lib/integrations/minsa/booking";
import { waitBeforeBookingRetry } from "@/lib/integrations/minsa/booking-retry";
import { listEspecialidades, listEstablecimientos, listFechas, listHoras, searchUbigeo } from "@/lib/integrations/minsa/catalog";
import { formatFechaForApi, formatHoraCita } from "@/lib/integrations/minsa/format";
import { CANAL_CITA_MINSA_POR_CANAL } from "@/lib/constants/canal-cita-minsa";
import { withoutTodayIfNoHorasLeft } from "@/lib/fsm/flows/cita/steps/fecha/today-availability";
import { validateUser, verifyCode } from "@/lib/integrations/minsa/identity";
import type { TipoDocumento } from "@/lib/enums/tipo-documento";
import { listReferences } from "@/lib/integrations/minsa/references";
import { traceTurn, type TurnTrace } from "@/lib/observability/tracer";
import type { ExternalService } from "@/lib/observability/types";
import { getSession, saveSession } from "@/lib/fsm/session/session-store";
import { withTurnLock, type TurnLock } from "@/lib/fsm/session/turn-lock";
import { serviceCatalog } from "@/lib/services/service-catalog";
import type { BotService } from "@/lib/services/bot-service";
import { QueryKind } from "@/lib/enums/query-kind";
import type {
  HandleEvent,
  HandlerResult,
  InboundEvent,
  InteractiveTracking,
  QueryEffect,
  QueryEffectKind,
  QueryResultEvent,
  SendEffect,
  SendOutcome,
  Session,
} from "@/lib/fsm/core/types";
import { SlotKey } from "@/lib/enums/slot-key";
import { SessionState } from "@/lib/enums/session-state";
import { InternalEventType } from "@/lib/enums/internal-event-type";
import {
  payloadText,
  requirePayloadChannel,
  requirePayloadDocumentos,
  requirePayloadFlujo,
  requirePayloadText,
  requireSlotText,
} from "@/lib/fsm/core/slot-readers";
import { VerifyCodeStatus } from "@/lib/enums/verify-code-status";
import { saveDniVerificado } from "@/lib/usuario/dni-verificado";
import { getDniVerificadoStore } from "@/lib/composition/stores";
import type { ConsultaIncidencia } from "@/lib/types/consulta-incidencia.types";
import { ResultadoIntentoConsulta } from "@/lib/enums/resultado-intento-consulta";
import { MissingSlotError } from "@/lib/errors/missing-slot-error";
import { isFiniteNumber } from "@/lib/utils/type-guards";
import { ConsultaPayloadKey } from "@/lib/enums/consulta-payload-key";
import { MAX_PASSES } from "@/lib/constants/limits/engine";
import { MultipleQueryEffectsError } from "@/lib/errors/multiple-query-effects-error";
import { MaxPassesExceededError } from "@/lib/errors/max-passes-exceeded-error";
import { UnhandledQueryKindError } from "@/lib/errors/unhandled-query-kind-error";
import { DisabledServiceQueryError } from "@/lib/errors/disabled-service-query-error";
import { logger } from "@/lib/observability/logger";
import { tail } from "@/lib/observability/mask";
import {
  acceptTap,
  consumeOnStateChange,
  isStaleTap,
  readInteractiveTracking,
  trackDelivery,
  withInteractiveTracking,
} from "@/lib/fsm/core/interactive-reply";

export type TurnResult = {
  sent: SendEffect[];
  session: Session;
};

export type TurnHooks = {
  onBeforeEffect?(): Promise<void>;
  onSend(effect: SendEffect): Promise<SendOutcome>;
  onWaitingForQuery(): Promise<void>;
  onAccepted?(): Promise<void>;
};

const FRESH_SESSION: Session = { state: SessionState.MAIN_MENU, slots: {}, counters: {} };

export function runTurn(from: string, event: InboundEvent, hooks?: TurnHooks): Promise<TurnResult> {
  return withTurnLock(from, () => runTurnUnlocked(from, event, hooks));
}

export function createRunTurn(lock: TurnLock) {
  return (from: string, event: InboundEvent): Promise<TurnResult> => lock(from, () => runTurnUnlocked(from, event));
}

export async function runTurnUnlocked(from: string, event: InboundEvent, hooks?: TurnHooks, start?: HandlerResult): Promise<TurnResult> {
  const session = start ? FRESH_SESSION : await getSession(from);

  if (isStaleTap(session, event)) {
    logger.info("inbound.stale_tap", { waId: tail(from), type: event.type, state: session.state, channel: event.channel });
    return { sent: [], session };
  }
  if (hooks?.onAccepted) await hooks.onAccepted();

  return traceTurn(from, event, session, async (trace) => {
    const sent: SendEffect[] = [];
    let currentEvent: HandleEvent = event;
    let currentSession = session;
    const startTracking = readInteractiveTracking(session.slots);
    let tracking = acceptTap(startTracking, event);

    for (let pass = 1; pass <= MAX_PASSES; pass++) {
      const result = pass === 1 && start ? start : handle(currentSession, currentEvent);
      currentSession = result.session;
      for (const note of result.notes ?? []) trace.note(note);

      const queries = result.effects.filter(isQueryEffect);
      const sends = result.effects.filter((effect): effect is SendEffect => !isQueryEffect(effect));
      await persistTurnCheckpoint(from, result, { queries, sends, tracking }, hooks);
      sent.push(...sends);
      tracking = await deliverTurnEffects(sends, tracking, hooks, trace);

      if (queries.length === 0) {
        return completeTurn(from, { session: currentSession, initialState: session.state, sent, startTracking, tracking }, hooks, trace);
      }
      if (queries.length > 1) {
        throw new MultipleQueryEffectsError(queries.length);
      }

      const [queryEffect] = queries;
      const queryResult = await executeTurnQuery(queryEffect, currentSession, from, { hooks, trace, channel: event.channel });

      const resultEvent: QueryResultEvent = {
        from,
        type: InternalEventType.QUERY_RESULT,
        queryKind: queryEffect.kind,
        result: queryResult,
        channel: event.channel,
      };
      currentEvent = resultEvent;
    }

    throw new MaxPassesExceededError(MAX_PASSES);
  });
}

function shouldPersistBeforeSend(result: HandlerResult, queries: QueryEffect[], sends: SendEffect[]): boolean {
  return queries.length === 0 && result.persistBeforeSend === true && sends.length > 0;
}

async function persistTurnCheckpoint(
  from: string,
  result: HandlerResult,
  delivery: { queries: QueryEffect[]; sends: SendEffect[]; tracking: InteractiveTracking },
  hooks: TurnHooks | undefined,
): Promise<void> {
  if (!shouldPersistBeforeSend(result, delivery.queries, delivery.sends)) return;
  await hooks?.onBeforeEffect?.();
  await saveSession(from, withInteractiveTracking(result.session, delivery.tracking));
}

async function completeTurn(
  from: string,
  turn: TurnResult & { initialState: Session["state"]; startTracking: InteractiveTracking; tracking: InteractiveTracking },
  hooks: TurnHooks | undefined,
  trace: Pick<TurnTrace, "complete">,
): Promise<TurnResult> {
  const settled = consumeOnStateChange(turn.startTracking, turn.tracking, turn.session.state !== turn.initialState);
  const session = withInteractiveTracking(turn.session, settled);
  await hooks?.onBeforeEffect?.();
  await saveSession(from, session);
  trace.complete({ session, sentCount: turn.sent.length });
  return { sent: turn.sent, session };
}

async function executeTurnQuery(
  queryEffect: QueryEffect,
  session: Session,
  from: string,
  execution: { hooks: TurnHooks | undefined; trace: TurnTrace; channel: InboundEvent["channel"] },
): Promise<unknown> {
  await execution.hooks?.onWaitingForQuery();
  await execution.hooks?.onBeforeEffect?.();
  return execution.trace.external(serviceFor(queryEffect.kind), queryEffect.kind, () =>
    resolveQuery(queryEffect, session, from, execution.channel),
  );
}

async function deliverTurnEffects(
  sends: SendEffect[],
  tracking: InteractiveTracking,
  hooks: TurnHooks | undefined,
  trace: Parameters<typeof trackDelivery>[0],
): Promise<InteractiveTracking> {
  if (!hooks) return tracking;
  let deliveredTracking = tracking;
  for (const effect of sends) {
    await hooks.onBeforeEffect?.();
    deliveredTracking = trackDelivery(trace, deliveredTracking, effect, await hooks.onSend(effect));
  }
  return deliveredTracking;
}

const ACEPTACION_QUERY_KINDS: ReadonlySet<QueryEffectKind> = new Set([
  QueryKind.CONSULTAR_ACEPTACION_TERMINOS,
  QueryKind.REGISTRAR_ACEPTACION_TERMINOS,
]);

function ownerOf(effect: QueryEffect): BotService | undefined {
  if (!ACEPTACION_QUERY_KINDS.has(effect.kind)) return serviceCatalog.forQuery(effect.kind);
  return serviceCatalog.forFlujoAceptacion(requirePayloadFlujo(effect.payload, effect.kind));
}

function serviceFor(kind: QueryEffect["kind"]): ExternalService {
  switch (kind) {
    case QueryKind.INCIDENCIA_REGISTER:
    case QueryKind.CONSULTAR_INCIDENCIA:
    case QueryKind.CONSULTA_CUPO_DIARIO:
    case QueryKind.CONSULTA_REINTENTOS_AGOTADOS:
    case QueryKind.BUSCAR_ESTABLECIMIENTO:
    case QueryKind.CONSULTAR_ACEPTACION_TERMINOS:
    case QueryKind.REGISTRAR_ACEPTACION_TERMINOS:
    case QueryKind.ISSUE_VERIFICACION_WEB:
    case QueryKind.CANCEL_VERIFICACION_WEB:
    case QueryKind.CONFIRM_VERIFICACION_VINCULO:
      return "database";
    case QueryKind.ANALYZE_MAIN_MENU_INTENT:
    case QueryKind.RESOLVE_DISTRITO_AI:
    case QueryKind.RESOLVE_FECHA_AI:
    case QueryKind.EXTRACT_SELECTION_HINTS:
    case QueryKind.ANALYZE_INCIDENCIA_FOTO_INTENT:
      return configuredLlmProvider();
    default:
      return "minsa";
  }
}

function toConsultaIncidencia(effect: QueryEffect): ConsultaIncidencia {
  const codigo = requirePayloadText(effect.payload, ConsultaPayloadKey.CODIGO, effect.kind);
  const establecimientoId = effect.payload[ConsultaPayloadKey.ESTABLECIMIENTO_ID];
  if (!isFiniteNumber(establecimientoId) || !Number.isInteger(establecimientoId)) {
    throw new MissingSlotError(ConsultaPayloadKey.ESTABLECIMIENTO_ID, effect.kind);
  }
  if (effect.payload[ConsultaPayloadKey.ANONIMA] === true) return { codigo, establecimientoId, esAnonimo: true };
  return { codigo, establecimientoId, esAnonimo: false, dni: requirePayloadText(effect.payload, ConsultaPayloadKey.DNI, effect.kind) };
}

async function resolveQuery(effect: QueryEffect, session: Session, from: string, channel: InboundEvent["channel"]): Promise<unknown> {
  const bearer = () => requireSlotText(session.slots, SlotKey.CITA_BEARER, effect.kind);
  const required = (key: string) => requirePayloadText(effect.payload, key, effect.kind);

  const owner = ownerOf(effect);
  if (owner && !owner.isEnabled()) throw new DisabledServiceQueryError(effect.kind, owner.id);

  switch (effect.kind) {
    case QueryKind.CONFIRM_VERIFICACION_VINCULO:
    case QueryKind.ISSUE_VERIFICACION_WEB:
    case QueryKind.CANCEL_VERIFICACION_WEB: {
      const { getVerificacionWebQuery } = await import("@/lib/composition/verificacion-web-query");
      return getVerificacionWebQuery().resolveVerificacionQuery(effect, session, from);
    }

    case QueryKind.INCIDENCIA_REGISTER: {
      const [{ registrarIncidencia }, { crearAlmacenEvidencias }] = await Promise.all([
        import("@/lib/recepcion/servicio"),
        import("@/lib/recepcion/imagenes/almacen"),
      ]);
      return registrarIncidencia(effect.payload.submission, crearAlmacenEvidencias());
    }

    case QueryKind.CONSULTAR_INCIDENCIA: {
      const canal = requirePayloadChannel(effect.payload, effect.kind);
      const consulta = toConsultaIncidencia(effect);
      const [{ consultarIncidencia }, { getCupoDiarioStore }] = await Promise.all([
        import("@/lib/recepcion/consulta"),
        import("@/lib/composition/stores"),
      ]);
      return consultarIncidencia(consulta, { identificador: from, canal }, getCupoDiarioStore());
    }

    case QueryKind.CONSULTA_CUPO_DIARIO: {
      const [{ countIntentosDelDia }, { getCupoDiarioStore }] = await Promise.all([
        import("@/lib/consulta/cupo-diario"),
        import("@/lib/composition/stores"),
      ]);
      return countIntentosDelDia(from, getCupoDiarioStore());
    }

    case QueryKind.CONSULTA_REINTENTOS_AGOTADOS: {
      const canal = requirePayloadChannel(effect.payload, effect.kind);
      const [{ saveIntentoConsulta }, { getCupoDiarioStore }] = await Promise.all([
        import("@/lib/consulta/cupo-diario"),
        import("@/lib/composition/stores"),
      ]);
      return saveIntentoConsulta(
        { identificador: from, canal, resultado: ResultadoIntentoConsulta.REINTENTOS_AGOTADOS },
        getCupoDiarioStore(),
      );
    }

    case QueryKind.REGISTRAR_ACEPTACION_TERMINOS: {
      const [{ saveAceptacionTerminos }, { getAceptacionTerminosStore }] = await Promise.all([
        import("@/lib/terminos/aceptacion-terminos"),
        import("@/lib/composition/stores"),
      ]);
      return saveAceptacionTerminos(
        {
          waId: from,
          canal: requirePayloadChannel(effect.payload, effect.kind),
          flujo: requirePayloadFlujo(effect.payload, effect.kind),
          documentos: requirePayloadDocumentos(effect.payload, effect.kind),
        },
        getAceptacionTerminosStore(),
      );
    }

    case QueryKind.CONSULTAR_ACEPTACION_TERMINOS: {
      const [{ findAceptacionTerminos }, { getAceptacionTerminosStore }] = await Promise.all([
        import("@/lib/terminos/aceptacion-terminos"),
        import("@/lib/composition/stores"),
      ]);
      return findAceptacionTerminos(
        {
          waId: from,
          flujo: requirePayloadFlujo(effect.payload, effect.kind),
          documentos: requirePayloadDocumentos(effect.payload, effect.kind),
        },
        getAceptacionTerminosStore(),
      );
    }

    case QueryKind.VALIDATE_USER:
      return validateUser(required("numeroDocumento"), effect.payload.tipoDocumento as TipoDocumento);

    case QueryKind.VERIFY_CODE: {
      const verified = await verifyCode(required("twofaId"), required("code"));
      if (verified.status === VerifyCodeStatus.VERIFIED)
        await saveDniVerificado(from, payloadText(effect.payload, "numeroDocumento"), getDniVerificadoStore());
      return verified;
    }

    case QueryKind.ANALYZE_MAIN_MENU_INTENT:
      return analyzeMainMenuIntent(payloadText(effect.payload, "text"), lookupLlmClient());

    case QueryKind.RESOLVE_DISTRITO_AI:
      return resolveDistritoAiDetailed(
        payloadText(effect.payload, "distritoText"),
        effect.payload.contextText as string | undefined,
        lookupLlmClient(),
      );

    case QueryKind.RESOLVE_FECHA_AI:
      return resolveFechaAi(
        payloadText(effect.payload, "text"),
        payloadText(effect.payload, "today"),
        (effect.payload.options as FechaAiOption[] | undefined) ?? [],
        lookupLlmClient(),
      );

    case QueryKind.EXTRACT_SELECTION_HINTS:
      return extractSelectionHints(payloadText(effect.payload, "step"), payloadText(effect.payload, "text"), lookupLlmClient());

    case QueryKind.SEARCH_UBIGEO:
      return searchUbigeo(required("departamento"), required("provincia"), required("distrito"), bearer());

    case QueryKind.LIST_ESPECIALIDADES:
      return listEspecialidades(required("ubigeo"), bearer());

    case QueryKind.LIST_ESTABLECIMIENTOS:
      return listEstablecimientos(required("especialidadId"), required("ubigeo"), bearer(), Number(effect.payload.page ?? 1));

    case QueryKind.LIST_FECHAS: {
      const codEess = required("codEess");
      const especialidadId = required("especialidadId");
      const token = bearer();
      return withoutTodayIfNoHorasLeft(await listFechas(codEess, especialidadId, token), (fecha) =>
        listHoras(codEess, especialidadId, fecha, token),
      );
    }

    case QueryKind.LIST_HORAS:
      return listHoras(required("codEess"), required("especialidadId"), formatFechaForApi(required("fecha")), bearer());

    case QueryKind.BOOK_APPOINTMENT:
      if (isFiniteNumber(effect.payload.retryAttempt)) await waitBeforeBookingRetry(effect.payload.retryAttempt);
      return bookAppointment(
        {
          codigoRenipress: required("codigoRenipress"),
          codigoUps: required("codigoUps"),
          fechaCita: formatFechaForApi(required("fechaCita")),
          horaCita: formatHoraCita(required("horaInicio")),
          numeroDocumentoPaciente: required("numeroDocumentoPaciente"),
          ...(effect.payload.referenciaId ? { referenciaId: String(effect.payload.referenciaId) } : {}),
          canal: CANAL_CITA_MINSA_POR_CANAL[channel],
        },
        bearer(),
      );

    case QueryKind.LIST_REFERENCES:
      return listReferences(required("numeroDocumento"), required("tipoDocumento"), bearer());

    case QueryKind.ANALYZE_INCIDENCIA_FOTO_INTENT:
      return analyzeFotoIntent(payloadText(effect.payload, "text"), lookupLlmClient());

    case QueryKind.BUSCAR_ESTABLECIMIENTO: {
      const { buscarEstablecimiento } = await import("@/lib/establecimientos/buscar");
      return buscarEstablecimiento(effect.payload);
    }

    default:
      throw new UnhandledQueryKindError(effect.kind);
  }
}

export type { InboundEvent };
