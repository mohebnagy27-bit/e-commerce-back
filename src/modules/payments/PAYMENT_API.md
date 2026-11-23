# Payments API

`GET /api/orders/:orderId/payment` — authenticated customer; returns the method, current status, amount, currency, and payment time for that customer's order.

`GET /api/admin/orders/:orderId/payment` — authenticated admin; returns the payment plus its confirmation audit fields.

`POST /api/admin/orders/:orderId/payment/confirm` — authenticated admin; optionally accepts `{ "adminNote": "..." }`. It confirms a pending Cash on Delivery or InstaPay payment. Visa, cancelled/returned orders, and already-processed payments are rejected.

Customers have no payment-update endpoint. No endpoint creates refunds, card payments, gateway calls, or automatic payment status changes.
