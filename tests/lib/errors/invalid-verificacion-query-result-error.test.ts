import { QueryKind } from "@/lib/enums/query-kind";
import { SessionChannel } from "@/lib/enums/session-channel";
import { SessionState } from "@/lib/enums/session-state";
import { PropositoVerificacion } from "@/lib/enums/verificacion/catalogos/proposito-verificacion";
import { VerificacionEmissionOutcome } from "@/lib/enums/verificacion/verificacion-emission-outcome";
import { VerificacionSolicitudOutcome } from "@/lib/enums/verificacion/verificacion-solicitud-outcome";
import { InvalidVerificacionQueryResultError } from "@/lib/errors/invalid-verificacion-query-result-error";
import { createVerificacionQueryFixture } from "@/tests/support/consulta-verificacion-web";
import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("resultado incompatible de una consulta de verificación", () => {
  it("rechaza la emisión incompleta en el adaptador sin incluir el token ni el documento en el error", async () => {
    vi.stubEnv("WEB_VERIFICATION_ENABLED", "true");
    vi.stubEnv("DATABASE_ENABLED", "true");
    const launchToken = "A".repeat(43);
    const documento = "12345678";
    const issueVerificacionLink = vi.fn().mockResolvedValue({
      tipo: VerificacionEmissionOutcome.ISSUED,
      url: `https://portal.example.test/?v=${launchToken}`,
      documento,
    });
    const query = createVerificacionQueryFixture({
      issueVerificacionLink,
      cancelVerificacionRequest: vi.fn().mockResolvedValue(VerificacionSolicitudOutcome.APPLIED),
      purgeCompletedVerificacionCustody: vi.fn().mockResolvedValue(VerificacionSolicitudOutcome.APPLIED),
    });
    const queryPromise = query.resolveVerificacionQuery(
      {
        kind: QueryKind.ISSUE_VERIFICACION_WEB,
        payload: { proposito: PropositoVerificacion.CITA, estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI },
      },
      { state: SessionState.CITA_AWAITING_WEB_VERIFICATION, channel: SessionChannel.WHATSAPP, slots: {}, counters: {} },
      "chat-confiable",
    );

    await expect(queryPromise).rejects.toBeInstanceOf(InvalidVerificacionQueryResultError);
    const queryError = await queryPromise.catch((error: unknown) => error);
    const exposedError = `${String(queryError)} ${JSON.stringify(queryError)} ${inspect(queryError)}`;
    expect(exposedError).toContain("InvalidVerificacionQueryResultError");
    expect(exposedError).not.toContain(launchToken);
    expect(exposedError).not.toContain(documento);
    expect(issueVerificacionLink).toHaveBeenCalledExactlyOnceWith({
      waId: "chat-confiable",
      proposito: PropositoVerificacion.CITA,
      estadoReanudacion: SessionState.CITA_AWAITING_DISTRITO_AI,
    });
  });
});
