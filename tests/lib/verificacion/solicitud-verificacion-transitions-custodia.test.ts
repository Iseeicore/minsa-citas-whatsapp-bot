import { EstadoSolicitudVerificacion } from "@/lib/enums/verificacion/catalogos/estado-solicitud-verificacion";
import { getSolicitudCustodiaChanges } from "@/lib/verificacion/solicitud-verificacion-transitions";
import { describe, expect, it } from "vitest";

describe("cambios puros de una solicitud", () => {
  it("elimina la custodia al cerrar sin modificar los datos recibidos", () => {
    const entrada = { documentoCifrado: "dato-protegido", bearerCifrado: "credencial-protegida", intentosCodigo: 2 };
    const copia = structuredClone(entrada);

    const salida = getSolicitudCustodiaChanges(entrada, EstadoSolicitudVerificacion.CANCELADA);

    expect(entrada).toEqual(copia);
    expect(salida).toMatchObject({ documentoCifrado: null, bearerCifrado: null, intentosCodigo: 2, hashNonceVinculo: null });
  });

  it("retira el desafío al verificar en web sin alterar su entrada", () => {
    const entrada = { twofaId: "desafio-prueba", bearerCifrado: "credencial-protegida" };
    const copia = structuredClone(entrada);

    const salida = getSolicitudCustodiaChanges(entrada, EstadoSolicitudVerificacion.VERIFICADA_PENDIENTE_VINCULO);

    expect(entrada).toEqual(copia);
    expect(salida).toEqual({ twofaId: null, bearerCifrado: "credencial-protegida" });
  });

  it("copia los cambios activos sin compartir un objeto mutable", () => {
    const entrada = { intentosCodigo: 1 };
    const copia = structuredClone(entrada);

    const salida = getSolicitudCustodiaChanges(entrada, EstadoSolicitudVerificacion.ESPERANDO_CODIGO);
    salida.intentosCodigo = 2;

    expect(entrada).toEqual(copia);
  });
});
