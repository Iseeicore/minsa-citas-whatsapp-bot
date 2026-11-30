import { SOLICITUD_ACTIVE_STATES } from "@/lib/constants/verificacion/solicitud";
import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { SolicitudVerificacionEvent } from "@/lib/enums/verificacion/solicitud-verificacion-event";
import { getSolicitudStateAfterEvent } from "@/lib/verificacion/solicitud-verificacion-transitions";
import { describe, expect, it } from "vitest";

const TRANSICIONES_PERMITIDAS: ReadonlyArray<
  readonly [EstadoSolicitudVerificacion, SolicitudVerificacionEvent, EstadoSolicitudVerificacion]
> = [
  [
    EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
    SolicitudVerificacionEvent.DOCUMENTO_VALIDATED,
    EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
  ],
  [
    EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
    SolicitudVerificacionEvent.DOCUMENTO_REJECTED,
    EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
  ],
  [EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, SolicitudVerificacionEvent.CANCEL, EstadoSolicitudVerificacion.CANCELADA],
  [EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, SolicitudVerificacionEvent.EXPIRE, EstadoSolicitudVerificacion.VENCIDA],
  [EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, SolicitudVerificacionEvent.REPLACE, EstadoSolicitudVerificacion.REEMPLAZADA],
  [EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, SolicitudVerificacionEvent.BLOCK, EstadoSolicitudVerificacion.BLOQUEADA],
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.CODIGO_RESENT, EstadoSolicitudVerificacion.ESPERANDO_CODIGO],
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.CODIGO_REJECTED, EstadoSolicitudVerificacion.ESPERANDO_CODIGO],
  [
    EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
    SolicitudVerificacionEvent.CODIGO_VERIFIED,
    EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
  ],
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.CANCEL, EstadoSolicitudVerificacion.CANCELADA],
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.EXPIRE, EstadoSolicitudVerificacion.VENCIDA],
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.REPLACE, EstadoSolicitudVerificacion.REEMPLAZADA],
  [EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.BLOCK, EstadoSolicitudVerificacion.BLOQUEADA],
  [EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO, SolicitudVerificacionEvent.CANCEL, EstadoSolicitudVerificacion.CANCELADA],
  [EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO, SolicitudVerificacionEvent.EXPIRE, EstadoSolicitudVerificacion.VENCIDA],
  [EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO, SolicitudVerificacionEvent.REPLACE, EstadoSolicitudVerificacion.REEMPLAZADA],
];

const ESTADOS = Object.values(EstadoSolicitudVerificacion);
const EVENTOS = Object.values(SolicitudVerificacionEvent);

describe("getSolicitudStateAfterEvent", () => {
  for (const estado of ESTADOS) {
    describe(estado, () => {
      it.each(EVENTOS)("resuelve %s sin admitir transiciones implícitas", (evento) => {
        const permitida = TRANSICIONES_PERMITIDAS.find(([origen, entrada]) => origen === estado && entrada === evento);
        expect(getSolicitudStateAfterEvent(estado, evento)).toBe(permitida?.[2]);
      });
    });
  }

  it("mantiene pendiente la vinculación después del código correcto", () => {
    const codigo = getSolicitudStateAfterEvent(
      EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
      SolicitudVerificacionEvent.DOCUMENTO_VALIDATED,
    );
    expect(codigo).toBe(EstadoSolicitudVerificacion.ESPERANDO_CODIGO);
    const verificada = getSolicitudStateAfterEvent(codigo!, SolicitudVerificacionEvent.CODIGO_VERIFIED);
    expect(verificada).toBe(EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO);
    expect(getSolicitudStateAfterEvent(verificada!, "VINCULO_CONFIRMADO" as SolicitudVerificacionEvent)).toBeUndefined();
  });

  it("no permite saltarse la comprobación documental o del código de correo", () => {
    expect(
      getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, SolicitudVerificacionEvent.CODIGO_VERIFIED),
    ).toBeUndefined();
    expect(
      getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, "VINCULO_CONFIRMADO" as SolicitudVerificacionEvent),
    ).toBeUndefined();
    expect(
      getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.ESPERANDO_CODIGO, "VINCULO_CONFIRMADO" as SolicitudVerificacionEvent),
    ).toBeUndefined();
  });

  it("conserva la espera ante errores del ciudadano sin tratarlos como reenvíos", () => {
    expect(
      getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, SolicitudVerificacionEvent.DOCUMENTO_REJECTED),
    ).toBe(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO);
    expect(getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.CODIGO_REJECTED)).toBe(
      EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
    );
    expect(
      getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO, SolicitudVerificacionEvent.CODIGO_REJECTED),
    ).toBeUndefined();
  });

  it("rechaza entradas desconocidas sin convertirlas en un estado válido", () => {
    expect(getSolicitudStateAfterEvent("DESCONOCIDO" as EstadoSolicitudVerificacion, SolicitudVerificacionEvent.CANCEL)).toBeUndefined();
    expect(
      getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO, "DESCONOCIDO" as SolicitudVerificacionEvent),
    ).toBeUndefined();
    expect(
      getSolicitudStateAfterEvent("__proto__" as EstadoSolicitudVerificacion, "constructor" as SolicitudVerificacionEvent),
    ).toBeUndefined();
  });

  it("produce el mismo resultado al repetir una decisión", () => {
    expect(getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.CODIGO_VERIFIED)).toBe(
      EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
    );
    expect(getSolicitudStateAfterEvent(EstadoSolicitudVerificacion.ESPERANDO_CODIGO, SolicitudVerificacionEvent.CODIGO_VERIFIED)).toBe(
      EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
    );
  });
});

describe("ESTADOS_SOLICITUD_ACTIVA", () => {
  it("incluye solo las solicitudes que todavía admiten una transición", () => {
    expect([...SOLICITUD_ACTIVE_STATES]).toEqual([
      EstadoSolicitudVerificacion.PENDIENTE_DOCUMENTO,
      EstadoSolicitudVerificacion.ESPERANDO_CODIGO,
      EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO,
    ]);
    for (const estado of ESTADOS) {
      expect(EVENTOS.some((evento) => getSolicitudStateAfterEvent(estado, evento) !== undefined)).toBe(SOLICITUD_ACTIVE_STATES.has(estado));
    }
  });
});
