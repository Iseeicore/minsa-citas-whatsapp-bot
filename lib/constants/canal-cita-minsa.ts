import { CanalCitaMinsa } from "@/lib/enums/cita/canal-cita-minsa";
import { SessionChannel } from "@/lib/enums/session-channel";

export const CANAL_CITA_MINSA_POR_CANAL: Readonly<Record<`${SessionChannel}`, CanalCitaMinsa>> = {
  [SessionChannel.WHATSAPP]: CanalCitaMinsa.WHATSAPP,
  [SessionChannel.WEB]: CanalCitaMinsa.WEB,
};
