import type { ApiErrorCode } from "@/lib/enums/api-error-code";
import type { ApiRequestStatus } from "@/lib/enums/api-request-status";

export type ApiErrorBody = { error?: ApiErrorCode; message?: string };

export type ApiErrorTexts = { failed: string; unreachable?: string };

export type ApiState<T> =
  | { status: ApiRequestStatus.IDLE }
  | { status: ApiRequestStatus.LOADING }
  | { status: ApiRequestStatus.DATA; data: T }
  | { status: ApiRequestStatus.ERROR; message: string; lastData?: T; httpStatus?: number };

export type ApiResult<T> = Extract<ApiState<T>, { status: ApiRequestStatus.DATA | ApiRequestStatus.ERROR }>;

export type ApiResponseDecoder<T> = {
  parse(body: unknown): { success: true; data: T } | { success: false };
  errorMessage(data: T): string | undefined;
  parseError?(body: unknown): string | undefined;
};

export type ApiRequestAdapter<T> = {
  transport: typeof fetch;
  decoder: ApiResponseDecoder<T>;
};

export type ApiClient<T> = {
  get: (path: string, init?: Pick<RequestInit, "signal">) => Promise<ApiResult<T>>;
  post: (path: string, body?: unknown) => Promise<ApiResult<T>>;
};

export type Paged<T> = { items: T[]; page: number; totalPages: number };
