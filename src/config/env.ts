import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');
export const TEST_ENV = process.env.TEST_ENV || 'local';

// Precedence: real env vars (Jenkins) > env/.env.<TEST_ENV> > .env.secrets
dotenv.config({ path: path.join(root, 'env', `.env.${TEST_ENV}`) });
dotenv.config({ path: path.join(root, '.env.secrets') });

export type CloudProvider = 'none' | 'browserstack' | 'lambdatest';

/** PEM from env var (with \n escapes) or from a file path in <NAME>_FILE. */
function pem(name: string): string | undefined {
  const v = process.env[name];
  if (v) return v.replace(/\\n/g, '\n');
  const f = process.env[`${name}_FILE`];
  return f ? fs.readFileSync(path.resolve(root, f), 'utf8') : undefined;
}

const baseUrl = process.env.BASE_URL || 'http://localhost:8080';

export const env = {
  name: TEST_ENV,
  baseUrl,
  apiBaseUrl: process.env.API_BASE_URL || baseUrl,
  users: {
    standard: {
      username: process.env.STD_USER || 'qa_user',
      password: process.env.STD_PASSWORD || 'Password123!',
    },
    locked: {
      username: process.env.LOCKED_USER || 'locked_user',
      password: process.env.LOCKED_PASSWORD || 'Password123!',
    },
  },
  /** Optional Jaeger query URL, e.g. http://localhost:16686 (enables OpenTelemetry assertions). */
  jaegerUrl: process.env.JAEGER_URL || '',
  /** Max time to wait for an async business flow (order -> payment -> notification). */
  flowTimeoutMs: Number(process.env.FLOW_TIMEOUT_MS || 45_000),
  db: {
    url: process.env.DB_URL || '',
    enabled: !!process.env.DB_URL,
  },
  kafka: {
    enabled: !!process.env.KAFKA_BROKERS,
    brokers: (process.env.KAFKA_BROKERS || '').split(',').filter(Boolean),
    ssl: process.env.KAFKA_SSL === 'true',
    sasl: process.env.KAFKA_SASL_USERNAME
      ? {
          mechanism: (process.env.KAFKA_SASL_MECHANISM || 'scram-sha-256') as 'scram-sha-256' | 'scram-sha-512' | 'plain',
          username: process.env.KAFKA_SASL_USERNAME,
          password: process.env.KAFKA_SASL_PASSWORD || '',
        }
      : undefined,
    ca: pem('KAFKA_CA'),
    cert: pem('KAFKA_CERT'),
    key: pem('KAFKA_KEY'),
  },
  cloud: {
    provider: (process.env.CLOUD_PROVIDER || 'none') as CloudProvider,
    user: process.env.CLOUD_USERNAME,
    key: process.env.CLOUD_ACCESS_KEY,
    build: process.env.BUILD_TAG || process.env.BUILD_NUMBER || `local-${Date.now()}`,
    workers: Number(process.env.CLOUD_WORKERS || 2),
  },
};
