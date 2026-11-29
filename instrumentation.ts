export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportConfigIssues } = await import("@/lib/config/config-errors");
  const { initializeEntradaDurableConfig } = await import("@/lib/config/entrada-durable");
  initializeEntradaDurableConfig();
  reportConfigIssues();
  const { expireStaleInbound } = await import("@/lib/whatsapp/inbound/expire-stale-inbound");
  await expireStaleInbound();
  const { programarCierreOperaciones } = await import("@/lib/auditoria/cierre-operaciones");
  programarCierreOperaciones();
}
