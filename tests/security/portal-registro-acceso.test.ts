import configuracion from "@/next.config";
import { describe, expect, it } from "vitest";

function omiteSolicitud(url: string): boolean {
  const registro = configuracion.logging;
  if (!registro || typeof registro === "boolean") return registro === false;
  const entrada = registro.incomingRequests;
  if (typeof entrada === "boolean") return entrada === false;
  return entrada?.ignore?.some((patron) => patron.test(url)) ?? false;
}

describe("privacidad del registro de acceso del portal", () => {
  it.each(["/?v=secreto-ficticio", "/?origen=whatsapp&v=secreto-ficticio", "/?%76=secreto-ficticio", "/verificacion"])(
    "omite la solicitud sensible %s en el registro automático de desarrollo",
    (ruta) => expect(omiteSolicitud(ruta)).toBe(true),
  );

  it.each(["/", "/sandbox", "/api/health"])("conserva el registro de la ruta ajena %s", (ruta) => {
    expect(omiteSolicitud(ruta)).toBe(false);
  });
});
