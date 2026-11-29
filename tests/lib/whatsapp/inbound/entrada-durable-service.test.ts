import {
  ENTRADA_DURABLE_LEASE_MS,
  ENTRADA_DURABLE_MAX_ATTEMPTS,
  ENTRADA_DURABLE_PROCESSING_MS,
  ENTRADA_DURABLE_RENEWAL_MS,
} from "@/lib/constants/limits/entrada-durable";
import { TURN_LOCK_TRANSACTION_TIMEOUT_MS } from "@/lib/constants/limits/turn-lock";
import { VerificacionProtectedDatoKind as Dato } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { InvalidEntradaDurableError } from "@/lib/errors/invalid-entrada-durable-error";
import { getHttpSignal } from "@/lib/http/request-context";
import { configureLogger, logger } from "@/lib/observability/logger";
import { createEntradaDurableService } from "@/lib/whatsapp/inbound/entrada-durable-service";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { createEntradaDurableStoreFixture } from "@/tests/support/entrada-durable";
import { createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { describe, expect, it, vi } from "vitest";

const ID = "00000000-0000-4000-8000-000000000001";
const custodia = createVerificacionCryptoFixture(Buffer.alloc(32, 42));
const valor = {
  messages: [{ id: "mensaje-prueba", from_user_id: "chat-prueba", timestamp: "1", type: "text", text: { body: "12345678" } }],
};
const reclamo = {
  id: ID,
  contenidoCifrado: custodia.encryptDatoProtegido(JSON.stringify(valor), { solicitudId: ID, tipo: Dato.WHATSAPP_ENTRADA }),
  tokenReclamo: ID,
  versionReclamo: 1,
  intentos: 1,
  agotada: false,
  fechaRecepcion: new Date("2026-11-26T20:00:00Z"),
};

function createEntradaDurableServiceFixture(deadlineSignal: AbortSignal = new AbortController().signal) {
  const repositorio = createEntradaDurableStoreFixture();
  repositorio.claimNextEntradaDurable.mockResolvedValue(reclamo);
  const procesar = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const notificarFallo = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  return {
    repositorio,
    procesar,
    notificarFallo,
    servicio: createEntradaDurableService({
      store: repositorio,
      custodia,
      processWhatsappValue: procesar,
      notifyFailure: notificarFallo,
      createId: () => ID,
      hashEmisor: createVerificacionHashFixture(Buffer.alloc(32, 42)),
      logger,
      createDeadlineSignal: () => deadlineSignal,
    }),
  };
}

describe("entrada durable cifrada", () => {
  it("mantiene el procesamiento dentro de la reserva y esta dentro de la transacción del turno", () => {
    expect(ENTRADA_DURABLE_PROCESSING_MS).toBeLessThan(ENTRADA_DURABLE_LEASE_MS);
    expect(ENTRADA_DURABLE_LEASE_MS).toBeLessThan(TURN_LOCK_TRANSACTION_TIMEOUT_MS);
  });
  it("persiste únicamente la huella de deduplicación y el contenido cifrado", async () => {
    const { servicio, repositorio } = createEntradaDurableServiceFixture();
    await servicio.saveEntradaDurable(valor, "identidad-privada-del-mensaje");
    expect(repositorio.saveEntradaDurable).toHaveBeenCalledOnce();
    const guardada = repositorio.saveEntradaDurable.mock.calls[0][0];
    expect(guardada.claveDeduplicacion).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(guardada)).not.toContain("12345678");
    expect(custodia.decryptDatoProtegido(guardada.contenidoCifrado, { solicitudId: ID, tipo: Dato.WHATSAPP_ENTRADA })).toBe(
      JSON.stringify(valor),
    );
  });
  it("descifra solo en memoria y confirma después del procesamiento", async () => {
    const { servicio, repositorio, procesar } = createEntradaDurableServiceFixture();
    expect(await servicio.processNextEntradaDurable()).toBe(true);
    expect(procesar).toHaveBeenCalledExactlyOnceWith(valor);
    expect(repositorio.assertEntradaLeaseActive).toHaveBeenCalledWith(reclamo);
    expect(repositorio.completeEntradaDurable).toHaveBeenCalledWith(reclamo);
    expect(repositorio.completeEntradaDurable.mock.invocationCallOrder[0]).toBeGreaterThan(procesar.mock.invocationCallOrder[0]);
  });
  it("reprograma un fallo sin confirmarlo ni ocultar el error original", async () => {
    const { servicio, repositorio, procesar } = createEntradaDurableServiceFixture();
    const error = new TypeError("Fallo de prueba");
    procesar.mockRejectedValue(error);
    await expect(servicio.processNextEntradaDurable()).rejects.toBe(error);
    expect(repositorio.retryEntradaDurable).toHaveBeenCalledWith(reclamo);
    expect(repositorio.completeEntradaDurable).not.toHaveBeenCalled();
  });
  it("no procesa si otro trabajador consumió la entrada", async () => {
    const { servicio, repositorio, procesar } = createEntradaDurableServiceFixture();
    repositorio.claimNextEntradaDurable.mockResolvedValue(undefined);
    expect(await servicio.processNextEntradaDurable()).toBe(false);
    expect(procesar).not.toHaveBeenCalled();
  });

  it("conserva el fallo original aunque falle su reprogramación", async () => {
    const { servicio, repositorio, procesar } = createEntradaDurableServiceFixture();
    const original = new TypeError("Fallo original ficticio");
    procesar.mockRejectedValue(original);
    repositorio.retryEntradaDurable.mockRejectedValue(new TypeError("Fallo secundario ficticio"));
    await expect(servicio.processNextEntradaDurable()).rejects.toBe(original);
  });

  it("alcanza el tope sin reprogramar y avisa una vez solo si gana el cierre", async () => {
    const { servicio, repositorio, procesar, notificarFallo } = createEntradaDurableServiceFixture();
    repositorio.claimNextEntradaDurable.mockResolvedValue({ ...reclamo, intentos: ENTRADA_DURABLE_MAX_ATTEMPTS });
    procesar.mockRejectedValue(new TypeError("Fallo ficticio del canal"));
    await expect(servicio.processNextEntradaDurable()).rejects.toBeInstanceOf(TypeError);
    expect(repositorio.failEntradaDurable).toHaveBeenCalledOnce();
    expect(repositorio.retryEntradaDurable).not.toHaveBeenCalled();
    expect(notificarFallo).toHaveBeenCalledOnce();
    repositorio.failEntradaDurable.mockResolvedValue(false);
    await expect(servicio.processNextEntradaDurable()).rejects.toBeInstanceOf(TypeError);
    expect(notificarFallo).toHaveBeenCalledOnce();
  });

  it("cierra una reserva agotada sin volver a ejecutar la operación externa", async () => {
    const { servicio, repositorio, procesar, notificarFallo } = createEntradaDurableServiceFixture();
    repositorio.claimNextEntradaDurable.mockResolvedValue({ ...reclamo, intentos: ENTRADA_DURABLE_MAX_ATTEMPTS, agotada: true });
    await expect(servicio.processNextEntradaDurable()).rejects.toBeInstanceOf(InvalidEntradaDurableError);
    expect(procesar).not.toHaveBeenCalled();
    expect(repositorio.failEntradaDurable).toHaveBeenCalledOnce();
    expect(notificarFallo).toHaveBeenCalledOnce();
  });

  it("registra únicamente el diagnóstico saneado del fallo", async () => {
    const { servicio, procesar } = createEntradaDurableServiceFixture();
    const lineas: string[] = [];
    const restaurar = configureLogger({ level: "warn", sink: (_nivel, linea) => lineas.push(linea) });
    procesar.mockRejectedValue(new TypeError("SELECT secreto FROM tabla WHERE dni=12345678"));
    try {
      await expect(servicio.processNextEntradaDurable()).rejects.toBeInstanceOf(TypeError);
      expect(JSON.parse(lineas[0])).toMatchObject({ event: "entrada_durable.processing_failed", diagnostico: expect.any(Object) });
      expect(lineas.join("")).not.toMatch(/SELECT|secreto|12345678/);
    } finally {
      restaurar();
    }
  });

  it("renueva automáticamente una reserva mientras procesa y cancela el intervalo al terminar", async () => {
    vi.useFakeTimers();
    const { servicio, repositorio, procesar } = createEntradaDurableServiceFixture();
    const iniciado = Promise.withResolvers<void>();
    const terminar = Promise.withResolvers<void>();
    procesar.mockImplementation(async () => {
      iniciado.resolve();
      await terminar.promise;
    });
    const pendiente = servicio.processNextEntradaDurable();
    try {
      await iniciado.promise;
      await vi.advanceTimersByTimeAsync(ENTRADA_DURABLE_RENEWAL_MS);
      expect(repositorio.renewEntradaLease).toHaveBeenCalledExactlyOnceWith(reclamo);
      terminar.resolve();
      expect(await pendiente).toBe(true);
      await vi.advanceTimersByTimeAsync(ENTRADA_DURABLE_RENEWAL_MS);
      expect(repositorio.renewEntradaLease).toHaveBeenCalledOnce();
    } finally {
      terminar.resolve();
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it("aborta la operación al vencer su plazo interno y la reprograma sin confirmarla", async () => {
    vi.useFakeTimers();
    const deadline = new AbortController();
    const { servicio, repositorio, procesar } = createEntradaDurableServiceFixture(deadline.signal);
    const iniciado = Promise.withResolvers<void>();
    procesar.mockImplementation(
      () =>
        new Promise<void>((_resolver, rechazar) => {
          const signal = getHttpSignal()!;
          signal.addEventListener("abort", () => rechazar(signal.reason), { once: true });
          iniciado.resolve();
        }),
    );
    const resultado = expect(servicio.processNextEntradaDurable()).rejects.toMatchObject({ name: "TimeoutError" });
    try {
      await iniciado.promise;
      deadline.abort(new DOMException("Plazo ficticio agotado", "TimeoutError"));
      await Promise.resolve();
      await resultado;
      expect(repositorio.retryEntradaDurable).toHaveBeenCalledOnce();
      expect(repositorio.completeEntradaDurable).not.toHaveBeenCalled();
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });

  it("deja de renovar y termina la espera aunque la operación ignore la cancelación", async () => {
    vi.useFakeTimers();
    const deadline = new AbortController();
    const { servicio, repositorio, procesar } = createEntradaDurableServiceFixture(deadline.signal);
    const iniciado = Promise.withResolvers<void>();
    const terminar = Promise.withResolvers<void>();
    procesar.mockImplementation(async () => {
      iniciado.resolve();
      await terminar.promise;
    });
    let terminoLaEspera = false;
    const pendiente = servicio.processNextEntradaDurable().then(
      () => {
        terminoLaEspera = true;
      },
      () => {
        terminoLaEspera = true;
      },
    );
    try {
      await iniciado.promise;
      deadline.abort(new DOMException("Plazo ficticio agotado", "TimeoutError"));
      await pendiente;
      expect.soft(terminoLaEspera).toBe(true);
      const renovaciones = repositorio.renewEntradaLease.mock.calls.length;
      await vi.advanceTimersByTimeAsync(ENTRADA_DURABLE_RENEWAL_MS * 2);
      expect.soft(repositorio.renewEntradaLease).toHaveBeenCalledTimes(renovaciones);
      expect.soft(repositorio.completeEntradaDurable).not.toHaveBeenCalled();
    } finally {
      terminar.resolve();
      await pendiente;
      vi.clearAllTimers();
      vi.useRealTimers();
    }
  });
});
