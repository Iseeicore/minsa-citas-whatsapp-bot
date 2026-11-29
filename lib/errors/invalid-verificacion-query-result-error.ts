export class InvalidVerificacionQueryResultError extends Error {
  constructor() {
    super("La consulta de verificación devolvió un resultado incompatible con su contrato.");
    this.name = "InvalidVerificacionQueryResultError";
  }
}
