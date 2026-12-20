export interface Product {
  sku: string;
  name: string;
  priceCents: number;
  stock: number;
}

export interface CreateOrder {
  sku: string;
  quantity: number;
  cardNumber: string;
}

export type OrderStatus = 'PENDING' | 'CONFIRMED' | 'CANCELLED';

export interface Order {
  id: number;
  sku: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  status: OrderStatus;
  cancelReason: string | null;
  correlationId: string;
  createdAt: string;
}

export interface Notification {
  id: number;
  orderId: number;
  type: 'ORDER_CONFIRMED' | 'ORDER_CANCELLED';
  channel: string;
  message: string;
  status: string;
}
