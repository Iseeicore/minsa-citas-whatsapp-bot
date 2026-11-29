import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const configuracion = ts.createSourceFile("vitest.config.ts", fs.readFileSync("vitest.config.ts", "utf8"), ts.ScriptTarget.Latest, true);
const declaracion = configuracion.statements
  .filter(ts.isVariableStatement)
  .flatMap((nodo) => nodo.declarationList.declarations)
  .find((nodo) => nodo.name.getText(configuracion) === "ARCHIVOS_SOLO_TIPOS");
if (!declaracion?.initializer || !ts.isArrayLiteralExpression(declaracion.initializer)) throw new Error("Lista de contratos ausente");
const archivosSoloTipos = declaracion.initializer.elements.map((nodo) => {
  if (!ts.isStringLiteral(nodo)) throw new Error("La lista de contratos debe contener rutas explícitas");
  return nodo.text;
});

function emiteSoloMarcadorModulo(texto: string, archivo: string): boolean {
  const emitido = ts.transpileModule(texto, {
    fileName: archivo,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const fuente = ts.createSourceFile("emitido.js", emitido, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  return fuente.statements.every(
    (nodo) =>
      ts.isExportDeclaration(nodo) &&
      !!nodo.exportClause &&
      ts.isNamedExports(nodo.exportClause) &&
      nodo.exportClause.elements.length === 0,
  );
}

describe("exclusiones de cobertura para contratos sin ejecución", () => {
  it.each(archivosSoloTipos)("%s no excluye implementaciones ni efectos laterales", (archivo) => {
    expect(emiteSoloMarcadorModulo(fs.readFileSync(path.join(process.cwd(), archivo), "utf8"), archivo)).toBe(true);
  });

  it("incluye sólo contratos nuevos de verificación sin excluir el motor existente", () => {
    const contratos = fs
      .readdirSync("lib/types/verificacion", { recursive: true, encoding: "utf8" })
      .filter((archivo) => archivo.endsWith(".ts"))
      .map((archivo) => `lib/types/verificacion/${archivo.replaceAll(path.sep, "/")}`);
    expect(archivosSoloTipos).toEqual(expect.arrayContaining([...contratos, "lib/types/whatsapp/entrada-durable.types.ts"]));
    expect(archivosSoloTipos).not.toContain("lib/fsm/core/types.ts");
  });

  it("mantiene la configuración como módulo con una sola exportación pública", () => {
    const exportadas = configuracion.statements.filter(
      (nodo) =>
        ts.isExportDeclaration(nodo) || ts.getModifiers(nodo as ts.HasModifiers)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
    );
    expect(exportadas).toEqual([]);
  });

  it.each([
    "export const ejecutar = () => true;",
    "export enum Estado { PENDIENTE }",
    "import 'modulo-con-efecto-lateral'; export type Entrada = string;",
  ])("rechaza una exclusión que ocultaría comportamiento ejecutable: %s", (texto) => {
    expect(emiteSoloMarcadorModulo(texto, "contrato.ts")).toBe(false);
  });
});
