import { QueryKind } from "@/lib/enums/query-kind";

export const VERIFICACION_QUERY_KINDS: ReadonlySet<QueryKind> = new Set([
  QueryKind.ISSUE_VERIFICACION_WEB,
  QueryKind.CANCEL_VERIFICACION_WEB,
  QueryKind.CONFIRM_VERIFICACION_VINCULO,
]);
