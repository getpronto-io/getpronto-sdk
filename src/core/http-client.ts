import { ClientConfig } from "../types/config";
import { APIResponse } from "../types/response";
import { SDK_VERSION } from "./version";

/**
 * Custom error class for API errors that includes detailed information
 */
export class APIError extends Error {
  constructor(
    message: string,
    public status: number,
    public statusText: string,
    public headers: Record<string, string> = {},
    public body: any = null
  ) {
    super(message);
    this.name = "APIError";
  }
}

const BASE_RETRY_DELAY_MS = 500;
const MAX_BACKOFF_MS = 8_000;
/** A Retry-After longer than this isn't worth blocking the caller for. */
const MAX_RETRY_AFTER_MS = 30_000;

/**
 * HTTP client for making API requests
 */
export class HttpClient {
  private baseUrl: string;
  private defaultHeaders: Record<string, string>;
  private timeout?: number;
  private retries: number;

  constructor(config: ClientConfig) {
    this.baseUrl = config.baseUrl || "https://api.getpronto.io/v1";
    this.timeout =
      config.timeout && config.timeout > 0 ? config.timeout : undefined;
    this.retries = Math.max(0, Math.floor(config.retries ?? 0));
    this.defaultHeaders = {
      Authorization: `ApiKey ${config.apiKey}`,
      "Content-Type": "application/json",
      "X-Pronto-SDK-Version": SDK_VERSION,
      "X-Pronto-Upload-Source": "sdk",
      ...config.headers,
    };
  }

  /**
   * Makes a GET request
   */
  async get<T>(path: string, options?: RequestInit): Promise<APIResponse<T>> {
    return this.request<T>("GET", path, options);
  }

  /**
   * Makes a POST request
   */
  async post<T>(
    path: string,
    body?: any,
    options?: RequestInit
  ): Promise<APIResponse<T>> {
    const requestOptions: RequestInit = {
      ...options,
      body: body instanceof FormData ? body : JSON.stringify(body),
    };

    return this.request<T>("POST", path, requestOptions);
  }

  /**
   * Makes a PUT request
   */
  async put<T>(
    path: string,
    body?: any,
    options?: RequestInit
  ): Promise<APIResponse<T>> {
    return this.request<T>("PUT", path, {
      ...options,
      body: JSON.stringify(body),
    });
  }

  /**
   * Makes a PATCH request
   */
  async patch<T>(
    path: string,
    body?: any,
    options?: RequestInit
  ): Promise<APIResponse<T>> {
    return this.request<T>("PATCH", path, {
      ...options,
      body: JSON.stringify(body),
    });
  }

  /**
   * Makes a DELETE request
   */
  async delete<T>(
    path: string,
    options?: RequestInit
  ): Promise<APIResponse<T>> {
    return this.request<T>("DELETE", path, options);
  }

  /**
   * Makes an HTTP request, retrying up to `config.retries` times when it is safe to.
   */
  private async request<T>(
    method: string,
    path: string,
    options: RequestInit = {}
  ): Promise<APIResponse<T>> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.attempt<T>(method, path, options);
      } catch (error) {
        const delay =
          attempt < this.retries && !options.signal?.aborted
            ? this.retryDelay(method, error, attempt)
            : null;
        if (delay === null) {
          return this.handleRequestError(error);
        }
        await this.sleep(delay);
      }
    }
  }

  /**
   * How long to wait before retrying, or null when the request shouldn't be retried.
   *
   * - 429 is retried for any method: the server refused before doing anything. A
   *   `quota_exceeded` 429 is not, since it won't clear until the period resets.
   * - Network errors, timeouts and 5xx are retried for GET only — a POST such as
   *   `/upload/confirm` may already have taken effect.
   */
  private retryDelay(
    method: string,
    error: unknown,
    attempt: number
  ): number | null {
    // Anything fetch throws that isn't ours (e.g. TypeError: fetch failed) is a network error.
    if (!(error instanceof APIError)) {
      return method === "GET" ? this.backoff(attempt) : null;
    }

    if (error.status === 429) {
      if (error.body?.error === "quota_exceeded") {
        return null;
      }
      const retryAfter = this.parseRetryAfter(error.headers["retry-after"]);
      if (retryAfter !== null) {
        return retryAfter <= MAX_RETRY_AFTER_MS ? retryAfter : null;
      }
      return this.backoff(attempt);
    }

    const transient = error.status === 0 || error.status >= 500;
    return method === "GET" && transient ? this.backoff(attempt) : null;
  }

  /** Exponential backoff with jitter: ~500ms, ~1s, ~2s … capped at 8s. */
  private backoff(attempt: number): number {
    const ceiling = Math.min(BASE_RETRY_DELAY_MS * 2 ** attempt, MAX_BACKOFF_MS);
    return Math.round(ceiling / 2 + (Math.random() * ceiling) / 2);
  }

  /** Retry-After is either delay-seconds or an HTTP date. */
  private parseRetryAfter(value: string | undefined): number | null {
    if (!value) {
      return null;
    }
    const seconds = Number(value);
    if (Number.isFinite(seconds)) {
      return Math.max(0, seconds * 1000);
    }
    const date = Date.parse(value);
    return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Makes a single HTTP request, aborting it after `config.timeout` ms if set
   */
  private async attempt<T>(
    method: string,
    path: string,
    options: RequestInit
  ): Promise<APIResponse<T>> {
    const url = `${this.baseUrl}${path}`;
    const headers = this.prepareHeaders(options);

    const controller = new AbortController();
    const callerSignal = options.signal;
    const onCallerAbort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) {
      onCallerAbort();
    } else {
      callerSignal?.addEventListener("abort", onCallerAbort, { once: true });
    }

    let timedOut = false;
    const timer = this.timeout
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, this.timeout)
      : undefined;

    try {
      const response = await fetch(url, {
        method,
        headers,
        ...options,
        signal: controller.signal,
      });

      const responseHeaders = this.parseHeaders(response.headers);
      const body = await this.parseResponseBody(response);

      if (!response.ok) {
        this.handleErrorResponse(response, responseHeaders, body);
      }

      return {
        data: body,
        status: response.status,
        headers: responseHeaders,
      };
    } catch (error) {
      if (timedOut) {
        throw new APIError(
          `Request timed out after ${this.timeout}ms`,
          0,
          "Timeout"
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    }
  }

  /**
   * Prepares request headers by merging defaults with provided options
   */
  private prepareHeaders(options: RequestInit): Record<string, string> {
    let headers = { ...this.defaultHeaders };

    if (options.headers) {
      headers = {
        ...headers,
        ...this.normalizeHeaders(options.headers),
      };
    }

    // For FormData, remove Content-Type to let the browser set it
    if (options.body instanceof FormData) {
      delete headers["Content-Type"];
    }

    return headers;
  }

  /**
   * Converts Headers object to a plain object if needed
   */
  private normalizeHeaders(headers: HeadersInit): Record<string, string> {
    if (headers instanceof Headers) {
      const headerObj: Record<string, string> = {};
      headers.forEach((value, key) => {
        headerObj[key] = value;
      });
      return headerObj;
    }

    if (Array.isArray(headers)) {
      return Object.fromEntries(headers);
    }

    return headers as Record<string, string>;
  }

  /**
   * Converts response headers to a plain object
   */
  private parseHeaders(headers: Headers): Record<string, string> {
    const result: Record<string, string> = {};
    headers.forEach((value, key) => {
      result[key] = value;
    });
    return result;
  }

  /**
   * Tries to parse response body as JSON
   */
  private async parseResponseBody(response: Response): Promise<any> {
    try {
      return await response.json();
    } catch (e) {
      return null;
    }
  }

  /**
   * Handles error responses by throwing an APIError
   */
  private handleErrorResponse(
    response: Response,
    headers: Record<string, string>,
    body: any
  ): never {
    const errorMessage =
      body?.message || body?.error || "Unknown error occurred";
    throw new APIError(
      errorMessage,
      response.status,
      response.statusText,
      headers,
      body
    );
  }

  /**
   * Handles request errors (network errors, etc.)
   */
  private handleRequestError(error: any): never {
    // If it's already our APIError, just rethrow it
    if (error instanceof APIError) {
      throw error;
    }

    // For other errors, wrap them in our APIError
    console.error("Request error:", error);
    throw new APIError(
      error.message || "Network error occurred",
      0,
      "NetworkError",
      {},
      null
    );
  }
}
