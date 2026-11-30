import type { TurnNote } from "@/lib/observability/types";
import type { ReferenciaListaDetalle } from "@/lib/types/referencia-lista-detalle";
import type { DocumentoApartado } from "@/lib/types/aceptacion-terminos.types";
import { SendType } from "@/lib/enums/send-type";
import { SlotKey } from "@/lib/enums/slot-key";
import { CounterKey } from "@/lib/enums/counter-key";
import type { SessionState } from "@/lib/enums/session-state";
import type { InternalEventType } from "@/lib/enums/internal-event-type";
import type { MediaFailure } from "@/lib/enums/media-failure";
import type { InboundMediaKind } from "@/lib/enums/inbound-media-kind";
import type { SendOutcomeKind } from "@/lib/enums/send-outcome-kind";
import type { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";

export type SlotValue = string | number | boolean | null;

export type SlotTypes = {
  [SlotKey.CITA_HORA_CONFIRM_ID]: string;
  [SlotKey.CITA_HORA_RESERVA]: string;
  [SlotKey.CITA_ESPECIALIDAD_ID]: string;
  [SlotKey.CITA_BEARER]: string;
  [SlotKey.CITA_VERIFICACION_SOLICITUD_ID]: string;
  [SlotKey.CITA_VERIFICACION_OPERACION_ID]: string;
  [SlotKey.CITA_VERIFICACION_PROPOSITO]: PropositoVerificacion;
  [SlotKey.CITA_VERIFICACION_GENERACION]: number;
  [SlotKey.CITA_DISTRITO]: string;
  [SlotKey.CITA_COD_EESS]: string;
  [SlotKey.INITIAL_MESSAGE_TEXT]: string;
  [SlotKey.CITA_FECHA]: string;
  [SlotKey.CITA_RESUME_STATE]: string;
  [SlotKey.INCIDENCIA_RESUME_STATE]: string;
  [SlotKey.CITA_UBIGEO]: string;
  [SlotKey.CITA_DNI]: string | null;
  [SlotKey.CITA_HORA_CONFIRM_ONLY]: string;
  [SlotKey.CITA_EXIT_RESUME_STATE]: string;
  [SlotKey.CITA_ESPECIALIDAD_NOMBRE]: string;
  [SlotKey.CITA_DEPARTAMENTO]: string;
  [SlotKey.CITA_ESPECIALIDAD_HINT_TEXT]: string;
  [SlotKey.CITA_DISTRITO_HINT_TEXT]: string;
  [SlotKey.CITA_PROVINCIA]: string;
  [SlotKey.CITA_FECHAS_DESCARTADAS]: string;
  [SlotKey.CITA_ESTABLECIMIENTO_HINT_TEXT]: string;
  [SlotKey.CITA_HORA_CHOICE_A]: string;
  [SlotKey.CITA_DNI_PENDING]: string;
  [SlotKey.DESCRIPCION_INCIDENCIA]: string;
  [SlotKey.CITA_HORAS_DIA]: string;
  [SlotKey.CITA_DEMO_REFERENCIA_CODIGO]: string;
  [SlotKey.CITA_DEMO_HORA_ID]: string;
  [SlotKey.CITA_SELECTION_STEP]: string;
  [SlotKey.CITA_HORA_CHOICE_B]: string;
  [SlotKey.MENU_CHOICE]: string;
  [SlotKey.POST_LOGIN_FLOW]: string;
  [SlotKey.DNI]: string;
  [SlotKey.CITA_TWOFA_ID]: string;
  [SlotKey.CITA_OFFERED]: string;
  [SlotKey.CITA_ESTABLECIMIENTO_NOMBRE]: string;
  [SlotKey.NOMBRE]: string;
  [SlotKey.INCIDENCIA_IMAGENES]: string;
  [SlotKey.CITA_ESTABLECIMIENTOS_DESCARTADOS]: string;
  [SlotKey.CITA_ESPECIALIDADES_DESCARTADAS]: string;
  [SlotKey.AWAITING_CONTINUE]: boolean;
  [SlotKey.CITA_OFFERED_NAMES]: string;
  [SlotKey.CITA_REFERENCIAS_DATA]: string;
  [SlotKey.CITA_REFERENCIA_SELECCIONADA_ID]: string;
  [SlotKey.CITA_REFERENCIAS_SIN_PROGRAMACION]: string;
  [SlotKey.CITA_ESTABLECIMIENTO_SIN_FECHAS]: string;
  [SlotKey.CITA_ESTABLECIMIENTO_PROPUESTO]: string;
  [SlotKey.CITA_ESTABLECIMIENTO_PROPUESTO_NOMBRE]: string;
  [SlotKey.CITA_NO_COVERAGE_SUBJECT]: string;
  [SlotKey.INCIDENCIA_ORIGEN]: string;
  [SlotKey.INCIDENCIA_BORRADOR]: string;
  [SlotKey.INCIDENCIA_UBICACION_TEXTO]: string;
  [SlotKey.INCIDENCIA_INICIO]: string;
  [SlotKey.INCIDENCIA_ESTABLECIMIENTO_ID]: number;
  [SlotKey.INCIDENCIA_ESTABLECIMIENTO_CODIGO]: string;
  [SlotKey.INCIDENCIA_ESTABLECIMIENTO_NOMBRE]: string;
  [SlotKey.INCIDENCIA_ESTABLECIMIENTO_PROPUESTO]: string;
  [SlotKey.CONSULTA_CANAL]: string;
  [SlotKey.CONSULTA_CODIGO]: string;
  [SlotKey.CONSULTA_DNI]: string;
  [SlotKey.CONSULTA_ANONIMA]: boolean;
  [SlotKey.CONSULTA_ESTABLECIMIENTO_ID]: number;
  [SlotKey.CONSULTA_ESTABLECIMIENTO_PROPUESTO]: string;
  [SlotKey.CONSULTA_USADAS_HOY]: number;
  [SlotKey.INTERACTIVE_MESSAGE_ID]: string;
  [SlotKey.INTERACTIVE_MESSAGE_CONSUMED]: boolean;
  [SlotKey.TERMINOS_ACEPTADOS]: boolean;
  [SlotKey.TERMINOS_RESUME]: string;
  [SlotKey.TERMINOS_INTRO_TEXT]: string;
  [SlotKey.CITA_DOCUMENTO_INTRO_TEXT]: string;
  [SlotKey.CITA_ESTABLECIMIENTOS_RETENIDOS]: string;
};

export type Slots = { [K in SlotKey]?: SlotTypes[K] };

export type Counters = Partial<Record<CounterKey, number>>;

export type SessionChannel = "whatsapp" | "web";

export type Session = {
  state: `${SessionState}`;
  slots: Slots;
  counters: Counters;
  updatedAt?: Date;
  channel?: SessionChannel;
};

export type InboundEventType = "text" | "button" | "list" | "image" | "document";

export type InboundMedia = { kind: InboundMediaKind.DATA; dataUri: string } | { kind: InboundMediaKind.FAILURE; failure: MediaFailure };

export type InboundEvent = {
  from: string;
  type: InboundEventType;
  text?: string;
  listId?: string;
  mediaId?: string;
  mediaDataUri?: string;
  mediaFailure?: MediaFailure;
  media?: InboundMedia[];
  messageId?: string;
  replyTo?: string;
  channel: SessionChannel;
};

export type InteractiveTracking = {
  messageId?: string;
  consumed: boolean;
};

export type QueryResultEvent = {
  from: string;
  type: InternalEventType.QUERY_RESULT;
  queryKind: QueryEffectKind;
  result: unknown;
  channel: SessionChannel;
};

export type HandleEvent = InboundEvent | QueryResultEvent;

export type SendTextEffect = {
  kind: SendType.TEXT;
  text: string;
};

export type ListRow = {
  id: string;
  title: string;
  description?: string;
  referencia?: ReferenciaListaDetalle;
};

export type SendInteractiveListEffect = {
  kind: SendType.INTERACTIVE_LIST;
  text: string;
  rows: ListRow[];
  actions?: ButtonOption[];
};

export type ButtonOption = {
  id: string;
  title: string;
};

export type SendButtonsEffect = {
  kind: SendType.BUTTONS;
  text: string;
  buttons: ButtonOption[];
};

export type SendCtaUrlEffect = {
  kind: SendType.CTA_URL;
  text: string;
  buttonText: string;
  url: string;
};

export type ConsentButtons = [accept: ButtonOption, decline: ButtonOption];

export type ConsentCheck = {
  id: string;
  label: string;
};

export type SendConsentEffect = {
  kind: SendType.CONSENT;
  title: string;
  text: string;
  content: readonly DocumentoApartado[];
  buttons: ConsentButtons;
  acceptLabel: string;
  checks: readonly ConsentCheck[];
  reopenLabel: string;
  whatsappText: string;
  withTerminosLink?: true;
};

export type ChannelSendEffect = SendTextEffect | SendInteractiveListEffect | SendButtonsEffect | SendCtaUrlEffect;

export type SendEffect = ChannelSendEffect | SendConsentEffect;

export type SendOutcome =
  | { kind: SendOutcomeKind.SENT; messageId: string }
  | { kind: SendOutcomeKind.SENT_NO_ID }
  | { kind: SendOutcomeKind.REJECTED; status: number }
  | { kind: SendOutcomeKind.FAILED };

export type QueryEffectKind =
  | "incidencia_register"
  | "validate_user"
  | "verify_code"
  | "analyze_main_menu_intent"
  | "resolve_distrito_ai"
  | "resolve_fecha_ai"
  | "extract_selection_hints"
  | "search_ubigeo"
  | "list_especialidades"
  | "list_establecimientos"
  | "list_fechas"
  | "list_horas"
  | "book_appointment"
  | "list_references"
  | "analyze_incidencia_foto_intent"
  | "buscar_establecimiento"
  | "consultar_incidencia"
  | "consulta_cupo_diario"
  | "consulta_reintentos_agotados"
  | "consultar_aceptacion_terminos"
  | "registrar_aceptacion_terminos"
  | "issue_verificacion_web"
  | "cancel_verificacion_web"
  | "confirm_verificacion_vinculo";

export type QueryEffect = {
  kind: QueryEffectKind;
  payload: Record<string, unknown>;
};

export type HandlerOutcome = "continue" | "awaiting_query" | "closed";

export type HandlerResult = {
  session: Session;
  effects: (SendEffect | QueryEffect)[];
  outcome: HandlerOutcome;
  notes?: TurnNote[];
  persistBeforeSend?: true;
};

export type UnhandledTurn = undefined;
export type HandlerAttempt = HandlerResult | UnhandledTurn;
