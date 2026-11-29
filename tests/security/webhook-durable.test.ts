import { reportConfigIssues } from "@/lib/config/config-errors";
import { initializeEntradaDurableConfig } from "@/lib/config/entrada-durable";
import { configureLogger } from "@/lib/observability/logger";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const puertos = vi.hoisted(() => ({
  registrar: vi.fn(),
  drenar: vi.fn(),
  procesar: vi.fn(),
  despues: vi.fn(),
  firma: vi.fn(),
  durableService: { saveEntradaDurable: vi.fn(), processNextEntradaDurable: vi.fn() },
  verificationOptions: {
    now: () => Date.parse("2026-11-27T12:00:00Z"),
    custody: { captureSolicitudBeforeVinculo: vi.fn(), purgeCustodiaAfterCheckpoint: vi.fn() },
  },
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: puertos.despues }));
vi.mock("@/lib/security/meta-signature", () => ({ isValidMetaSignature: puertos.firma }));
vi.mock("@/lib/whatsapp/webhook/process", () => ({ processValue: puertos.procesar }));
vi.mock("@/lib/whatsapp/webhook/entrada-durable", () => ({ persistEntradaDurableWebhook: puertos.registrar }));
vi.mock("@/lib/composition/entrada-durable", () => ({
  drainEntradasDurables: puertos.drenar,
  getEntradaDurableService: () => puertos.durableService,
}));
vi.mock("@/lib/composition/custodia-verificacion-whatsapp", () => ({ whatsappVerificationOptions: puertos.verificationOptions }));

import { POST } from "@/app/webhook/whatsapp/route";

const solicitud = () =>
  new NextRequest("http://localhost/webhook/whatsapp", {
    method: "POST",
    body: JSON.stringify({ entry: [{ changes: [{ value: { messages: [] } }] }] }),
  });

function sendWebhookAfterStartup() {
  initializeEntradaDurableConfig();
  return POST(solicitud());
}

beforeEach(() => {
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
  vi.stubEnv("DURABLE_INBOX_ENABLED", "true");
  vi.stubEnv("DATABASE_URL", "postgresql://test:test@localhost/inbox_test");
  vi.stubEnv("WEB_VERIFICATION_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("META_APP_SECRET", "meta-test");
  vi.stubEnv("META_ACCESS_TOKEN", "token-test");
  vi.stubEnv("META_PHONE_NUMBER_ID", "phone-test");
  vi.clearAllMocks();
  puertos.firma.mockReturnValue(true);
  puertos.registrar.mockResolvedValue(1);
  puertos.drenar.mockResolvedValue(1);
  puertos.procesar.mockResolvedValue(undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("acuse durable del webhook", () => {
  it("espera la persistencia antes del HTTP200 y usa after solo como aceleración", async () => {
    const persistenceStarted = Promise.withResolvers<void>();
    const persistenceFinished = Promise.withResolvers<number>();
    puertos.registrar.mockImplementation(() => {
      persistenceStarted.resolve();
      return persistenceFinished.promise;
    });
    let respondido = false;
    const pendiente = sendWebhookAfterStartup().then((respuesta) => {
      respondido = true;
      return respuesta;
    });
    try {
      const firstMilestone = await Promise.race([
        persistenceStarted.promise.then(() => "persistence-started"),
        pendiente.then(() => "response-finished"),
      ]);
      expect(firstMilestone).toBe("persistence-started");
      expect(puertos.registrar).toHaveBeenCalledExactlyOnceWith(
        { entry: [{ changes: [{ value: { messages: [] } }] }] },
        puertos.durableService,
      );
      expect(respondido).toBe(false);
      expect(puertos.despues).not.toHaveBeenCalled();
    } finally {
      persistenceFinished.resolve(1);
    }
    expect((await pendiente).status).toBe(200);
    expect(puertos.drenar).not.toHaveBeenCalled();
    await puertos.despues.mock.calls[0][0]();
    expect(puertos.drenar).toHaveBeenCalledOnce();
  });

  it.each([SyntaxError, TypeError])("no acusa ni filtra un fallo %s de persistencia", async (TipoError) => {
    const secreto = "SELECT dato_privado FROM tabla_secreta 12345678 " + "A".repeat(43);
    puertos.registrar.mockRejectedValue(new TipoError(secreto));
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea), level: "info" });
    try {
      expect((await sendWebhookAfterStartup()).status).toBe(500);
      expect(puertos.despues).not.toHaveBeenCalled();
      expect(lineas.join("\n")).not.toContain("tabla_secreta");
      expect(lineas.join("\n")).not.toContain("12345678");
      expect(lineas.join("\n")).not.toContain("A".repeat(43));
    } finally {
      restaurar();
    }
  });

  it("con la bandera apagada conserva el procesamiento anterior dentro de after", async () => {
    vi.stubEnv("DURABLE_INBOX_ENABLED", "false");
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    expect((await sendWebhookAfterStartup()).status).toBe(200);
    expect(puertos.registrar).not.toHaveBeenCalled();
    await puertos.despues.mock.calls[0][0]();
    expect(puertos.procesar).toHaveBeenCalledExactlyOnceWith({ messages: [] }, puertos.verificationOptions);
    expect(puertos.drenar).not.toHaveBeenCalled();
  });

  it("no acusa ni persiste una firma inválida aunque la entrada durable esté activa", async () => {
    puertos.firma.mockReturnValue(false);
    expect((await sendWebhookAfterStartup()).status).toBe(403);
    expect(puertos.registrar).not.toHaveBeenCalled();
    expect(puertos.despues).not.toHaveBeenCalled();
  });

  it("una clave inválida conserva el acuse y procesa por el camino heredado sin filtrar el secreto", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENCRYPTION_KEY", "clave-invalida-privada");
    const respuesta = await sendWebhookAfterStartup();
    expect(respuesta.status).toBe(200);
    expect(await respuesta.text()).not.toContain("clave-invalida-privada");
    expect(puertos.registrar).not.toHaveBeenCalled();
    expect(puertos.procesar).not.toHaveBeenCalled();
    await puertos.despues.mock.calls[0][0]();
    expect(puertos.procesar).toHaveBeenCalledOnce();
  });

  it.each(["TRUE", " true "])("recibe por entrada durable con la bandera normalizada %j", async (bandera) => {
    vi.stubEnv("DURABLE_INBOX_ENABLED", bandera);
    expect((await sendWebhookAfterStartup()).status).toBe(200);
    expect(puertos.registrar).toHaveBeenCalledOnce();
  });

  it("la retención ausente en producción se informa al arrancar y permite el webhook heredado", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("WEB_VERIFICATION_RETENTION_SECONDS", undefined);
    initializeEntradaDurableConfig();
    const lineas: string[] = [];
    const restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea), level: "info" });
    try {
      reportConfigIssues();
      expect((await POST(solicitud())).status).toBe(200);
      expect(puertos.registrar).not.toHaveBeenCalled();
      await puertos.despues.mock.calls[0][0]();
      expect(puertos.procesar).toHaveBeenCalledOnce();
      expect(lineas.join("\n")).toContain("WEB_VERIFICATION_RETENTION_INVALID");
    } finally {
      restaurar();
    }
  });

  it("las peticiones conservan la configuración capturada al arrancar sin volver a validarla", async () => {
    initializeEntradaDurableConfig();
    vi.stubEnv("WEB_VERIFICATION_ENCRYPTION_KEY", "invalida-despues-del-arranque");
    expect((await POST(solicitud())).status).toBe(200);
    expect((await POST(solicitud())).status).toBe(200);
    expect(puertos.registrar).toHaveBeenCalledTimes(2);
  });
});
