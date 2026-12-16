import { z } from "zod";
import {
  recommendationResultSchema,
  poiSchema,
  weatherSchema,
  type RecommendationRequest,
  type Capabilities,
} from "../domain";
import {
  aiStateSchema,
  aiStreamEventSchema,
  type AIState,
  type AIStreamEvent,
  type AIConnectionInput,
  type AITaskRoute,
  type AIRunRequest,
} from "../domain";
import { getSettings } from "../storage/db";
let accessToken = "";
let tokenBase = "";
export function setAccessToken(token: string, serviceUrl = "") {
  tokenBase = validateServiceUrl(serviceUrl);
  accessToken = token.trim();
}
export class ServiceError extends Error {
  constructor(
    message: string,
    public code = "UNAVAILABLE",
  ) {
    super(message);
    this.name = "ServiceError";
  }
}
export function validateServiceUrl(value: string) {
  if (!value.trim()) return "";
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash)
    throw new Error("服务地址不能包含凭证、查询参数或片段");
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    )
  )
    throw new Error("远程服务必须使用 HTTPS");
  return url.href.replace(/\/$/, "");
}
export async function apiRequest(
  path: string,
  init: RequestInit = {},
  timeout = 15000,
): Promise<unknown> {
  const settings = await getSettings();
  const base = validateServiceUrl(settings.serviceUrl);
  if (!base)
    throw new ServiceError(
      "尚未配置在线服务，可继续使用本地功能",
      "NOT_CONFIGURED",
    );
  const controller = new AbortController();
  const abort = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) abort();
  else init.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(
    () => controller.abort(new DOMException("服务请求超时", "TimeoutError")),
    timeout,
  );
  try {
    const response = await fetch(`${base}/api/v1${path}`, {
      ...init,
      redirect: "error",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(base === tokenBase && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
    });
    const data = await response.json();
    if (!response.ok)
      throw new ServiceError(
        typeof data?.message === "string" ? data.message : "在线服务暂不可用",
        data?.code || String(response.status),
      );
    return data;
  } catch (e) {
    if (controller.signal.aborted) throw controller.signal.reason;
    throw e;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", abort);
  }
}
export async function probeService(
  baseUrl: string,
  signal?: AbortSignal,
  timeout = 90000,
) {
  const base = validateServiceUrl(baseUrl);
  if (!base)
    throw new ServiceError("请先填写在线服务地址", "NOT_CONFIGURED");
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(
    () =>
      controller.abort(
        new DOMException(
          "免费服务可能正在唤醒，请约一分钟后重试",
          "TimeoutError",
        ),
      ),
    timeout,
  );
  try {
    const response = await fetch(`${base}/healthz`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok)
      throw new ServiceError(
        response.status >= 500
          ? "免费服务正在启动或暂不可用，请稍后重试"
          : "服务健康检查失败",
        `HEALTH_${response.status}`,
      );
    const data = (await response.json().catch(() => null)) as {
      ok?: boolean;
    } | null;
    if (!data?.ok)
      throw new ServiceError("服务返回了无效的健康检查结果", "INVALID_HEALTH");
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (controller.signal.aborted)
      throw new ServiceError(
        String(controller.signal.reason?.message || "服务唤醒超时"),
        "WAKE_TIMEOUT",
      );
    if (error instanceof ServiceError) throw error;
    if (
      error instanceof DOMException &&
      (error.name === "AbortError" || error.name === "TimeoutError")
    )
      throw error;
    throw new ServiceError(
      "无法连接在线服务，免费实例可能正在唤醒",
      "NETWORK",
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
async function serviceContext() {
  const settings = await getSettings();
  const base = validateServiceUrl(settings.serviceUrl);
  if (!base)
    throw new ServiceError(
      "尚未配置在线服务，可继续使用本地功能",
      "NOT_CONFIGURED",
    );
  return {
    base,
    headers: {
      "Content-Type": "application/json",
      ...(base === tokenBase && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    },
  };
}
const capabilitiesSchema = z.object({
  ai: z.boolean(),
  places: z.boolean(),
  weather: z.boolean(),
  map: z.boolean(),
  mapJsKey: z.string(),
  mapProxyUrl: z.string(),
  details: z.object({
    ai: z.object({
      configured: z.boolean(),
      source: z.string(),
      lastSuccessAt: z.number().nullable(),
      lastCheckedAt: z.number().nullable(),
      lastErrorCode: z.string(),
    }),
    places: z.object({
      configured: z.boolean(),
      source: z.string(),
      lastSuccessAt: z.number().nullable(),
      lastCheckedAt: z.number().nullable(),
      lastErrorCode: z.string(),
    }),
    weather: z.object({
      configured: z.boolean(),
      source: z.string(),
      lastSuccessAt: z.number().nullable(),
      lastCheckedAt: z.number().nullable(),
      lastErrorCode: z.string(),
    }),
    map: z.object({
      configured: z.boolean(),
      source: z.string(),
      lastSuccessAt: z.number().nullable(),
      lastCheckedAt: z.number().nullable(),
      lastErrorCode: z.string(),
    }),
  }),
});
export interface AIProvider {
  recommend: (
    input: RecommendationRequest,
    signal: AbortSignal,
  ) => Promise<z.infer<typeof recommendationResultSchema>>;
}
export interface WeatherProvider {
  get: (
    city: string,
    signal: AbortSignal,
  ) => Promise<z.infer<typeof weatherSchema>>;
}
export const services = {
  checkConnection: async (signal?: AbortSignal): Promise<Capabilities> => {
    const settings = await getSettings();
    const base = validateServiceUrl(settings.serviceUrl);
    await probeService(base, signal);
    return capabilitiesSchema.parse(
      await apiRequest("/capabilities", { signal }, 30000),
    );
  },
  capabilities: async (signal?: AbortSignal): Promise<Capabilities> =>
    capabilitiesSchema.parse(await apiRequest("/capabilities", { signal })),
  recommend: async (input: RecommendationRequest, signal: AbortSignal) =>
    recommendationResultSchema.parse(
      await apiRequest(
        "/recommendations",
        { method: "POST", body: JSON.stringify(input), signal },
        60000,
      ),
    ),
  weather: async (city: string, signal: AbortSignal) =>
    weatherSchema.parse(
      await apiRequest(`/weather?city=${encodeURIComponent(city)}`, { signal }),
    ),
  search: async (
    query: {
      keyword: string;
      city: string;
      category?: string;
      longitude?: number;
      latitude?: number;
      radius?: number;
      page?: number;
    },
    signal: AbortSignal,
  ) =>
    z.array(poiSchema).parse(
      await apiRequest(
        `/places/search?${new URLSearchParams(
          Object.entries(query)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, String(v)]),
        )}`,
        { signal },
      ),
    ),
  detail: async (id: string, signal: AbortSignal) =>
    poiSchema.parse(
      await apiRequest(`/places/${encodeURIComponent(id)}`, { signal }),
    ),
  geocode: async (address: string, city: string, signal: AbortSignal) =>
    z.array(poiSchema).parse(
      await apiRequest(`/geocode?${new URLSearchParams({ address, city })}`, {
        signal,
      }),
    ),
  reverse: async (longitude: number, latitude: number, signal: AbortSignal) =>
    z
      .object({ city: z.string(), address: z.string() })
      .parse(
        await apiRequest(
          `/reverse-geocode?longitude=${longitude}&latitude=${latitude}`,
          { signal },
        ),
      ),
  aiState: async (signal?: AbortSignal): Promise<AIState> =>
    aiStateSchema.parse(
      await apiRequest("/ai/state", { signal }, 30000),
    ),
  saveAIConnection: async (
    input: AIConnectionInput,
    signal?: AbortSignal,
  ) =>
    apiRequest(
      "/ai/connections",
      { method: "POST", body: JSON.stringify(input), signal },
      30000,
    ),
  testAIConnection: async (id: string, signal?: AbortSignal) =>
    apiRequest(
      `/ai/connections/${encodeURIComponent(id)}/test`,
      { method: "POST", signal },
      30000,
    ),
  refreshAIModels: async (id: string, signal?: AbortSignal) =>
    apiRequest(
      `/ai/connections/${encodeURIComponent(id)}/refresh-models`,
      { method: "POST", signal },
      30000,
    ),
  removeAIConnection: async (id: string, signal?: AbortSignal) =>
    apiRequest(`/ai/connections/${encodeURIComponent(id)}`, {
      method: "DELETE",
      signal,
    }),
  setAITaskRoutes: async (routes: AITaskRoute[], signal?: AbortSignal) =>
    apiRequest("/ai/task-routes", {
      method: "PUT",
      body: JSON.stringify({ routes }),
      signal,
    }),
  clearAIUsage: async (signal?: AbortSignal) =>
    apiRequest("/ai/usage", { method: "DELETE", signal }),
  clearAIData: async (signal?: AbortSignal) =>
    apiRequest("/ai/state", { method: "DELETE", signal }, 30000),
  startOpenRouterOAuth: async (signal?: AbortSignal) =>
    z
      .object({
        flowId: z.string(),
        expiresAt: z.number(),
      })
      .parse(
        await apiRequest("/ai/oauth/openrouter/start", {
          method: "POST",
          signal,
        }),
      ),
  openRouterOAuthStatus: async (flowId: string, signal?: AbortSignal) =>
    z
      .object({
        status: z.enum(["pending", "complete", "failed", "cancelled"]),
        url: z.string(),
        message: z.string(),
        expiresAt: z.number(),
      })
      .parse(
        await apiRequest(`/ai/oauth/${encodeURIComponent(flowId)}`, {
          signal,
        }),
      ),
  streamAI: async (
    input: AIRunRequest,
    onEvent: (event: AIStreamEvent) => void,
    signal: AbortSignal,
  ) => {
    const { base, headers } = await serviceContext();
    const response = await fetch(`${base}/api/v1/ai/stream`, {
      method: "POST",
      headers,
      body: JSON.stringify(input),
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]),
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => ({}))) as {
        message?: string;
        code?: string;
      };
      throw new ServiceError(
        data.message || "AI 服务暂不可用",
        data.code || String(response.status),
      );
    }
    if (!response.body) throw new ServiceError("AI 流式响应不可用");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > 2_000_000) {
        await reader.cancel();
        throw new ServiceError("AI 响应超过限制，请缩短内容后重试");
      }
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() || "";
      for (const frame of frames) {
        const data = frame
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (!data) continue;
        const event = aiStreamEventSchema.parse(
          JSON.parse(data),
        ) as AIStreamEvent;
        onEvent(event);
      }
    }
  },
};
export class LatestRequest {
  private current?: AbortController;
  private sequence = 0;
  cancel() {
    this.sequence++;
    this.current?.abort(new DOMException("已取消", "AbortError"));
  }
  async run<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    this.cancel();
    const sequence = this.sequence;
    const controller = new AbortController();
    this.current = controller;
    let onAbort!: () => void;
    const canceled = new Promise<never>((_, reject) => {
      onAbort = () => reject(controller.signal.reason);
      controller.signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      const value = await Promise.race([work(controller.signal), canceled]);
      if (sequence !== this.sequence || controller.signal.aborted)
        throw new DOMException("旧请求已取消", "AbortError");
      return value;
    } finally {
      controller.signal.removeEventListener("abort", onAbort);
      if (this.current === controller) this.current = undefined;
    }
  }
}
