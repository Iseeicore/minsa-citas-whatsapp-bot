import Landing from "@/app/components/Landing";
import { PortalVerificacion } from "@/app/components/verificacion-web/PortalVerificacion";
import { isVerificacionWebEnabled } from "@/lib/config/features";
import { PORTAL_TITLE_TEXT } from "@/lib/constants/textos/portal-verificacion";
import { getLoginUrl } from "@/lib/integrations/minsa/wire";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: PORTAL_TITLE_TEXT, robots: { index: false, follow: false } };

export default function VerificacionPage() {
  if (!isVerificacionWebEnabled()) notFound();
  return (
    <>
      <Landing loginUrl={getLoginUrl()} chatEnabled={false} />
      <PortalVerificacion />
    </>
  );
}
