# Paula's E-Commerce API

All responses are JSON. Errors use `{ "success": false, "message": "...", "code": "..." }`. UUID path parameters must be valid UUIDs. Customer/admin endpoints require `Authorization: Bearer <access token>` and enforce the database role, not a token claim.

## Authentication

| Method | Path | Access | Body / purpose |
| --- | --- | --- | --- |
| GET | `/api/health` | Public | Service liveness. |
| POST | `/api/auth/register` | Public | `{ firstName, lastName, email, password, phone? }`; creates a customer. |
| POST | `/api/auth/login` | Public | `{ email, password }`; customer session. |
| POST | `/api/auth/google` | Public | `{ idToken }`; customer Google sign-in when configured. |
| POST | `/api/auth/refresh` | Refresh cookie + CSRF header | Rotates customer session. |
| POST | `/api/auth/logout` | Refresh cookie + CSRF header | Revokes customer session. |
| GET | `/api/auth/me` | Customer | Current customer. |
| POST | `/api/admin/auth/login` | Public | `{ email, password }`; admin session only. |
| POST | `/api/admin/auth/refresh` | Admin refresh cookie + CSRF header | Rotates admin session. |
| POST | `/api/admin/auth/logout` | Admin refresh cookie + CSRF header | Revokes admin session. |
| GET | `/api/admin/auth/me` | Admin | Current admin. |

## Catalog and shipping

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/categories`, `/api/categories/:id` | Public | Active categories. |
| GET | `/api/admin/categories`, `/api/admin/categories/:id` | Admin | All categories and detail. |
| POST | `/api/admin/categories` | Admin | Create category. |
| PATCH | `/api/admin/categories/:id`, `/api/admin/categories/:id/status` | Admin | Update category or activation. |
| DELETE | `/api/admin/categories/:id` | Admin | Delete an empty category. |
| GET | `/api/shipping-rates`, `/api/shipping-rates/:code` | Public | Active shipping rates. |
| GET | `/api/admin/shipping-rates`, `/api/admin/shipping-rates/governorates`, `/api/admin/shipping-rates/:id` | Admin | Shipping administration reads. |
| POST | `/api/admin/shipping-rates` | Admin | `{ governorateCode, cost, isActive? }`. |
| PATCH | `/api/admin/shipping-rates/:id`, `/api/admin/shipping-rates/:id/status` | Admin | Update shipping rate or activation. |
| DELETE | `/api/admin/shipping-rates/:id` | Admin | Remove a rate. |

## Products and images

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/products` | Public | Active, non-archived products. Query: `search`, `categoryId`, `page`, `pageSize`, and `sort` (`newest`, `price_asc`, `price_desc`, `name_asc`). |
| GET | `/api/products/:productId` | Public | Active product details, images, and live variants. |
| GET | `/api/admin/products` | Admin | Product management listing. Adds `isActive=true\|false` filter and includes archived products when no filter is supplied. |
| POST | `/api/admin/products` | Admin | Creates a product and 1–100 variants atomically. Requires `name`, `sku`, `categoryId`, `price`, and `variants`. |
| GET / PATCH / DELETE | `/api/admin/products/:productId` | Admin | Read, partially update, or archive a product. Delete is a soft archive; it also deactivates its non-deleted variants. |
| POST | `/api/admin/products/:productId/images` | Admin | Upload 1–10 images using JSON `{ "images": [{ "data": "data:image/png;base64,...", "isPrimary": true }] }`. JPEG, PNG, and WebP only; 5 MB decoded maximum per image. |
| PUT | `/api/admin/products/:productId/images/order` | Admin | `{ "imageIds": ["…"] }`, containing every image of this product exactly once. |
| PUT | `/api/admin/products/:productId/images/:imageId/primary` | Admin | Sets the sole primary image. |
| DELETE | `/api/admin/products/:productId/images/:imageId` | Admin | Removes the image record and then its exact Cloudinary public ID. A provider failure restores the database record for retry. |

Product creation example:

```json
{
  "name": "Cotton Shirt",
  "sku": "SHIRT-001",
  "categoryId": "a UUID",
  "price": "499.00",
  "discountType": "PERCENTAGE",
  "discountValue": "10.00",
  "variants": [{ "color": "Black", "size": "M", "stockQuantity": 12 }]
}
```

## Variants and inventory

All endpoints below are admin-only: `GET/POST /api/admin/products/:productId/variants`; `GET/PATCH/DELETE /api/admin/variants/:variantId`; `PATCH /api/admin/variants/:variantId/status`; `POST /api/admin/variants/:variantId/restore`; `GET/PUT /api/admin/variants/:variantId/stock`; and `POST /api/admin/variants/:variantId/stock/adjust`. Stock writes require compare-and-set `expectedQuantity` or an integer `delta`.

## Checkout, saved address, and payments

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET / PUT | `/api/addresses/me` | Customer | Fetch or replace the single saved address. PUT requires `{ fullName, phone, governorateCode, city, area, street, buildingNumber, apartmentNumber?, deliveryInstructions? }`. |
| POST | `/api/orders/checkout` | Customer | `{ checkoutKey, paymentMethod, items, deliveryAddress }`; calculates all pricing server-side, snapshots the delivery address, and updates the saved address only on success. |
| GET | `/api/orders`, `/api/orders/:orderId` | Customer | Customer's own orders. Query: `page`, `pageSize`. |
| POST | `/api/orders/:orderId/cancel` | Customer | Cancels a pending order once and restores stock once. |
| GET | `/api/orders/:orderId/payment` | Customer | Payment method, status, amount, currency, paid time for own order. |
| GET | `/api/admin/orders`, `/api/admin/orders/:orderId` | Admin | Orders. Query: `status`, `page`, `pageSize`. |
| PATCH | `/api/admin/orders/:orderId/status` | Admin | `{ status, note? }`; allowed state transition only. |
| GET | `/api/admin/orders/:orderId/payment` | Admin | Payment plus confirmation audit fields. |
| POST | `/api/admin/orders/:orderId/payment/confirm` | Admin | `{ adminNote? }`; confirms pending COD/InstaPay only. |

Checkout example:

```json
{
  "checkoutKey": "c2cac9d6-6b7b-48f6-a458-f9e5d4fba513",
  "paymentMethod": "CASH_ON_DELIVERY",
  "items": [{ "productId": "…", "variantId": "…", "quantity": 2 }],
  "deliveryAddress": { "fullName": "Mona Ali", "phone": "01012345678", "governorateCode": "cairo", "city": "Cairo", "area": "Maadi", "street": "Street", "buildingNumber": "12" }
}
```

Successful lists return `{ success: true, data: { <resource>: [...], page, pageSize } }`. Money fields are decimal strings in EGP, for example `"125.00"`.

Saved-address success example:

```json
{ "success": true, "data": { "address": { "fullName": "Mona Ali", "governorateCode": "cairo", "city": "Cairo", "area": "Maadi", "street": "Street", "buildingNumber": "12", "apartmentNumber": null, "deliveryInstructions": null } } }
```

Validation-error example:

```json
{ "success": false, "message": "Validation failed.", "code": "VALIDATION_ERROR", "details": [{ "field": "quantity", "message": "quantity must be an integer." }] }
```

## Dashboard

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/admin/dashboard/statistics?from=YYYY-MM-DD&to=YYYY-MM-DD&interval=day\|month` | Admin | Summary cards and paid-revenue chart. Defaults to the most recent 30 UTC calendar days. Daily ranges allow up to 366 days; monthly ranges up to ten years. |
| GET | `/api/admin/dashboard/sales-comparison?from=YYYY-MM-DD&to=YYYY-MM-DD&compareFrom=YYYY-MM-DD&compareTo=YYYY-MM-DD` | Admin | Paid non-cancelled revenue for two inclusive UTC date periods. |

`statistics.summary` returns `totalOrders`, `totalCategories`, `totalProducts`, `paidRevenue`, and `paidPaymentCount`. `salesChart` contains `{ date, revenue, paymentCount }`. Pending payments and cancelled orders never count as paid revenue.

## Storefront content and contact messages

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/api/content` | Public | Active database-backed storefront content, ordered by `sortOrder`. |
| GET | `/api/admin/content` | Admin | All storefront content items. |
| POST | `/api/admin/content` | Admin | Create `{ key, value, isActive?, sortOrder? }`; `value` is a JSON object or array. |
| GET / PATCH / DELETE | `/api/admin/content/:key` | Admin | Read, edit, or remove a content item. |
| POST | `/api/contact-messages` | Public | Send `{ name, email, subject, message }`; rate limited and stored for admins. |
| GET | `/api/admin/contact-messages` | Admin | List customer contact messages, newest first. |
| PATCH | `/api/admin/contact-messages/:messageId/read` | Admin | Mark a contact message as read. |
| GET / POST | `/api/admin/assets` | Admin | List uploaded site images or upload one `{ data, sectionKey? }`; JPEG, PNG, and WebP data URIs only. |
| DELETE | `/api/admin/assets/:assetId` | Admin | Delete an unreferenced site image from the database and Cloudinary. |

The customer frontend reads keys such as `about` and `contact` from `/api/content`. Separate `announcement-*` and `hero-slide-*` records support individual active states and display order; grouped `announcements` and `hero-slides` values remain supported for compatibility. Content JSON is intentionally stored in the database so the admin dashboard can update it without a frontend deployment.

## Environment and external integrations

Required configuration is documented in `.env.example`: database URLs, JWT secret, CORS origin, cookies, proxy hops, Google OAuth, Cloudinary, and seed-admin fields. Product image management uses Cloudinary server-side only; configure `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`, then use the image endpoints above. Data-URI uploads are validated before provider calls. No Visa gateway provider, credentials, webhook secret, or Visa integration exists in this repository; no Visa payment session or webhook is currently available.
