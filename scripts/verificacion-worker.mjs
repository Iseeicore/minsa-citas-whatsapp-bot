import { pathToFileURL } from "node:url";
import { setTimeout as waitForInterval } from "node:timers/promises";

const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const DEFAULT_INTERVAL_MS = 5 * SECOND_MS;
const DEFAULT_TIMEOUT_MS = 50 * SECOND_MS;
const TRANSPORT_MARGIN_MS = 10 * SECOND_MS;
const MAX_INTERVAL_MS = 60 * MINUTE_MS;
const SECRET_MIN_LENGTH = 32;
const SECRET_MAX_LENGTH = 256;
const SECRET_PATTERN = /^[\x21-\x7e]+$/;
const MAINTENANCE_PATH = "/api/interno/verificacion/mantenimiento";
const ONCE_ARGUMENT = "--once";
const BACKFILL_ARGUMENT = "--backfill";
const USER_ARGUMENTS_START_INDEX = 2;
const WORKER_ARGUMENTS = new Set([ONCE_ARGUMENT, BACKFILL_ARGUMENT]);
const SECURE_PROTOCOLS = new Set(["https:"]);
const LOCAL_PROTOCOLS = new Set(["https:", "http:"]);
const ENVIRONMENT_PROTOCOLS = new Map([
  ["production", SECURE_PROTOCOLS],
  ["development", LOCAL_PROTOCOLS],
  ["test", LOCAL_PROTOCOLS],
]);
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const TRANSPORT_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ECONNABORTED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
  "ABORT_ERR",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);
const MAX_CAUSES = 16;
const ENV = {
  ENVIRONMENT: "NODE_ENV",
  SECRET: "WEB_VERIFICATION_WORKER_SECRET",
  URL: "MINSA_RESPONDE_PUBLIC_URL",
  INTERVAL: "WEB_VERIFICATION_WORKER_INTERVAL_MS",
  TIMEOUT: "WEB_VERIFICATION_WORKER_TIMEOUT_MS",
  BATCH: "WEB_VERIFICATION_WORKER_BATCH_SIZE",
};
const EVENTS = { CYCLE: "verificacion.worker", FAILED: "verificacion.worker_failed", START_FAILED: "verificacion.worker_start_failed" };

class InvalidVerificacionWorkerConfigError extends Error {
  constructor(code, cause) {
    super(`La variable ${code} no tiene una configuración válida para el worker.`, { cause });
    this.name = "InvalidVerificacionWorkerConfigError";
    this.code = code;
  }
}

function findSourceTrace(error) {
  if (!(error instanceof Error)) return undefined;
  const sourceStack = error.stack;
  if (typeof sourceStack !== "string") return undefined;
  const headerText = error.message ? `${error.name}: ${error.message}` : error.name;
  const header = `${headerText}\n`;
  if (!sourceStack.startsWith(header)) return undefined;
  return sourceStack.slice(header.length).split("\n");
}

function findWorkerErrorCauses(error) {
  const causes = [];
  let current = error;
  while (current instanceof Error && !causes.includes(current) && causes.length < MAX_CAUSES) {
    causes.push(current);
    current = current.cause;
  }
  return causes;
}

function getErrorDiagnostic(error) {
  const causes = findWorkerErrorCauses(error);
  const sourceType = [TypeError, RangeError, SyntaxError, Error].find((type) => error instanceof type)?.name ?? "UntypedError";
  const sourceCode = causes.find((cause) => typeof cause.code === "string" && TRANSPORT_CODES.has(cause.code))?.code;
  const sourceTrace = findSourceTrace(error) ?? findSourceTrace(causes.at(-1));
  return { sourceType, ...(sourceCode ? { sourceCode } : {}), ...(sourceTrace ? { sourceTrace } : {}) };
}

function readInteger({ value, fallback, minimum, maximum, variable }) {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new InvalidVerificacionWorkerConfigError(variable);
  if (parsed < minimum) throw new InvalidVerificacionWorkerConfigError(variable);
  if (maximum !== undefined && parsed > maximum) throw new InvalidVerificacionWorkerConfigError(variable);
  return parsed;
}

function readPublicOrigin(env) {
  let publicUrl;
  try {
    publicUrl = new URL(env[ENV.URL]);
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new InvalidVerificacionWorkerConfigError(ENV.URL, getErrorDiagnostic(error));
  }
  const allowedProtocols = ENVIRONMENT_PROTOCOLS.get(env[ENV.ENVIRONMENT]) ?? SECURE_PROTOCOLS;
  if (!allowedProtocols.has(publicUrl.protocol)) throw new InvalidVerificacionWorkerConfigError(ENV.URL);
  if (publicUrl.protocol === "http:" && !LOOPBACK_HOSTS.has(publicUrl.hostname)) throw new InvalidVerificacionWorkerConfigError(ENV.URL);
  if (publicUrl.href !== `${publicUrl.origin}/`) throw new InvalidVerificacionWorkerConfigError(ENV.URL);
  return publicUrl.origin;
}

function readWorkerConfig(env) {
  const secret = env[ENV.SECRET] ?? "";
  if (secret.length < SECRET_MIN_LENGTH || secret.length > SECRET_MAX_LENGTH || !SECRET_PATTERN.test(secret))
    throw new InvalidVerificacionWorkerConfigError(ENV.SECRET);
  return {
    secret,
    url: new URL(MAINTENANCE_PATH, readPublicOrigin(env)).href,
    batchSize: readInteger({ value: env[ENV.BATCH], minimum: 1, variable: ENV.BATCH }),
    intervalMs: readInteger({
      value: env[ENV.INTERVAL],
      fallback: DEFAULT_INTERVAL_MS,
      minimum: SECOND_MS,
      maximum: MAX_INTERVAL_MS,
      variable: ENV.INTERVAL,
    }),
    timeoutMs: readInteger({
      value: env[ENV.TIMEOUT],
      fallback: DEFAULT_TIMEOUT_MS,
      minimum: SECOND_MS,
      maximum: DEFAULT_TIMEOUT_MS,
      variable: ENV.TIMEOUT,
    }),
  };
}

async function postMaintenanceRequest(config, options) {
  const transportDeadline = AbortSignal.timeout(config.timeoutMs + TRANSPORT_MARGIN_MS);
  const requestSignal = AbortSignal.any([options.signal, transportDeadline]);
  return options.send(config.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.secret}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      ...(config.batchSize !== undefined ? { limite: config.batchSize } : {}),
      ...(options.backfill ? { enmascararHistorico: true } : {}),
    }),
    signal: requestSignal,
    redirect: "error",
  });
}

async function sendMaintenance(config, options) {
  try {
    const response = await postMaintenanceRequest(config, options);
    let summary;
    if (options.backfill && response.ok) summary = await response.json();
    else await response.body?.cancel();
    const backfillCompleted = summary?.historicoCompletado === true;
    if (!response.ok) options.write({ event: EVENTS.FAILED, success: false, status: response.status, backfillCompleted });
    else options.write({ event: EVENTS.CYCLE, success: true, status: response.status, backfillCompleted });
    return { success: response.ok, backfillCompleted };
  } catch (error) {
    if (!options.signal.aborted) options.write({ event: EVENTS.FAILED, success: false, diagnostic: getErrorDiagnostic(error) });
    return { success: false, backfillCompleted: false };
  }
}
async function waitMaintenanceInterval(config, options) {
  try {
    await options.wait(config.intervalMs, undefined, { signal: options.signal });
    return true;
  } catch (error) {
    if (!options.signal.aborted) throw error;
    if (error?.cause !== options.signal.reason) throw error;
    return false;
  }
}

async function runMaintenanceCycle(config, options) {
  const outcome = await sendMaintenance(config, options);
  if (options.once || options.signal.aborted || (options.backfill && outcome.backfillCompleted))
    return { ...outcome, shouldContinue: false };
  return { ...outcome, shouldContinue: await waitMaintenanceInterval(config, options) };
}
export function createVerificacionWorkerService({ send, write, wait }) {
  return {
    async runVerificacionWorker({ env, once = false, backfill = false, signal = new AbortController().signal }) {
      const config = readWorkerConfig(env);
      let success = true;
      while (!signal.aborted) {
        const outcome = await runMaintenanceCycle(config, { send, write, wait, signal, backfill, once });
        success = outcome.success;
        if (!outcome.shouldContinue) return success;
      }
      return success;
    },
  };
}

async function startVerificacionWorker() {
  const workerArguments = process.argv.slice(USER_ARGUMENTS_START_INDEX);
  if (workerArguments.some((argument) => !WORKER_ARGUMENTS.has(argument)))
    throw new InvalidVerificacionWorkerConfigError("WORKER_ARGUMENTS");
  const shutdownController = new AbortController();
  const stopWorker = () => shutdownController.abort();
  process.once("SIGINT", stopWorker);
  process.once("SIGTERM", stopWorker);
  try {
    const worker = createVerificacionWorkerService({
      send: globalThis.fetch,
      write: (record) => {
        const line = JSON.stringify(record);
        if (record.success) console.log(line);
        else console.error(line);
      },
      wait: waitForInterval,
    });
    const success = await worker.runVerificacionWorker({
      env: process.env,
      once: workerArguments.includes(ONCE_ARGUMENT),
      backfill: workerArguments.includes(BACKFILL_ARGUMENT),
      signal: shutdownController.signal,
    });
    if (!success && !shutdownController.signal.aborted) process.exitCode = 1;
  } finally {
    process.off("SIGINT", stopWorker);
    process.off("SIGTERM", stopWorker);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startVerificacionWorker().catch((error) => {
    console.error(JSON.stringify({ event: EVENTS.START_FAILED, diagnostic: getErrorDiagnostic(error) }));
    process.exitCode = 1;
  });
}
