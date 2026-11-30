import { randomUuid } from "@/lib/utils/random-uuid";
import { EntradaDurableErrorCode } from "@/lib/enums/verificacion/entrada-durable-error-code";
import { VerificacionCryptoErrorCode } from "@/lib/enums/verificacion/verificacion-crypto-error-code";
import { VerificacionProtectedDatoKind } from "@/lib/enums/verificacion/verificacion-protected-dato-kind";
import { InvalidEntradaDurableError } from "@/lib/errors/invalid-entrada-durable-error";
import { InvalidVerificacionCryptoError } from "@/lib/errors/invalid-verificacion-crypto-error";
import { getHttpSignal, withHttpSignal } from "@/lib/http/request-context";
import { logger } from "@/lib/observability/logger";
import { assertEntradaDurableActive } from "@/lib/whatsapp/inbound/entrada-durable-context";
import { createEntradasDurablesDrainService } from "@/lib/whatsapp/inbound/entradas-durables-drain-service";
import { createEntradaDurableService } from "@/lib/whatsapp/inbound/entrada-durable-service";
import type { WhatsAppValue } from "@/lib/whatsapp/webhook/payload";
import { createVerificacionCryptoFixture } from "@/tests/support/verificacion-crypto";
import { createEntradaDurableStoreFixture } from "@/tests/support/entrada-durable";
import { createVerificacionHashFixture } from "@/tests/support/persistencia-verificacion";
import { describe, expect, it, vi } from "vitest";

const fixtureValue: WhatsAppValue = {
  messages: [{ id: "mensaje-custodiado", from_user_id: "AR.chat-opaco", timestamp: "1", type: "text", text: { body: "12345678" } }],
};

function createDrainFixture() {
  const store = createEntradaDurableStoreFixture();
  const cryptoProvider = createVerificacionCryptoFixture(Buffer.alloc(32, 21));
  const processWhatsappValue = vi.fn<(whatsappValue: WhatsAppValue) => Promise<void>>(async () => assertEntradaDurableActive());
  const clock = { nowMs: 0 };
  const deadline = new AbortController();
  const entradaService = createEntradaDurableService({
    store,
    custodia: cryptoProvider,
    createId: randomUuid,
    hashEmisor: createVerificacionHashFixture(Buffer.alloc(32, 21)),
    processWhatsappValue,
    notifyFailure: vi.fn(async () => undefined),
    logger,
    createDeadlineSignal: () => new AbortController().signal,
  });
  const getService = vi.fn(() => entradaService);
  const drainService = createEntradasDurablesDrainService({
    store,
    getEntradaDurableService: getService,
    logger,
    nowMonotonicMs: () => clock.nowMs,
    createDeadlineSignal: () => deadline.signal,
    workDeadlineMs: 50_000,
  });
  return { store, cryptoProvider, processWhatsappValue, clock, deadline, entradaService, getService, drainService };
}

async function saveFixtureEntrada(fixture: ReturnType<typeof createDrainFixture>) {
  await fixture.entradaService.saveEntradaDurable(fixtureValue, "clave-origen-reservada");
  const savedEntrada = fixture.store.saveEntradaDurable.mock.calls.at(-1)?.[0];
  if (!savedEntrada) return expect.fail("La preparación debe conservar la entrada cifrada.");
  fixture.store.claimNextEntradaDurable.mockImplementationOnce(async (tokenReclamo) => ({
    ...savedEntrada,
    tokenReclamo,
    versionReclamo: 1,
    intentos: 1,
    agotada: false,
    fechaRecepcion: new Date("2026-11-26T20:00:00Z"),
  }));
  return savedEntrada;
}

describe("drenado de entradas durables", () => {
  it("devuelve el resumen cuando vence el plazo a mitad del procesamiento sin confirmar ni reclamar otra entrada", async () => {
    const fixture = createDrainFixture();
    await saveFixtureEntrada(fixture);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    fixture.processWhatsappValue.mockImplementation(async () => {
      started.resolve();
      await finish.promise;
    });
    const processing = fixture.drainService.drainEntradasDurables();
    await started.promise;
    fixture.clock.nowMs = 25_000;
    fixture.deadline.abort(new DOMException("Plazo ficticio agotado", "TimeoutError"));
    expect(await processing).toEqual({ entradasProcesadas: 0, entradasFallidas: 0 });
    expect(fixture.store.claimNextEntradaDurable).toHaveBeenCalledOnce();
    expect(fixture.store.retryEntradaDurable).toHaveBeenCalledOnce();
    expect(fixture.store.completeEntradaDurable).not.toHaveBeenCalled();
    finish.resolve();
  });
  it("mantiene el contenido cifrado y procesa con el contexto de reclamo activo", async () => {
    const fixture = createDrainFixture();
    const savedEntrada = await saveFixtureEntrada(fixture);
    expect(JSON.stringify(savedEntrada)).not.toMatch(/12345678|clave-origen-reservada/);
    expect(
      fixture.cryptoProvider.decryptDatoProtegido(savedEntrada.contenidoCifrado, {
        solicitudId: savedEntrada.id,
        tipo: VerificacionProtectedDatoKind.WHATSAPP_ENTRADA,
      }),
    ).toBe(JSON.stringify(fixtureValue));
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 1, entradasFallidas: 0 });
    expect(fixture.processWhatsappValue).toHaveBeenCalledExactlyOnceWith(fixtureValue);
    expect(fixture.store.assertEntradaLeaseActive).toHaveBeenCalledTimes(2);
    expect(fixture.store.completeEntradaDurable.mock.invocationCallOrder[0]).toBeGreaterThan(
      fixture.processWhatsappValue.mock.invocationCallOrder[0],
    );
  });

  it("continúa hasta vaciar la cola sin construir el servicio por cada entrada", async () => {
    const fixture = createDrainFixture();
    await saveFixtureEntrada(fixture);
    await saveFixtureEntrada(fixture);
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 2, entradasFallidas: 0 });
    expect(fixture.store.claimNextEntradaDurable).toHaveBeenCalledTimes(3);
    expect(fixture.getService).toHaveBeenCalledOnce();
  });

  it("devuelve cero cuando no hay una entrada disponible para reclamar", async () => {
    const fixture = createDrainFixture();
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 0, entradasFallidas: 0 });
    expect(fixture.store.claimNextEntradaDurable).toHaveBeenCalledOnce();
  });

  it("no necesita construir el servicio con clave cuando ya no quedan pendientes", async () => {
    const fixture = createDrainFixture();
    fixture.store.hasPendingEntradas.mockResolvedValue(false);
    fixture.getService.mockImplementation(() => {
      throw new InvalidVerificacionCryptoError(VerificacionCryptoErrorCode.MISSING_KEY);
    });
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 0, entradasFallidas: 0 });
    expect(fixture.getService).not.toHaveBeenCalled();
    expect(fixture.store.claimNextEntradaDurable).not.toHaveBeenCalled();
  });

  it("una cancelación previa impide consultar y reclamar trabajo", async () => {
    const fixture = createDrainFixture();
    const cancellation = new AbortController();
    const reason = new DOMException("Cancelación ficticia", "AbortError");
    cancellation.abort(reason);
    await expect(withHttpSignal(cancellation.signal, () => fixture.drainService.drainEntradasDurables())).rejects.toBe(reason);
    expect(fixture.store.hasPendingEntradas).not.toHaveBeenCalled();
    expect(fixture.store.claimNextEntradaDurable).not.toHaveBeenCalled();
  });

  it("conserva la cancelación del contexto padre y no confirma efectos posteriores", async () => {
    const fixture = createDrainFixture();
    await saveFixtureEntrada(fixture);
    const parent = new AbortController();
    const reason = new DOMException("Cancelación ficticia del endpoint", "AbortError");
    fixture.processWhatsappValue.mockImplementation(async () => {
      parent.abort(reason);
      getHttpSignal()?.throwIfAborted();
    });
    await expect(withHttpSignal(parent.signal, () => fixture.drainService.drainEntradasDurables())).rejects.toBe(reason);
    expect(fixture.store.claimNextEntradaDurable).toHaveBeenCalledOnce();
    expect(fixture.store.completeEntradaDurable).not.toHaveBeenCalled();
    expect(fixture.store.retryEntradaDurable).toHaveBeenCalledOnce();
  });

  it("cuenta el reclamo perdido sin confirmar la entrada", async () => {
    const fixture = createDrainFixture();
    await saveFixtureEntrada(fixture);
    fixture.store.assertEntradaLeaseActive.mockRejectedValue(new InvalidEntradaDurableError(EntradaDurableErrorCode.LEASE_EXPIRED));
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 0, entradasFallidas: 1 });
    expect(fixture.store.claimNextEntradaDurable).toHaveBeenCalledTimes(2);
    expect(fixture.processWhatsappValue).not.toHaveBeenCalled();
    expect(fixture.store.completeEntradaDurable).not.toHaveBeenCalled();
  });

  it("aísla un fallo del canal y atiende la siguiente entrada", async () => {
    const fixture = createDrainFixture();
    await saveFixtureEntrada(fixture);
    await saveFixtureEntrada(fixture);
    fixture.processWhatsappValue.mockRejectedValueOnce(new TypeError("Fallo ficticio del canal"));
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 1, entradasFallidas: 1 });
    expect(fixture.store.retryEntradaDurable).toHaveBeenCalledOnce();
    expect(fixture.store.completeEntradaDurable).toHaveBeenCalledOnce();
  });

  it("termina antes de reclamar cuando el presupuesto restante ya no admite una entrada", async () => {
    const fixture = createDrainFixture();
    await saveFixtureEntrada(fixture);
    await saveFixtureEntrada(fixture);
    fixture.processWhatsappValue.mockImplementation(async () => {
      fixture.clock.nowMs = 21_000;
    });
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 1, entradasFallidas: 0 });
    expect(fixture.store.claimNextEntradaDurable).toHaveBeenCalledOnce();
  });

  it("detiene el drenado ante una reserva fallida sin repetirla en caliente", async () => {
    const fixture = createDrainFixture();
    fixture.store.claimNextEntradaDurable.mockRejectedValueOnce(new TypeError("Reserva ficticia no disponible"));
    expect(await fixture.drainService.drainEntradasDurables()).toEqual({ entradasProcesadas: 0, entradasFallidas: 1 });
    expect(fixture.store.claimNextEntradaDurable).toHaveBeenCalledOnce();
  });

  it("un plazo ya vencido devuelve el resumen sin consultar ni reclamar", async () => {
    const fixture = createDrainFixture();
    const expired = new AbortController();
    expired.abort(new DOMException("Plazo ficticio agotado", "TimeoutError"));
    expect(await withHttpSignal(expired.signal, () => fixture.drainService.drainEntradasDurables())).toEqual({
      entradasProcesadas: 0,
      entradasFallidas: 0,
    });
    expect(fixture.store.hasPendingEntradas).not.toHaveBeenCalled();
  });

  it("no reclama si el presupuesto padre no permite completar un procesamiento", async () => {
    const fixture = createDrainFixture();
    const parent = new AbortController();
    fixture.clock.nowMs = 1_000;
    expect(await withHttpSignal(parent.signal, () => fixture.drainService.drainEntradasDurables(), 30_999)).toEqual({
      entradasProcesadas: 0,
      entradasFallidas: 0,
    });
    expect(fixture.store.claimNextEntradaDurable).not.toHaveBeenCalled();
  });
});
