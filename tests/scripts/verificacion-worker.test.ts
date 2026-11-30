import { runVerificacionWorkerFixture } from "@/tests/support/worker-verificacion";
import { createVerificacionWorkerCliFixture } from "@/tests/support/verificacion-worker-cli";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const secret = "worker-servidor-prueba-0123456789abcdef";
const env = { NODE_ENV: "test", WEB_VERIFICATION_WORKER_SECRET: secret, MINSA_RESPONDE_PUBLIC_URL: "https://example.test" };
const delivered = () => new Response(`SQL DNI 12345678 ${secret}`, { status: 200 });
afterEach(() => vi.restoreAllMocks());

describe("worker autónomo de verificación", () => {
  it("carga como un único archivo sin package.json, lib ni dependencias externas", () => {
    const fixture = createVerificacionWorkerCliFixture();
    try {
      const source = `const module = await import(${JSON.stringify(pathToFileURL(fixture.workerPath).href)}); console.log(typeof module.createVerificacionWorkerService);`;
      const output = execFileSync(process.execPath, ["--input-type=module", "-e", source], {
        encoding: "utf8",
        env: { NODE_OPTIONS: process.env.NODE_OPTIONS, NODE_ENV: "test", SystemRoot: process.env.SystemRoot },
      });
      expect(output.trim()).toBe("function");
    } finally {
      fixture.dispose();
    }
  });

  it.each([
    ["HTTP 503", "globalThis.fetch = async () => new Response(null, { status: 503 });"],
    ["transporte", "globalThis.fetch = async () => { throw new Error('MARCADOR_TRANSPORTE'); };"],
  ])("publica worker_failed en stderr y devuelve exit 1 ante %s", (_scenario, loaderSource) => {
    const fixture = createVerificacionWorkerCliFixture();
    try {
      const result = fixture.execute({ env, loaderSource });
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(JSON.parse(result.stderr)).toMatchObject({ event: "verificacion.worker_failed", success: false });
      expect(result.stderr).not.toContain("MARCADOR_TRANSPORTE");
      expect(result.stderr).not.toContain(secret);
    } finally {
      fixture.dispose();
    }
  });
  it("omite el lote por defecto y transmite el secreto exclusivamente en cabecera", async () => {
    const send = vi.fn<typeof fetch>(async () => delivered());
    const write = vi.fn();
    expect(await runVerificacionWorkerFixture({ env, once: true, send, write })).toBe(true);
    const [url, options] = send.mock.calls[0];
    expect(url).toBe("https://example.test/api/interno/verificacion/mantenimiento");
    expect(new Headers(options?.headers).get("authorization")).toBe(`Bearer ${secret}`);
    expect(options?.body).toBe("{}");
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(write).toHaveBeenCalledWith({ event: "verificacion.worker", success: true, status: 200, backfillCompleted: false });
    expect(JSON.stringify(write.mock.calls)).not.toMatch(/SQL|12345678|Bearer|worker-servidor/);
  });

  it.each([
    { MINSA_RESPONDE_PUBLIC_URL: "https://usuario:clave@example.test" },
    { MINSA_RESPONDE_PUBLIC_URL: "https://example.test/otra-ruta" },
    { MINSA_RESPONDE_PUBLIC_URL: "http://remoto.test" },
    { WEB_VERIFICATION_WORKER_SECRET: "corto" },
    { WEB_VERIFICATION_WORKER_TIMEOUT_MS: "50001" },
    { WEB_VERIFICATION_WORKER_BATCH_SIZE: "0" },
    { WEB_VERIFICATION_WORKER_INTERVAL_MS: "0" },
  ])("valida sus parámetros y no publica valores inválidos: %j", async (change) => {
    const send = vi.fn<typeof fetch>();
    const write = vi.fn();
    const run = runVerificacionWorkerFixture({ env: { ...env, ...change }, once: true, send, write });
    await expect(run).rejects.toMatchObject({ name: "InvalidVerificacionWorkerConfigError", code: Object.keys(change)[0] });
    expect(send).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it("delega al servidor el máximo de capacidad y registra el rechazo sin copiar su cuerpo", async () => {
    const send = vi.fn<typeof fetch>(async () => new Response(secret, { status: 400 }));
    const write = vi.fn();
    expect(
      await runVerificacionWorkerFixture({ env: { ...env, WEB_VERIFICATION_WORKER_BATCH_SIZE: "101" }, once: true, send, write }),
    ).toBe(false);
    expect(send.mock.calls[0][1]?.body).toBe('{"limite":101}');
    expect(write).toHaveBeenCalledWith({ event: "verificacion.worker_failed", success: false, status: 400, backfillCompleted: false });
    expect(JSON.stringify(write.mock.calls)).not.toContain(secret);
  });

  it.each(["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "UND_ERR_CONNECT_TIMEOUT"])(
    "conserva código %s y traza interna sin el mensaje sensible",
    async (code) => {
      const cause = Object.assign(new Error(`SQL ${secret}`), { code });
      const error = new TypeError("fetch failed", { cause });
      const write = vi.fn();
      expect(
        await runVerificacionWorkerFixture({
          env,
          once: true,
          send: vi.fn(async () => {
            throw error;
          }),
          write,
        }),
      ).toBe(false);
      expect(write).toHaveBeenCalledWith({
        event: "verificacion.worker_failed",
        success: false,
        diagnostic: { sourceType: "TypeError", sourceCode: code, sourceTrace: expect.any(Array) },
      });
      expect(JSON.stringify(write.mock.calls)).not.toMatch(/SQL|fetch failed|worker-servidor/);
    },
  );

  it("conserva la traza de un Error nativo sin mensaje al fallar el transporte", async () => {
    const source = new Error();
    const nativeFrames = source.stack?.split("\n").slice(1);
    source.stack = [source.name, ...(nativeFrames ?? [])].join("\n");
    const write = vi.fn();
    const send = vi.fn(async () => {
      throw source;
    });
    expect(await runVerificacionWorkerFixture({ env, once: true, send, write })).toBe(false);
    expect(nativeFrames?.length).toBeGreaterThan(0);
    expect(write).toHaveBeenCalledWith({
      event: "verificacion.worker_failed",
      success: false,
      diagnostic: { sourceType: "Error", sourceTrace: nativeFrames },
    });
  });
  it("rechaza códigos desconocidos de transporte sin exponer el valor", async () => {
    const cause = Object.assign(new Error("mensaje reservado"), { code: "MARCADOR_PRIVADO" });
    const write = vi.fn();
    await runVerificacionWorkerFixture({
      env,
      once: true,
      send: vi.fn(async () => {
        throw new TypeError("fetch failed", { cause });
      }),
      write,
    });
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ diagnostic: { sourceType: "TypeError", sourceTrace: expect.any(Array) } }),
    );
    expect(JSON.stringify(write.mock.calls)).not.toMatch(/MARCADOR_PRIVADO|mensaje reservado|fetch failed/);
  });

  it("abortar durante una petición detiene el bucle sin registrar el error de cancelación", async () => {
    const controller = new AbortController();
    const write = vi.fn();
    const send = vi.fn(
      (_url: string | URL | Request, options?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error(secret)), { once: true });
          controller.abort();
        }),
    );
    await runVerificacionWorkerFixture({ env, send, write, signal: controller.signal });
    expect(send).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
  });

  it("termina el histórico cuando el servidor confirma su finalización", async () => {
    const send = vi.fn<typeof fetch>(async () => Response.json({ historicoCompletado: true }));
    const write = vi.fn();
    expect(await runVerificacionWorkerFixture({ env, backfill: true, send, write })).toBe(true);
    expect(send.mock.calls[0][1]?.body).toBe('{"enmascararHistorico":true}');
    expect(send).toHaveBeenCalledOnce();
  });

  it("la parada durante la pausa conserva el resultado sin iniciar otra petición", async () => {
    const controller = new AbortController();
    const send = vi.fn<typeof fetch>(async () => delivered());
    const write = vi.fn();
    const wait = vi.fn(async () => {
      controller.abort(new Error("parada de prueba"));
      throw new Error("cancelado", { cause: controller.signal.reason });
    });
    expect(await runVerificacionWorkerFixture({ env, send, write, wait, signal: controller.signal })).toBe(true);
    expect(send).toHaveBeenCalledOnce();
  });
});
