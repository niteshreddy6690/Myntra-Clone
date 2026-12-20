<span><img width="45%" alt="Screenshot 2024-02-04 at 2 12 06 PM" src="https://github.com/niteshreddy6690/Myntra-Clone/assets/37637254/74e77347-bb41-455a-9feb-44acb79757fc"></span><span><img width="45%" alt="Screenshot 2024-02-04 at 2 16 55 PM" src="https://github.com/niteshreddy6690/Myntra-Clone/assets/37637254/25c61044-8e73-449e-9ff1-86620abb007c"></span>
<span><img width="45%" alt="Screenshot 2024-02-04 at 2 17 37 PM" src="https://github.com/niteshreddy6690/Myntra-Clone/assets/37637254/94a5c1d8-e4b2-4fd5-a51f-426246afe621"></span>
<span><img width="45%" alt="Screenshot 2024-02-04 at 2 24 30 PM" src="https://github.com/niteshreddy6690/Myntra-Clone/assets/37637254/46ea609c-d905-4ee8-bdc4-7cddfb828b30"></span>
<img width="220" alt="Screenshot 2024-02-04 at 2 30 36 PM" src="https://github.com/niteshreddy6690/Myntra-Clone/assets/37637254/ce2fc4f5-1d36-4a7c-afc8-ed7dc9f671ee">
<img width="220" alt="Screenshot 2024-02-04 at 2 30 15 PM" src="https://github.com/niteshreddy6690/Myntra-Clone/assets/37637254/8cdef6f8-76f6-4bbc-b80e-bb0a834123d7">
<img width="220" alt="Screenshot 2024-02-04 at 2 33 36 PM" src="https://github.com/niteshreddy6690/Myntra-Clone/assets/37637254/e9ed90ba-98e6-42d7-8afa-95ed48f2ee43">











# Myntra Clone 

Myntra clone is E-commeres project built using React, Styled components,Tailwind CSS,RTK,node.js,express.js and MongoDB.







## Live Demo

https://myntra-clone-by-nitesh.netlify.app
## Features

-  Responsive design
-  Clean and modern UI
-  Image Lazyloading
-  JWT Authentication and Authorization 
-  Role based Authentication
-  Cart
-  Wishlist
-  Review 
-  Profile
-  Like or Unlike Review
-  Address  
-  Razorpay payment
-  Order details
-  Cross platform

## Technologies Used

-  ImageKit real-time image (https://imagekit.io/)
-  Blurhash Image placeholder (https://blurha.sh/)
-  Google Firebase for Image storage (https://firebase.google.com/)
## Tech Stack

**Client:** React, RTK,TailwindCSS, Styled Components.

**Server:** Node, Express

**Data Base:** MongoDB


## Getting Started

 1. Clone the repository:

   git clone https://github.com/niteshreddy6690/Myntra-Clone.git 

2. Navigate to the project

   cd client   

     - Install dependencies

            npm install

    - Run the development server

          npm start

       Open http://localhost:3000 in your browser to view the app.


   cd server

    - Install dependencies

        npm install

    - Create `Server/.env` with `DATABASE_URL` set to your MongoDB connection
      string. URL-encode special characters in the username and password
      (for example, `@` becomes `%40`). Do not commit this file.

    - Run the server at port 8080. The server only starts accepting requests
      after MongoDB connects successfully.

          npm start


  cd admin

       - Install dependencies

            npm install

    - Run the development server

          npm start
   
     Open http://localhost:3001 in your browser to view the app.

       

## Appendix

Make sure to creat your own accounts in Firebase,imagekit and add those API key in the .env file 

## Server-controlled checkout

- Configure `KEY_ID` and `KEY_SECRET` in `Server/.env` using Razorpay test
  credentials first. The frontend receives only the public key ID from the
  server; it no longer supplies payment amounts or creates paid orders.
- Configure `RAZORPAY_WEBHOOK_SECRET` and a Razorpay `payment.captured` webhook
  pointing to your publicly accessible HTTPS `/api/payment/webhook` endpoint.
  Configure automatic payment capture in Razorpay. Authorized but uncaptured
  payments are not treated as completed.
- MongoDB must support transactions (Atlas or a replica set). Startup builds
  the unique checkout/payment indexes before accepting requests.
- `POST /api/payment/orders` requires authentication and an owned `addressId`.
  It calculates current prices from stored cart products, saves an immutable
  price/address snapshot, and locks that cart while payment is pending.
  Repeating the request resumes the same checkout; it also reconciles a
  captured payment if the browser callback was lost.
- `POST /api/payment/verify` requires authentication and the Razorpay order ID,
  payment ID and signature. Both the signature and provider-reported order,
  amount, currency, capture and refund status must match. Completion and cart
  archival happen transactionally; duplicate callbacks/webhooks do not create
  another order. The old `/api/order/addOrder` endpoint rejects direct creation.
- Pending carts cannot be edited; resume payment with the original address.
- Bag selection is saved per item. Prices, discounts and payment cover only
  selected items; select all to purchase the entire bag. After a successful
  partial checkout, unselected items remain in a new active bag. Cancelling or
  expiring payment leaves the original bag intact. Selected items can also be
  removed or moved to the wishlist; moving to the wishlist requires sign-in.
- **Abandoned checkout recovery.** Every checkout expires after
  `CHECKOUT_EXPIRY_MINUTES` (default 30). A background worker (every 5 minutes,
  started when `KEY_ID`/`KEY_SECRET` are set) and any retry of
  `POST /api/payment/orders` ask Razorpay for the order's payments first:
  a captured payment completes the order even after the deadline; an
  authorized payment gets `CHECKOUT_PROCESSING_GRACE_MINUTES` (default 120)
  to capture; otherwise the checkout is cancelled and the cart is unlocked
  transactionally. Cancelled checkouts never appear in My Orders.
- **Late payments are refunded, never fulfilled.** If a payment is captured for
  an already-cancelled checkout (through the callback, the webhook, or the
  worker's 48-hour sweep, `CHECKOUT_REFUND_SWEEP_MINUTES`), the full amount is
  refunded once. The refund is claimed atomically and existing provider
  refunds are checked first, so retries cannot refund twice. Refunds that fail
  are retried by the sweep; watch the logs for "Late payment refund failed".
- Pricing preserves the existing whole-rupee product discount calculation and
  free convenience fee. This change does not introduce coupons, SKU inventory
  reservations, customer-initiated cancellation/returns or alerting. Late
  payments older than the sweep window must be refunded manually from the
  Razorpay dashboard. Implement the remaining roadmap items before a production
  commerce launch.

### Validating the payment setup

Run `cd Server && npm run check:payments`. It never prints secrets and checks
required environment variables, signature handling, MongoDB transaction
support, the unique order indexes and, with **test** keys, Razorpay order
creation (live keys are refused unless `--allow-live` is passed). Then complete
the manual test-mode checks it lists: successful payment, webhook delivery,
a lost browser callback, and an abandoned checkout.

## Product variants and inventory

Each purchasable color/size is a `ProductVariant` with its own SKU, price (integer
paise) and stock (`onHand`, `reserved`). Checkout reserves stock atomically in
the same transaction that locks the cart, commits it when payment is verified,
and releases it if the checkout is cancelled or expires, so the last unit cannot
be sold twice. Every on-hand change is recorded in `StockMovement`.

The feature is **off by default**: with `VARIANT_INVENTORY_ENFORCED` unset the
store behaves exactly as before. To roll it out:

1. Take a database backup (for example an Atlas snapshot).
2. `cd Server && npm run migrate:variants` is a read-only dry run. Review it, then
   `npm run migrate:variants -- --apply` migrates legacy products into
   `ProductVariant` color records and `ProductSize` size/SKU/price/stock records.
   It is safe to re-run and migrated stock starts at zero.
3. Enter verified quantities as an admin (`POST /api/variants/:id/stock` with
   `{ "delta": 10, "reason": "initial" }`). `GET /api/variants/product/:productId`
   lists a product's variants; `POST /api/variants` and `PUT /api/variants/:id`
   manage SKUs, prices and `isActive`. Stock levels change only through `/stock`,
   which refuses to drop on-hand below stock held by open checkouts.
4. Set `VARIANT_INVENTORY_ENFORCED=true` and restart. Products with variants now
   show only in-stock sizes and checkout charges and reserves per variant;
   products without variants keep working as before.

Until step 3 is complete, do not enable the flag: migrated variants have no stock,
so those products would show as sold out.

Current limits: there is no admin screen yet (use the API), the cart page still
shows product-level prices so keep variant prices equal to product prices for now,
variants are not deleted (set `isActive: false`), and seller ownership for the
multi-seller marketplace is not built.

## Scheduled sales and coupons

Prices are calculated on the server in this order, in integer paise: product
discount (or variant price) -> best live **promotion** -> **coupon** -> payable.
The bag, the checkout summary and the amount charged all come from this one
calculation, and every order stores the promotion and coupon share per line
(`lineTotalMinor`), which is the basis for future refunds.

**Promotions** (`/api/promotions`, admin only: `GET`, `POST`, `PUT /:id`) apply
automatically between `startsAt` (inclusive) and `endsAt` (exclusive). Scope them
with `productIds` and/or `categoryIds` (a parent category covers its
sub-categories); leave both empty for the whole store. When several match an item,
the highest `priority` wins, then the bigger saving. Use `status: "disabled"` to
stop one early. Example:

    { "name": "Summer sale", "discountType": "percentage", "value": 20,
      "startsAt": "2027-06-01T00:00:00+05:30", "endsAt": "2027-06-11T00:00:00+05:30",
      "categoryIds": ["<men category id>"] }

**Coupons** (`/api/coupons`, admin only, same routes) are entered by customers in
the bag (`POST`/`DELETE /api/carts/coupon`). Fields: `code` (3-20 letters/digits,
cannot be changed later), `discountType`/`value` (percent, or paise for `fixed`),
optional `maxDiscountMinor`, `minSubtotalMinor`, `usageLimit` (total) and
`perUserLimit` (default 1), `excludePromotedItems`, scopes and dates as above.
Customers see a specific reason when a coupon does not apply. One coupon per bag;
it never reduces the total below INR 1.

Usage limits hold under concurrency: a use is claimed atomically when checkout
starts, kept when payment succeeds, and returned if the checkout is cancelled or
expires. `usedCount` cannot be set through the API. Coupon attempts are limited to
10 per minute per customer (in memory, per server instance).

Not yet built: an admin screen (use the API), coupon/promotion handling for
customer cancellations and returns (arrives with the fulfillment phase), and
showing live sale prices on product listing and detail pages (they still show
the product discount; the sale is applied in the bag).

## Order fulfillment, cancellations, returns and refunds

Paid orders move through `ordered -> packed -> shipped -> delivered`; invalid jumps
are refused and every step is kept in the order timeline with who made it.

**Customers** (signed in, own orders only):
- `GET /api/order/:id` shows an order with its returns and refunds.
- `POST /api/order/:id/cancel` works while the order is `ordered` or `packed`. It
  restocks the items, returns the coupon use and refunds the full amount paid.
  Repeating the request is safe.
- `POST /api/order/:id/returns` with `{ "items": [{ "itemId", "quantity", "reason" }] }`
  works for delivered orders within `RETURN_WINDOW_DAYS` (default 14). Reasons:
  `size_issue`, `damaged`, `wrong_item`, `quality`, `not_as_described`,
  `changed_mind`. Partial quantities are allowed; units can't be returned twice.
- My Orders shows the current status and tracking number, with Cancel and Return
  buttons when they are allowed.

**Admins** (`/api/admin`, admin role required):
- `GET /orders?status=`, `PUT /orders/:id/status` with `{ "status": "packed" }`;
  `shipped` also needs `carrier` and `trackingNumber`. `cancelled` cancels and
  refunds as above.
- `GET /returns?status=`, `PUT /returns/:id` with `{ "action": "approve" | "reject" |
  "receive", "adminNote", "restock": { "<orderItemId>": true } }`. Receiving refunds
  the units and puts back in stock only the items marked as sellable after
  inspection. Rejecting frees the units so the customer can ask again.
- `GET /refunds?status=`, `POST /refunds/:id/retry` for a refund that failed.

**Refunds** are separate records. The amount is reserved against the order in the
same transaction, so total refunds can never exceed what was paid; returning part
of a line refunds it proportionally and the last unit takes the remainder, so a
full return refunds exactly what was paid. Refunds are sent to Razorpay with an
idempotency key; the background worker (every 5 minutes) retries unsent refunds,
polls pending ones until processed, retries a failed refund up to 3 times and then
marks it `failed` for an admin. Orders paid before verified checkout have no
payment id, so their refunds are marked `manual`: pay them from the Razorpay
dashboard.

Policy choices you may want to change: cancelling returns the coupon use, a partial
return does not; coupon and sale discounts are refunded in proportion to what was
paid for each item; shipping is free so there is no shipping refund.

Not built yet: carrier integration (tracking numbers are entered by hand), pickup
scheduling, customer notifications (email/SMS), and an admin screen (use the API).

## Search and product listing

`GET /api/products/:category` (for example `/men-tshirts`, or `/anything?rawQuery=blue shirt`)
is handled by `Server/services/searchServices.js`:
- Search text is matched literally (special characters can no longer crash the
  server), limited to 100 characters, and all filters are validated.
- A category page includes its sub-categories, so `/men` shows every men's product.
- Only the requested page is loaded; `totalProducts` and `totalPages` come from a
  count, and the filter panel (brands, colours, price ranges, discounts) is built by
  one aggregation instead of loading every product.
- Filter counts describe the whole result before your own filters, so choosing a
  brand still lists the others; price ranges count every product.
- Sorting: `recommended`/`new` (newest first), `popularity`, `discount`,
  `price_asc`, `price_desc`. Page size is capped at 60.
- Indexes on category, gender, price, brand and discount are created at startup.

The storefront search box now builds correct URLs on Enter or click, autosuggest
ignores out-of-date responses, and listing errors are shown instead of a blank page.

**How categories work (like Myntra).** A listing page is a saved filter, not a folder:
- *Saved listing pages* (admin → Listing pages, API `/api/collections`, admin only)
  map a URL slug such as `men-shirts` to a gender, categories (with their
  sub-categories) and optional brands. The navbar should link to these slugs.
- URLs without a saved page are matched to a category's `namepath`, or else read
  like a search.
- *Search understanding:* "men trousers by raymond" becomes gender = men, category =
  trousers, brand = Raymond. Plurals, hyphens and synonyms (tee, tshirt, pants)
  are recognised; a broad word like "shirt" covers Casual Shirt and Formal Shirt;
  leftover words ("slim fit") narrow by description when that still finds products.
- The response includes a `title`, `breadcrumbs` built from the category tree, and
  a `categories` filter (same-named categories, e.g. men's and women's Jackets, are
  combined), selected with `?category=<ids>`.

Next step (optional): Elasticsearch for typo tolerance and relevance ranking, once
the catalog uses variants. MongoDB remains the source of truth for checkout.

Run focused backend tests with `cd Server && npm test`. Use provider test mode
to verify payment capture, duplicate callbacks, signed webhook recovery and
MongoDB transaction behavior in staging before enabling real payments.

## Shopping without signing in

Shoppers can add items to the bag before logging in. The bag is kept in the
browser (`guestCart` in localStorage) and priced by `POST /api/carts/guest`,
which uses the same pricing and sale rules as a signed-in cart and saves
nothing. Coupons and placing the order need a login. After the OTP login,
`POST /api/carts/merge` adds the browser bag to the account's cart: same product
and size are combined (max 10 each), unavailable items are skipped and reported,
and the shopper returns to the bag.

## Admin console

The admin app (`admin/`, `PORT=3001 npm start`) signs in with the same mobile
number and one-time code as the store, and only accounts whose `role` is
`ADMIN` get in. While SMS isn't connected, the server returns the code and the
login screen offers it.

| Screen | What it does |
|---|---|
| Dashboard | This month's revenue, orders and refunds against last month, a 12-month revenue chart, and counts of orders to pack, returns to review, failed refunds and low stock |
| Orders | Status tabs, order ID search, and a detail panel to pack, ship (carrier and tracking number) or cancel |
| Returns / Refunds | Approve, reject or receive returns; retry failed Razorpay refunds |
| Products | Search and filter, then add or edit in one form with image upload, sizes, discount and a storefront preview |
| Inventory | Add and edit variants and sizes, show or hide them, pause sales independently at either level, and adjust stock with a recorded reason. Pausing marks options out of stock without changing quantities or existing reservations. |
| Categories | Expandable tree with product counts. Categories with products or sub-categories can't be deleted |
| Sales / Coupons | Schedule discounts for chosen categories or products, filter by live, scheduled or ended |
| Listing pages | Saved filters behind store URLs such as `/men-tshirts` |
| Customers | Search customers and open their paid orders |

Forms are validated with [zod](https://zod.dev) in the browser, and the server
validates product and category writes with zod as well
(`Server/validators/catalogSchemas.js`), so bad data is rejected even when it
doesn't come from the admin app. Products store `price` as the original price
and `mrp` as the price after `discountPercentage`, which is what the storefront
shows. The console has light and dark themes and follows the system setting
until you choose one.

## Authors

- [@Nitesh S](https://github.com/niteshreddy6690/)
