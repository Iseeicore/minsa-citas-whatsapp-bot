import { SendOutcomeKind } from "@/lib/enums/send-outcome-kind";
import { SendType } from "@/lib/enums/send-type";
import { configureLogger } from "@/lib/observability/logger";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const persistencia = vi.hoisted(() => ({ registrar: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/inbox/repository", () => ({ recordOutboundMessage: persistencia.registrar }));

import { sendAndRecordEffect } from "@/lib/whatsapp/whatsapp-send";

const token = Buffer.alloc(32, 19).toString("base64url");
const url = `https://responde.example.test/?v=${token}`;
const texto = "Verifica tu identidad en el portal seguro del MINSA.";
const efecto = { kind: SendType.CTA_URL, text: texto, buttonText: "Verificar identidad", url } as const;
const enviada = () => new Response(JSON.stringify({ messages: [{ id: "wamid.verificacion" }] }), { status: 200 });
const rechazada = (mensaje = "Formato no admitido") =>
  new Response(JSON.stringify({ error: { code: 131009, message: mensaje } }), { status: 400 });

let lineas: string[];
let restaurar: () => void;
let enviar: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  persistencia.registrar.mockClear();
  vi.stubEnv("WEB_VERIFICATION_ENABLED", "false");
  vi.stubEnv("META_PHONE_NUMBER_ID", "123");
  vi.stubEnv("META_ACCESS_TOKEN", "credencial-simulada");
  lineas = [];
  restaurar = configureLogger({ sink: (_nivel, linea) => lineas.push(linea), level: "info" });
  enviar = vi.fn<typeof fetch>(async () => enviada());
  vi.stubGlobal("fetch", enviar);
});

afterEach(() => {
  restaurar();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const cuerposEnviados = () => enviar.mock.calls.map(([, opciones]) => JSON.parse(String(opciones?.body)));

describe("custodia del enlace de verificación enviado por WhatsApp", () => {
  it("envía la URL completa al usar el respaldo de texto y conserva solo el cuerpo original", async () => {
    enviar.mockImplementationOnce(async () => rechazada());

    const resultado = await sendAndRecordEffect("usuario-simulado", "chat-prueba", efecto);

    expect(resultado).toEqual({ kind: SendOutcomeKind.SENT, messageId: "wamid.verificacion" });
    expect(cuerposEnviados()).toHaveLength(2);
    expect(cuerposEnviados()[1].text.body).toContain(url);
    expect(persistencia.registrar).toHaveBeenCalledExactlyOnceWith("usuario-simulado", texto, "wamid.verificacion", "sistema:bot");
    expect(JSON.stringify(persistencia.registrar.mock.calls)).not.toContain(token);
  });

  it("mantiene la URL accesible sin persistirla cuando los límites fuerzan el respaldo antes de enviar", async () => {
    await sendAndRecordEffect("usuario-simulado", "chat-prueba", { ...efecto, buttonText: "Verifica tu identidad en el portal" });

    expect(cuerposEnviados()).toHaveLength(1);
    expect(cuerposEnviados()[0].text.body).toContain(url);
    expect(persistencia.registrar).toHaveBeenCalledExactlyOnceWith("usuario-simulado", texto, "wamid.verificacion", "sistema:bot");
  });

  it.each(["https://example.test/registro", `https://example.test/?v=${"_".repeat(43)}`])(
    "conserva el registro completo del respaldo de los CTA heredados: %s",
    async (urlLegada) => {
      enviar.mockImplementationOnce(async () => rechazada());

      await sendAndRecordEffect("usuario-simulado", "chat-prueba", { ...efecto, url: urlLegada });

      expect(persistencia.registrar).toHaveBeenCalledExactlyOnceWith(
        "usuario-simulado",
        `${texto}\n\nVerificar identidad: ${urlLegada}`,
        "wamid.verificacion",
        "sistema:bot",
      );
    },
  );

  it.each([url, token])("elimina el secreto del JSON final cuando Meta devuelve su eco: %s", async (eco) => {
    enviar.mockImplementation(async () => rechazada(`Enlace rechazado: ${eco}`));

    await sendAndRecordEffect("usuario-simulado", "chat-prueba", efecto);

    expect(lineas.map((linea) => JSON.parse(linea)).filter((linea) => linea.event === "outbound.rejected")).toHaveLength(2);
    expect(lineas.join("\n")).not.toContain(token);
    expect(persistencia.registrar).not.toHaveBeenCalled();
  });

  it("omite el secreto si falla la lectura de la respuesta de entrega", async () => {
    const respuesta = new Response("{}", { status: 200 });
    vi.spyOn(respuesta, "json").mockRejectedValue(new SyntaxError(`Respuesta ilegible: ${token}`));
    enviar.mockResolvedValueOnce(respuesta);

    const resultado = await sendAndRecordEffect("usuario-simulado", "chat-prueba", efecto);

    expect(resultado).toEqual({ kind: SendOutcomeKind.SENT_NO_ID });
    expect(lineas.join("\n")).not.toContain(token);
    expect(persistencia.registrar).toHaveBeenCalledExactlyOnceWith("usuario-simulado", texto, null, "sistema:bot");
  });
});
