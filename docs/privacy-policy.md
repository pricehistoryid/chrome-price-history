# Privacy Policy — Price History ID (browser extension)

Last updated: 2026-12-05

Store policy for the extension. Contact: https://github.com/pricehistoryid/chrome-price-history/issues.

## What stays on your device

The extension uses `chrome.storage.local`, which keeps data on this machine and does not sync through your browser account. Removing the extension deletes this local data, not prices already saved on the website.

| Key | Contents | Why |
|---|---|---|
| `price_history` | Product URLs, recorded daily prices, and lowest prices | Draws the chart and popup summary |
| `account_sync_queue`, `account_sync_rejected` | Captured product metadata, prices, timestamps and the website account ID that owns pending or rejected uploads | Retries only for the same account; reports rejected observations |
| `sync_queue` | Older unowned observations; never uploaded automatically | Preserves legacy local data |
| `floating_button_position` | The vertical position you dragged the price button to | Keeps the button where you put it |

## What is sent to pricehistory.id

When you are signed in on pricehistory.id, visits to product pages on Tokopedia, Shopee, Blibli and Lazada, plus Tokopedia search and wishlist listings, send observations over HTTPS to `https://pricehistory.id/api/v1/account/prices`. Signed-out observations stay local. Each upload includes the listing URL, positive IDR price and capture timestamp; when available, it also includes the product name, marketplace image URL, rating and units sold. Unavailable metadata is omitted. Tracking parameters in listing and image URLs are removed before upload.

The extension checks your website session using its cookie and sends the matching account ID with requests. The service associates uploads and private history with that account; no internal API key is bundled with the extension. Website visitors may see the listing, its price and observation time in the public catalog, but not the contributing account. A successful upload can remain private until an unknown listing has both a name and a valid marketplace image.

The extension does not upload form inputs, full page content or search query terms.

## What the extension does not do

- No analytics, crash reporting, or advertising SDKs.
- No reading of any page other than product pages on Tokopedia, Shopee, Blibli, and Lazada, plus Tokopedia search and wishlist pages.
- Public catalog prices are visible to website visitors; the contributor's account identity is not published.
- No affiliate or referral links are generated today.

## Permissions and why they exist

| Permission | Used for |
|---|---|
| `storage` | The local keys above |
| `tabs` | Reading the active tab's URL so the popup and content script know which page you are on |
| `activeTab`, `scripting` | Running the price scraper on the page you are viewing |
| `*://*.tokopedia.com/*` | Reading prices from Tokopedia pages |
| `*://*.shopee.co.id/*` | Reading prices from Shopee product pages |
| `*://*.blibli.com/*` | Reading prices from Blibli product pages |
| `*://*.lazada.co.id/*` | Reading prices from Lazada product pages |
| `https://pricehistory.id/*` | Checking website sign-in, uploading account-owned prices and reading account history |

## Your choices

- Uninstall the extension to delete local data. For website account or uploaded-price deletion requests, contact https://github.com/pricehistoryid/chrome-price-history/issues without posting passwords or session cookies.
