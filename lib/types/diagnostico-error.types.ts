export type DiagnosticCauseDetails = {
  sourceType: string;
  sourceCode: string | undefined;
  sourceTrace: readonly string[] | undefined;
};
