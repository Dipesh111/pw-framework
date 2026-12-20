import { DbClient } from './DbClient';

/** Read-only queries against each service's own schema (database-per-service). */
export class ShopDb {
  constructor(private readonly db: DbClient) {}

  async order(id: number) {
    return (await this.db.query('SELECT * FROM orders.orders WHERE id = $1', [id]))[0];
  }
  async payment(orderId: number) {
    return (await this.db.query('SELECT * FROM payments.payments WHERE order_id = $1', [orderId]))[0];
  }
  async reservation(orderId: number) {
    return (await this.db.query('SELECT * FROM inventory.reservations WHERE order_id = $1', [orderId]))[0];
  }
  async stock(sku: string): Promise<number> {
    return (await this.db.query('SELECT stock FROM inventory.products WHERE sku = $1', [sku]))[0]?.stock;
  }
  async notifications(orderId: number) {
    return this.db.query('SELECT * FROM notifications.notifications WHERE order_id = $1 ORDER BY id', [orderId]);
  }
  async user(username: string) {
    return (await this.db.query('SELECT * FROM auth.users WHERE username = $1', [username]))[0];
  }
  async spanCount(correlationId: string): Promise<number> {
    return Number((await this.db.query('SELECT count(*) AS n FROM tracing.spans WHERE correlation_id = $1', [correlationId]))[0].n);
  }
}
