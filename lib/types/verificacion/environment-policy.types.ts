export type VerificacionEnvironmentPolicy = Readonly<{
  publicProtocols: ReadonlySet<string>;
  allowDevelopmentCsp: boolean;
  requireRetention: boolean;
  requireRealMinsa: boolean;
  requireWorker: boolean;
}>;
