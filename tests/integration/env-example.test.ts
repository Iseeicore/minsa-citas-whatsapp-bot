import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

const PLATFORM_VARIABLES = new Set(["NODE_ENV", "VERCEL", "NEXT_OUTPUT_STANDALONE"]);

const SECTION_TITLE = /^##### \S/;
const MINIMUM = [
  "META_APP_SECRET",
  "META_WEBHOOK_VERIFY_TOKEN",
  "META_ACCESS_TOKEN",
  "META_PHONE_NUMBER_ID",
  "META_GRAPH_API_VERSION",
  "MINSA_API_HOST",
  "MINSA_INTEGRATION_SECRET",
  "MINSA_CONVERSATION_ID_PLACEHOLDER",
  "MINSA_DIGITAL_APP_URL",
  "SANDBOX_USE_REAL_MINSA",
  "CITA_ALLOWED_DEPARTAMENTOS",
  "AI_PROVIDER",
  "GOOGLE_CLIENT_API",
  "GOOGLE_AI_MODEL",
  "GOOGLE_AI_BASE_URL",
  "SANDBOX_USE_REAL_AI",
  "SANDBOX_ENABLED",
  "SANDBOX_ALLOWED_ORIGINS",
  "DATABASE_ENABLED",
];

const allLines = read(".env.example")
  .split(/\r?\n/)
  .filter((line) => line.trim() !== "");
const exampleLines = allLines.filter((line) => !SECTION_TITLE.test(line));
const exampleNames = exampleLines.map((line) => line.split("=")[0]);

function findEnvironmentCatalogSource(file: string, source: ts.SourceFile, catalogName: string): [ts.SourceFile, string] {
  const bindings = source.statements.filter(ts.isImportDeclaration).flatMap((statement) => {
    const namedBindings = statement.importClause?.namedBindings;
    if (!namedBindings || !ts.isNamedImports(namedBindings)) return [];
    const binding = namedBindings.elements.find((element) => element.name.text === catalogName);
    if (!binding || !ts.isStringLiteralLike(statement.moduleSpecifier)) return [];
    return [{ moduleName: statement.moduleSpecifier.text, importedName: binding.propertyName?.text ?? binding.name.text }];
  });
  const [binding] = bindings;
  if (!binding) return [source, catalogName];
  const base = binding.moduleName.startsWith("@/") ? binding.moduleName.slice(2) : path.join(path.dirname(file), binding.moduleName);
  const catalogFile = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`].find((candidate) => fs.existsSync(path.join(ROOT, candidate)));
  if (!catalogFile) return [source, catalogName];
  return [ts.createSourceFile(catalogFile, read(catalogFile), ts.ScriptTarget.Latest, true), binding.importedName];
}

function readEnvironmentCatalogValue(source: ts.SourceFile, catalogName: string, memberName: string): string | undefined {
  const declaration = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => statement.declarationList.declarations)
    .find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === catalogName);
  const initializer = declaration?.initializer;
  if (!initializer) return undefined;
  const value = ts.isAsExpression(initializer) ? initializer.expression : initializer;
  if (!ts.isObjectLiteralExpression(value)) return undefined;
  for (const property of value.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    if (!ts.isStringLiteralLike(property.initializer)) continue;
    if (property.name.getText(source).replace(/^["']|["']$/g, "") === memberName) return property.initializer.text;
  }
  return undefined;
}

function findCatalogEnvironmentVariables(file: string, text: string): string[] {
  const references = [...text.matchAll(/(?<![\w])(?:env|entorno)\[([\w$]+)\.([\w$]+)\]/g)];
  if (references.length === 0) return [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return references.flatMap((reference) => {
    const [catalogSource, catalogName] = findEnvironmentCatalogSource(file, source, reference[1]);
    const value = readEnvironmentCatalogValue(catalogSource, catalogName, reference[2]);
    return value ? [value] : [];
  });
}
function variablesReadByTheApp(): Set<string> {
  const sources = ["lib", "app"]
    .flatMap((dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" }).map((f) => path.join(dir, f)))
    .filter((file) => /\.(ts|tsx|mjs)$/.test(file) && !file.endsWith(".test.ts"))
    .concat(["next.config.ts", "prisma/schema.prisma", "scripts/verificacion-worker.mjs"]);

  const names = new Set<string>();
  const patterns = [
    /process\.env\.([A-Z0-9_]+)/g,
    /process\.env\["([A-Z0-9_]+)"\]/g,
    /(?<![\w])(?:env|entorno)\.([A-Z][A-Z0-9_]+)/g,
    /numberFromEnv\("([A-Z0-9_]+)"\)/g,
    /env\("([A-Z0-9_]+)"\)/g,
  ];
  for (const file of sources) {
    const text = read(file);
    for (const pattern of patterns) for (const match of text.matchAll(pattern)) names.add(match[1]);
    for (const name of findCatalogEnvironmentVariables(file, text)) names.add(name);
  }
  const composeWithoutComments = read("docker-compose.yml").replace(/^\s*#.*$/gm, "");
  for (const match of composeWithoutComments.matchAll(/\$\{([A-Z0-9_]+)/g)) names.add(match[1]);

  for (const name of PLATFORM_VARIABLES) names.delete(name);
  return names;
}

describe(".env.example", () => {
  it("detects catalog-indexed reads without counting unused catalog members", () => {
    const source = `const EnvironmentVariable = { USED: "USED_ENV", UNUSED: "UNUSED_ENV" } as const;
      const value = env[EnvironmentVariable.USED];`;
    expect(findCatalogEnvironmentVariables("catalog-fixture.ts", source)).toEqual(["USED_ENV"]);
  });

  it("is a bare NAME=value list: no comments or inline notes, only the two section titles", () => {
    for (const line of exampleLines) expect(line).toMatch(/^[A-Z][A-Z0-9_]*=[^#\s]*$/);
    expect(allLines.filter((line) => SECTION_TITLE.test(line))).toHaveLength(2);
  });

  it("opens with the minimum block: exactly what the MINSA Docker server needs", () => {
    const [first, second] = allLines.map((line, index) => (SECTION_TITLE.test(line) ? index : -1)).filter((i) => i >= 0);
    expect(first).toBe(0);
    expect(allLines.slice(1, second).map((line) => line.split("=")[0])).toEqual(MINIMUM);
  });

  it("lists every variable the app reads, and nothing it does not read", () => {
    expect([...exampleNames].sort()).toEqual([...variablesReadByTheApp()].sort());
  });

  it("lists each variable once", () => {
    expect(new Set(exampleNames).size).toBe(exampleNames.length);
  });
});
