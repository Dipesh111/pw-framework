import { Consumer, EachMessagePayload, Kafka, KafkaConfig, logLevel } from 'kafkajs';
import { randomUUID } from 'crypto';
import { env } from '../config/env';

export interface DomainEvent {
  eventId: string;
  type: string;
  occurredAt: string;
  correlationId: string;
  orderId?: number;
  source: string;
  data: Record<string, any>;
}
export interface ReceivedEvent {
  topic: string;
  headers: Record<string, string>;
  event: DomainEvent;
}

export const DOMAIN_TOPICS = ['orders.events', 'inventory.events', 'payments.events', 'notifications.events'];

function kafkaConfig(): KafkaConfig {
  const { ca, cert, key, ssl, sasl, brokers } = env.kafka;
  return {
    clientId: 'pw-probe',
    brokers,
    ssl: ssl ? (ca || cert || key ? { ca: ca ? [ca] : undefined, cert, key } : true) : false,
    sasl: sasl as KafkaConfig['sasl'],
    logLevel: logLevel.NOTHING,
    connectionTimeout: 15_000,
  };
}

/**
 * Passive Kafka consumer used by tests to assert on the real event stream
 * (topic, type, payload, headers) independently of the services' own tracing.
 */
export class KafkaProbe {
  private consumer?: Consumer;
  private buffer: ReceivedEvent[] = [];

  async start() {
    if (!env.kafka.enabled) return;
    const kafka = new Kafka(kafkaConfig());
    this.consumer = kafka.consumer({ groupId: `pw-probe-${randomUUID()}` });
    await this.consumer.connect();
    await this.consumer.subscribe({ topics: DOMAIN_TOPICS, fromBeginning: false });
    const joined = new Promise<void>((resolve) => this.consumer!.on(this.consumer!.events.GROUP_JOIN, () => resolve()));
    await this.consumer.run({
      eachMessage: async ({ topic, message }: EachMessagePayload) => {
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(message.headers ?? {})) headers[k] = v?.toString() ?? '';
        this.buffer.push({ topic, headers, event: JSON.parse(message.value!.toString()) });
        if (this.buffer.length > 5000) this.buffer.shift();
      },
    });
    await joined;
    await new Promise((r) => setTimeout(r, 1_000)); // let partition offsets settle
  }

  async stop() {
    await this.consumer?.disconnect();
  }

  eventsFor(orderId: number): ReceivedEvent[] {
    return this.buffer.filter((e) => e.event.orderId === orderId);
  }

  /** Resolves with the first matching event, or throws listing what was actually seen. */
  async waitForEvent(orderId: number, type: string, timeoutMs = env.flowTimeoutMs): Promise<ReceivedEvent> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const hit = this.eventsFor(orderId).find((e) => e.event.type === type);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 200));
    }
    const seen = this.eventsFor(orderId).map((e) => e.event.type).join(', ') || 'none';
    throw new Error(`Event ${type} for order ${orderId} not seen within ${timeoutMs}ms (seen: ${seen})`);
  }
}
