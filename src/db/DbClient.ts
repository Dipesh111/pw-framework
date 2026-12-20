import { Pool } from 'pg';
import { env } from '../config/env';

/** Lazy Postgres client (connects only when a test actually queries). */
export class DbClient {
  private pool?: Pool;

  async query<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (!env.db.enabled) throw new Error('DB not configured (set DB_URL)');
    if (!this.pool) {
      // Managed Postgres uses private CAs: strip sslmode and set ssl explicitly
      const url = new URL(env.db.url);
      const sslmode = url.searchParams.get('sslmode');
      url.searchParams.delete('sslmode');
      this.pool = new Pool({
        connectionString: url.toString(),
        ssl: sslmode && sslmode !== 'disable' ? { rejectUnauthorized: false } : undefined,
        max: 3,
      });
    }
    return (await this.pool.query(sql, params)).rows as T[];
  }

  async close() {
    await this.pool?.end();
  }
}
