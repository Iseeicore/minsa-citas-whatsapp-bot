import { PerimeterAction } from "@/lib/enums/perimeter-action";
import type { WhatsAppValue } from "@/lib/whatsapp/webhook/payload";
import { beforeEach, describe, expect, it, vi } from "vitest";

const saveEntradaDurable = vi.hoisted(() => vi.fn<(valor: WhatsAppValue, clave: string) => Promise<void>>());
const perimetro = vi.hoisted(() => vi.fn());
const rechazar = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/lib/whatsapp/inbound/whatsapp-perimeter", () => ({ screenWhatsAppMessage: perimetro }));
vi.mock("@/lib/whatsapp/webhook/answer", () => ({ sendFixedReply: rechazar }));

import { persistEntradaDurableWebhook } from "@/lib/whatsapp/webhook/entrada-durable";
const durableService = { saveEntradaDurable, processNextEntradaDurable: vi.fn().mockResolvedValue(false) };

const mensaje = (id: string, remitente: string) => ({ id, from_user_id: remitente, timestamp: "1", type: "text", text: { body: "hola" } });

beforeEach(() => {
  saveEntradaDurable.mockReset().mockResolvedValue(undefined);
  perimetro.mockReset().mockResolvedValue({ action: PerimeterAction.CONTINUE });
  rechazar.mockClear();
});

describe("partición durable del webhook de WhatsApp", () => {
  it("aísla cada mensaje con su contacto y persiste estados e identidades una sola vez", async () => {
    const primero = mensaje("m1", "AR.primero");
    const segundo = mensaje("m2", "AR.segundo");
    const contactos = [
      { user_id: "AR.primero", profile: { name: "Ana" } },
      { user_id: "AR.segundo", profile: { name: "Luis" } },
      { user_id: "AR.ajeno" },
    ];
    const estados = [
      { id: "salida", status: "sent" },
      { id: "salida", status: "read" },
    ];
    const cambio = [{ user_id: { previous: "AR.anterior", current: "AR.actual" } }];
    expect(
      await persistEntradaDurableWebhook(
        {
          entry: [
            { changes: [{ value: { messages: [primero, segundo], contacts: contactos, statuses: estados, user_id_update: cambio } }] },
          ],
        },
        durableService,
      ),
    ).toBe(5);
    expect(saveEntradaDurable.mock.calls.map(([valor]) => valor)).toEqual([
      { messages: [primero], contacts: [contactos[0]] },
      { messages: [segundo], contacts: [contactos[1]] },
      { statuses: [estados[0]] },
      { statuses: [estados[1]] },
      { user_id_update: cambio },
    ]);
    expect(new Set(saveEntradaDurable.mock.calls.map(([, clave]) => clave)).size).toBe(5);
  });

  it("conserva el orden entre entradas y cambios aunque existan secciones vacías", async () => {
    const primero = mensaje("m1", "AR.primero");
    const segundo = mensaje("m2", "AR.segundo");
    expect(
      await persistEntradaDurableWebhook(
        {
          entry: [
            {},
            { changes: [{}, { value: {} }, { value: { messages: [primero] } }] },
            { changes: [{ value: { messages: [segundo], user_id_update: [] } }] },
          ],
        },
        durableService,
      ),
    ).toBe(2);
    expect(saveEntradaDurable.mock.calls.map(([valor]) => valor.messages?.[0].id)).toEqual(["m1", "m2"]);
    expect(saveEntradaDurable.mock.calls[0][0].contacts).toBeUndefined();
  });

  it("un webhook sin eventos no crea registros", async () => {
    expect(await persistEntradaDurableWebhook({}, durableService)).toBe(0);
    expect(saveEntradaDurable).not.toHaveBeenCalled();
  });

  it("espera la persistencia de cada evento antes de avanzar y de confirmar el resultado", async () => {
    const bloqueo = Promise.withResolvers<void>();
    const iniciado = Promise.withResolvers<void>();
    saveEntradaDurable.mockImplementationOnce(() => {
      iniciado.resolve();
      return bloqueo.promise;
    });
    const pendiente = persistEntradaDurableWebhook(
      {
        entry: [{ changes: [{ value: { messages: [mensaje("m1", "AR.primero"), mensaje("m2", "AR.segundo")] } }] }],
      },
      durableService,
    );
    await iniciado.promise;
    expect(saveEntradaDurable).toHaveBeenCalledOnce();
    bloqueo.resolve();
    expect(await pendiente).toBe(2);
    expect(saveEntradaDurable).toHaveBeenCalledTimes(2);
  });

  it("reutiliza la clave de un mensaje repetido sin colisionar con otro estado de entrega", async () => {
    const valor = {
      messages: [mensaje("repetido", "AR.primero")],
      statuses: [
        { id: "salida", status: "sent" },
        { id: "salida", status: "read" },
      ],
    };
    await persistEntradaDurableWebhook({ entry: [{ changes: [{ value: valor }, { value: valor }] }] }, durableService);
    expect(saveEntradaDurable.mock.calls[0][1]).toBe(saveEntradaDurable.mock.calls[3][1]);
    expect(saveEntradaDurable.mock.calls[1][1]).not.toBe(saveEntradaDurable.mock.calls[2][1]);
  });

  it("propaga el error de persistencia y no procesa los eventos restantes", async () => {
    const error = new TypeError("fallo de persistencia simulado");
    saveEntradaDurable.mockRejectedValueOnce(error);
    await expect(
      persistEntradaDurableWebhook(
        {
          entry: [{ changes: [{ value: { messages: [mensaje("m1", "AR.primero"), mensaje("m2", "AR.segundo")] } }] }],
        },
        durableService,
      ),
    ).rejects.toBe(error);
    expect(saveEntradaDurable).toHaveBeenCalledOnce();
  });

  it("aplica el perímetro antes de persistir y no conserva eventos descartados o rechazados", async () => {
    perimetro
      .mockResolvedValueOnce({ action: PerimeterAction.DROP })
      .mockResolvedValueOnce({ action: PerimeterAction.REJECT, reply: "Aviso" });
    expect(
      await persistEntradaDurableWebhook(
        {
          entry: [{ changes: [{ value: { messages: [mensaje("m1", "chat1"), mensaje("m2", "chat2"), mensaje("m3", "chat3")] } }] }],
        },
        durableService,
      ),
    ).toBe(1);
    expect(saveEntradaDurable).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ messages: [mensaje("m3", "chat3")] }),
      "mensaje:m3",
    );
    expect(rechazar).toHaveBeenCalledExactlyOnceWith("chat2", "Aviso");
    expect(perimetro.mock.invocationCallOrder[2]).toBeLessThan(saveEntradaDurable.mock.invocationCallOrder[0]);
  });
});
