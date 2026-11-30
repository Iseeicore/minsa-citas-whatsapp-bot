import { postPortalOperacionResponse } from "@/lib/composition/portal-verificacion";
import { PortalVerificacionOperation } from "@/lib/enums/verificacion/portal/portal-verificacion-operation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function POST(request: Request) {
  return postPortalOperacionResponse(request, PortalVerificacionOperation.DOCUMENTO);
}
