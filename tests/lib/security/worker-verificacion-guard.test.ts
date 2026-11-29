import { VerificacionWorkerErrorCode } from "@/lib/enums/verificacion/worker-error-code";
import { createWorkerGuardFixture } from "@/tests/support/worker-guard";
import { captureLogs } from "@/tests/support/capture-logs";
import { describe, expect, it } from "vitest";

describe("guard del mantenimiento interno", () => {
  it.each(["Bearer credencial-invalida", "Token cabecera-no-admitida", ""])(
    "rechaza %j sin transmitir la credencial al limitador",
    async (authorization) => {
      const fixture = createWorkerGuardFixture();
      const lines = captureLogs();
      const request = new Request("https://example.test/mantenimiento", { headers: { Authorization: authorization } });
      await expect(fixture.guard.assertWorkerCredential(request)).rejects.toMatchObject({
        code: VerificacionWorkerErrorCode.ACCESS_DENIED,
      });
      expect(fixture.reserveAuthAttempt).toHaveBeenCalledExactlyOnceWith();
      expect(JSON.stringify(lines)).not.toMatch(/credencial-invalida|cabecera-no-admitida/);
    },
  );

  it("autoriza la credencial del servidor sin reservar cuota de rechazos", async () => {
    const fixture = createWorkerGuardFixture();
    const request = new Request("https://example.test/mantenimiento", { headers: { Authorization: `Bearer ${fixture.secret}` } });
    await expect(fixture.guard.assertWorkerCredential(request)).resolves.toBeUndefined();
    expect(fixture.reserveAuthAttempt).not.toHaveBeenCalled();
  });

  it("usa el mismo control de rechazos para una petición con origen de navegador", async () => {
    const fixture = createWorkerGuardFixture();
    captureLogs();
    const request = new Request("https://example.test/mantenimiento", {
      headers: { Authorization: `Bearer ${fixture.secret}`, Origin: "https://example.test" },
    });
    await expect(fixture.guard.assertWorkerCredential(request)).rejects.toMatchObject({ code: VerificacionWorkerErrorCode.ACCESS_DENIED });
    expect(fixture.reserveAuthAttempt).toHaveBeenCalledExactlyOnceWith();
  });

  it("completa el lote ausente con la política del servidor", async () => {
    const fixture = createWorkerGuardFixture();
    const request = new Request("https://example.test/mantenimiento", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    await expect(fixture.guard.parseMaintenanceInput(request)).resolves.toEqual({ limite: 25 });
  });
});
