import { builtinModules } from "node:module";
import path from "node:path";
import ts from "typescript";

const modulosServidor = new Set([
  ...builtinModules,
  ...builtinModules.map((nombre) => `node:${nombre}`),
  "next/server",
  "next/headers",
  "server-only",
]);
const extensiones = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"];

function isTypeOnlyImport(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly || hasTypeOnlyBindings(node.exportClause);
  if (node.importClause?.isTypeOnly) return true;
  return !node.importClause?.name && hasTypeOnlyBindings(node.importClause?.namedBindings);
}

function hasTypeOnlyBindings(bindings?: ts.NamedImportBindings | ts.NamedExportBindings): boolean {
  if (!bindings || (!ts.isNamedImports(bindings) && !ts.isNamedExports(bindings))) return false;
  return bindings.elements.length > 0 && bindings.elements.every((enlace) => enlace.isTypeOnly);
}

function findImportedTargets(source: ts.SourceFile): string[] {
  const importTargets: string[] = [];
  const visitar = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return;
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      !isTypeOnlyImport(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      importTargets.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === "require")
    ) {
      const [destino] = node.arguments;
      if (destino && ts.isStringLiteralLike(destino)) importTargets.push(destino.text);
    }
    ts.forEachChild(node, visitar);
  };
  visitar(source);
  return importTargets;
}

function hasPrivateEnvironmentAccess(source: ts.SourceFile): boolean {
  let hasMatch = false;
  const visitar = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && node.expression.getText(source) === "process.env") {
      hasMatch ||= !node.name.text.startsWith("NEXT_PUBLIC_");
    }
    if (ts.isElementAccessExpression(node) && node.expression.getText(source) === "process.env") {
      hasMatch ||= !ts.isStringLiteral(node.argumentExpression) || !node.argumentExpression.text.startsWith("NEXT_PUBLIC_");
    }
    if (
      node.getText(source) === "process.env" &&
      !ts.isPropertyAccessExpression(node.parent) &&
      !ts.isElementAccessExpression(node.parent)
    ) {
      hasMatch = true;
    }
    ts.forEachChild(node, visitar);
  };
  visitar(source);
  return hasMatch;
}

function resolveLocalModule(sourcePath: string, targetPath: string, sourceFiles: ReadonlyMap<string, string>): string | undefined {
  const modulePath = targetPath.startsWith("@/")
    ? targetPath.slice(2)
    : path.posix.normalize(path.posix.join(path.posix.dirname(sourcePath), targetPath));
  return extensiones.map((extension) => `${modulePath}${extension}`).find((moduleFile) => sourceFiles.has(moduleFile));
}

function analyzeModuleDependencies(moduleFile: string, sourceFiles: ReadonlyMap<string, string>): { errores: string[]; locales: string[] } {
  const source = ts.createSourceFile(moduleFile, sourceFiles.get(moduleFile) ?? "", ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const importTargets = findImportedTargets(source);
  const serverIssues = importTargets
    .filter((targetPath) => modulosServidor.has(targetPath) || targetPath.startsWith("@prisma/client"))
    .map((targetPath) => `${moduleFile}: ${targetPath}`);
  if (hasPrivateEnvironmentAccess(source)) serverIssues.push(`${moduleFile}: entorno privado`);
  const localModules = importTargets
    .filter((targetPath) => targetPath.startsWith("@/") || targetPath.startsWith("."))
    .map((targetPath) => resolveLocalModule(moduleFile, targetPath, sourceFiles))
    .filter((targetPath) => targetPath !== undefined);
  return { errores: serverIssues, locales: localModules };
}

export function findServerImports(rootFiles: readonly string[], sourceFiles: ReadonlyMap<string, string>): string[] {
  const pendingFiles = [...rootFiles];
  const vistos = new Set<string>();
  const serverIssues = new Set<string>();
  while (pendingFiles.length) {
    const moduleFile = pendingFiles.pop()!;
    if (vistos.has(moduleFile)) continue;
    vistos.add(moduleFile);
    const dependencias = analyzeModuleDependencies(moduleFile, sourceFiles);
    dependencias.errores.forEach((error) => serverIssues.add(error));
    pendingFiles.push(...dependencias.locales);
  }
  return [...serverIssues].sort();
}
