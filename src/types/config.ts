export interface ClientConfig {
  apiKey: string;
  baseUrl?: string;
  /** Per-attempt timeout in ms for API requests (not the direct upload to storage). Off by default. */
  timeout?: number;
  /**
   * Extra attempts after a failure (default 0). Rate-limit 429s are retried for any
   * request; network errors, timeouts and 5xx only for GETs. Quota errors never are.
   */
  retries?: number;
  headers?: Record<string, string>;
}
