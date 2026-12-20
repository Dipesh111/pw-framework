import { expect } from '@playwright/test';
import * as allure from 'allure-js-commons';
import { env } from '../config/env';
import { Span, SpanMatcher, Trace, findSequence } from '../utils/spans';
import { ApiClient } from './ApiClient';

/** Reads distributed traces collected by trace-service (every hop of a request across services). */
export class TraceApi {
  constructor(private readonly client: ApiClient) {}

  async get(correlationId: string): Promise<Trace> {
    const res = await this.client.get(`/api/traces/${correlationId}`);
    expect(res.status()).toBe(200);
    return res.json();
  }

  /** Waits until the trace contains `expected` as an ordered subsequence; returns the final trace. */
  async waitForSequence(correlationId: string, expected: SpanMatcher[], timeout = env.flowTimeoutMs): Promise<Trace> {
    await expect
      .poll(
        async () => {
          const t = await this.get(correlationId);
          const r = findSequence(t.spans, expected);
          return r.matched ? 'complete' : `missing ${JSON.stringify(r.missing)} (have ${t.spanCount} spans: ${summary(t.spans)})`;
        },
        { message: `trace ${correlationId}`, timeout, intervals: [500, 1000, 2000] },
      )
      .toBe('complete');
    const trace = await this.get(correlationId);
    // the whole cross-service journey is attached to the Allure report for this test
    await allure.attachment(`distributed trace ${correlationId}`, JSON.stringify(trace, null, 2), { contentType: 'application/json' });
    return trace;
  }
}

const summary = (spans: Span[]) => spans.map((s) => `${s.service}:${s.name}`).join(' > ');
