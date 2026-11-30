import { getCredencialExpiryWithinSolicitud } from "@/lib/verificacion/credencial-verificacion-expiry";
import { describe, expect, it } from "vitest";

describe("vencimiento absoluto de la credencial", () => {
  const solicitudDeadline = new Date("2026-11-26T20:10:00Z");

  it("solo el JSON malformado conserva el vencimiento de respaldo", () => {
    expect(getCredencialExpiryWithinSolicitud(`cabecera.${Buffer.from("{").toString("base64url")}.firma`, solicitudDeadline)).toEqual(
      solicitudDeadline,
    );
    expect(() => getCredencialExpiryWithinSolicitud(undefined as never, solicitudDeadline)).toThrow(TypeError);
  });

  it("usa el menor vencimiento entre credencial y solicitud", () => {
    const payload = Buffer.from(JSON.stringify({ exp: Date.parse("2026-11-26T20:05:00Z") / 1000 })).toString("base64url");
    expect(getCredencialExpiryWithinSolicitud(`cabecera.${payload}.firma`, solicitudDeadline)).toEqual(new Date("2026-11-26T20:05:00Z"));
    expect(getCredencialExpiryWithinSolicitud("credencial-opaca", solicitudDeadline)).toEqual(solicitudDeadline);
  });
});
