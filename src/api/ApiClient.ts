import { APIRequestContext, APIResponse } from '@playwright/test';
import { log } from '../utils/logger';

type FetchOptions = NonNullable<Parameters<APIRequestContext['fetch']>[1]>;

/** Thin wrapper over APIRequestContext: logging + one place for cross-cutting concerns. */
export class ApiClient {
  constructor(private readonly ctx: APIRequestContext) {}

  get(url: string, o?: FetchOptions) { return this.send('GET', url, o); }
  post(url: string, o?: FetchOptions) { return this.send('POST', url, o); }
  put(url: string, o?: FetchOptions) { return this.send('PUT', url, o); }
  delete(url: string, o?: FetchOptions) { return this.send('DELETE', url, o); }

  private async send(method: string, url: string, o: FetchOptions = {}): Promise<APIResponse> {
    const t0 = Date.now();
    const res = await this.ctx.fetch(url, { ...o, method });
    log.debug(`${method} ${url} -> ${res.status()} (${Date.now() - t0}ms)`);
    return res;
  }
}
