import { VERIFICACION_TEXT_ENCODING } from "@/lib/constants/verificacion/crypto";
import { mapErrorCause } from "@/lib/db/error-cause";
import { VerificacionContractErrorCode } from "@/lib/enums/verificacion/verificacion-contract-error-code";
import { InvalidVerificacionContractError } from "@/lib/errors/invalid-verificacion-contract-error";

async function readBoundedBodyChunks(reader: ReadableStreamDefaultReader<Uint8Array>, maxBytes: number): Promise<Buffer[]> {
  const bodyChunks: Buffer[] = [];
  let receivedBytes = 0;
  while (true) {
    const readChunk = await reader.read();
    if (readChunk.done) return bodyChunks;
    receivedBytes += readChunk.value.byteLength;
    if (receivedBytes > maxBytes) {
      await reader.cancel();
      throw new InvalidVerificacionContractError(VerificacionContractErrorCode.JSON_BODY);
    }
    bodyChunks.push(Buffer.from(readChunk.value));
  }
}

export async function readBoundedJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  if (!request.body) throw new InvalidVerificacionContractError(VerificacionContractErrorCode.JSON_BODY);
  const reader = request.body.getReader();
  let bodyChunks: Buffer[];
  try {
    bodyChunks = await readBoundedBodyChunks(reader, maxBytes);
  } finally {
    reader.releaseLock();
  }
  const jsonText = Buffer.concat(bodyChunks).toString(VERIFICACION_TEXT_ENCODING);
  try {
    return JSON.parse(jsonText);
  } catch (error) {
    if (error instanceof SyntaxError)
      throw new InvalidVerificacionContractError(VerificacionContractErrorCode.JSON_BODY, mapErrorCause(error));
    throw error;
  }
}
