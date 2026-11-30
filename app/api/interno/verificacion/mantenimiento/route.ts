import { postVerificacionMaintenance } from "@/lib/composition/verificacion-worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export function POST(request: Request) {
  return postVerificacionMaintenance(request);
}
