import { findServerImports } from "@/tests/support/browser-boundary";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("frontera del cliente de verificación", () => {
  it("impide que los componentes y hooks del portal dependan de módulos de servidor, también de forma transitiva", () => {
    const archivos = new Map(
      ["app", "lib"].flatMap((carpeta) =>
        fs
          .readdirSync(carpeta, { recursive: true, encoding: "utf8" })
          .filter((archivo) => /\.(ts|tsx|mjs)$/.test(archivo))
          .map((archivo) => {
            const ruta = path.join(carpeta, archivo).replaceAll(path.sep, "/");
            return [ruta, fs.readFileSync(ruta, "utf8")] as const;
          }),
      ),
    );
    const raices = [...archivos]
      .filter(([archivo, texto]) => archivo.startsWith("app/") && /^\s*["']use client["']/.test(texto))
      .map(([archivo]) => archivo);
    expect(raices).toContain("app/components/verificacion-web/PortalVerificacion.tsx");
    expect(findServerImports(raices, archivos)).toEqual([]);
  });

  it.each(["node:crypto", "fs", "next/headers", "next/server", "server-only", "@prisma/client"])(
    "detecta el módulo de servidor %s detrás de otro archivo",
    (modulo) => {
      const archivos = new Map([
        ["app/cliente.ts", '"use client"; import { ejecutar } from "@/lib/intermedio"; ejecutar();'],
        ["lib/intermedio.ts", `import "${modulo}"; export const ejecutar = () => true;`],
      ]);
      expect(findServerImports(["app/cliente.ts"], archivos)).toEqual([`lib/intermedio.ts: ${modulo}`]);
    },
  );

  it("rechaza una lectura privada, incluido el objeto de entorno usado como valor predeterminado", () => {
    const archivos = new Map([["cliente.ts", "export const leer = (entorno = process.env) => entorno.SECRETO;"]]);
    expect(findServerImports(["cliente.ts"], archivos)).toEqual(["cliente.ts: entorno privado"]);
  });

  it("permite contratos solo de tipos y constantes públicas sin arrastrar su servidor", () => {
    const archivos = new Map([
      ["cliente.ts", 'import type { PrismaClient } from "@prisma/client"; export const url = process.env.NEXT_PUBLIC_URL;'],
    ]);
    expect(findServerImports(["cliente.ts"], archivos)).toEqual([]);
  });

  it("permite reexportaciones con todos sus elementos declarados como tipos", () => {
    const archivos = new Map([["cliente.ts", 'export { type PrismaClient } from "@prisma/client";']]);
    expect(findServerImports(["cliente.ts"], archivos)).toEqual([]);
  });

  it.each(["import(`node:crypto`)", "require(`node:crypto`)", 'import {} from "node:crypto";'])(
    "detecta módulos de servidor con carga ejecutable: %s",
    (texto) => {
      const archivos = new Map([["cliente.ts", texto]]);
      expect(findServerImports(["cliente.ts"], archivos)).toEqual(["cliente.ts: node:crypto"]);
    },
  );
  it("detecta un módulo de servidor detrás de un alias del proyecto", () => {
    const archivos = new Map([
      ["app/cliente.ts", '"use client"; import "@/lib/puente";'],
      ["lib/puente.ts", 'import "@/lib/privado";'],
      ["lib/privado.ts", 'import "node:crypto";'],
    ]);
    expect(findServerImports(["app/cliente.ts"], archivos)).toEqual(["lib/privado.ts: node:crypto"]);
  });
});
