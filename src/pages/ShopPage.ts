import { expect } from '@playwright/test';
import { BasePage } from './BasePage';
import { CARDS, ORDER, uiCard } from '../utils/testData';

export interface UiOrderInput {
  sku: string;
  quantity?: number | string;
  card?: string;
}

export class ShopPage extends BasePage {
  readonly currentUser = this.page.getByTestId('current-user');
  readonly orderError = this.page.getByTestId('order-error');
  readonly lastOrderId = this.page.getByTestId('last-order-id');
  readonly logoutButton = this.page.getByTestId('logout-button');

  async open() {
    await this.goto('/shop');
    await expect(this.currentUser).not.toBeEmpty(); // page finished bootstrapping
  }

  async placeOrder({ sku, quantity = ORDER.quantity.default, card = uiCard(CARDS.ok) }: UiOrderInput) {
    await this.page.getByTestId('product-select').selectOption(sku);
    await this.page.getByTestId('quantity-input').fill(String(quantity));
    await this.page.getByTestId('card-input').fill(card);
    await this.page.getByTestId('place-order-button').click();
  }

  /** Places an order and returns the new order id shown by the UI. */
  async placeOrderAndGetId(input: UiOrderInput): Promise<number> {
    await this.placeOrder(input);
    await expect(this.lastOrderId).toHaveText(/^\d+$/);
    return Number(await this.lastOrderId.innerText());
  }

  orderRow(id: number) {
    return this.page.locator(`[data-test="order-row"][data-order-id="${id}"]`);
  }
  status(id: number) {
    return this.orderRow(id).getByTestId('order-status');
  }
  reason(id: number) {
    return this.orderRow(id).getByTestId('order-reason');
  }
  async openTrace(id: number) {
    await this.orderRow(id).getByTestId('view-trace').click();
  }
  traceSpans(id: number) {
    return this.orderRow(id).getByTestId('trace-span');
  }
  async logout() {
    await this.logoutButton.click();
  }
}
