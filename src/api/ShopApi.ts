import { APIResponse, expect } from '@playwright/test';
import { env } from '../config/env';
import { ApiClient } from './ApiClient';
import { CreateOrder, Notification, Order, OrderStatus, Product } from './models';

type Headers = Record<string, string>;

/** Authenticated client for the shop's business endpoints (through the gateway). */
export class ShopApi {
  constructor(private readonly client: ApiClient) {}

  async products(): Promise<Product[]> {
    const res = await this.client.get('/api/products');
    expect(res.status()).toBe(200);
    return res.json();
  }

  setStockRaw(sku: string, stock: unknown): Promise<APIResponse> {
    return this.client.put(`/api/products/${sku}/stock`, { data: { stock } });
  }

  async setStock(sku: string, stock: number): Promise<Product> {
    const res = await this.setStockRaw(sku, stock);
    expect(res.status(), 'set stock').toBe(200);
    return res.json();
  }

  createOrderRaw(payload: Partial<CreateOrder> | Record<string, unknown>, headers: Headers = {}): Promise<APIResponse> {
    return this.client.post('/api/orders', { data: payload, headers });
  }

  async createOrder(payload: CreateOrder, headers: Headers = {}): Promise<Order> {
    const res = await this.createOrderRaw(payload, headers);
    expect(res.status(), `create order: ${await res.text()}`).toBe(201);
    return res.json();
  }

  getOrderRaw(id: number | string) {
    return this.client.get(`/api/orders/${id}`);
  }

  async getOrder(id: number): Promise<Order> {
    const res = await this.getOrderRaw(id);
    expect(res.status()).toBe(200);
    return res.json();
  }

  async listOrders(): Promise<Order[]> {
    const res = await this.client.get('/api/orders');
    expect(res.status()).toBe(200);
    return res.json();
  }

  async notifications(orderId: number): Promise<Notification[]> {
    const res = await this.client.get(`/api/notifications?orderId=${orderId}`);
    expect(res.status()).toBe(200);
    return res.json();
  }

  /** Polls until the async saga settles the order in the expected status. */
  async waitForStatus(orderId: number, status: OrderStatus, timeout = env.flowTimeoutMs): Promise<Order> {
    await expect
      .poll(async () => (await this.getOrder(orderId)).status, {
        message: `order ${orderId} should become ${status}`,
        timeout,
        intervals: [500, 1000, 2000],
      })
      .toBe(status);
    return this.getOrder(orderId);
  }

  async waitForNotification(orderId: number, type: Notification['type'], timeout = env.flowTimeoutMs) {
    await expect
      .poll(async () => (await this.notifications(orderId)).map((n) => n.type), {
        message: `notification ${type} for order ${orderId}`,
        timeout,
        intervals: [500, 1000, 2000],
      })
      .toContain(type);
  }
}
