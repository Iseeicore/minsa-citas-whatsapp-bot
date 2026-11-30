import type { ConfigErrorCode } from "@/lib/enums/config-error-code";

export type EntradaDurableStartupState = { enabled: boolean; configCodes: readonly ConfigErrorCode[] };
