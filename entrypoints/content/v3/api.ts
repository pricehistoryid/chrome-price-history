import { ProductData } from './scraper/result';
import { validateAndSanitizeUrl, sanitizeProductName, validateAndParsePrice, validateAndParseRating, validateAndParseSold } from './utils/validation';
import type { PriceData } from './price-history';
import { batchForUpload, catalogImageUrl, type QueuedPrice } from '../../../shared/sync-queue';

function toPayload(productData: ProductData, observedAt: string): QueuedPrice {
  const url = new URL(validateAndSanitizeUrl(productData.url));
  url.search = '';
  url.hash = '';
  const name = productData.name?.trim() ? sanitizeProductName(productData.name) : undefined;
  const image_url = catalogImageUrl(productData.imageUrl);
  const rating = validateAndParseRating(productData.rating);
  const sold = productData.sold !== null && productData.sold !== undefined && productData.sold !== '' && /\d/.test(String(productData.sold))
    ? validateAndParseSold(productData.sold) : undefined;
  return {
    url: url.toString(),
    price: validateAndParsePrice(productData.price),
    ...(name && { name }),
    ...(image_url && { image_url }),
    ...(rating !== null && { rating }),
    ...(sold !== undefined && { sold }),
    observed_at: productData.observedAt ?? observedAt,
  };
}

async function sendBatch(batch: QueuedPrice[]): Promise<void> {
  // Send message to background script to perform the actual fetch
  const response: { success: boolean; data?: unknown; error?: string } = await chrome.runtime.sendMessage({
    type: 'UPDATE_PRODUCT_PRICE',
    payload: batch
  });

  if (!response.success) {
    throw new Error(response.error || 'Unknown error occurred in background script');
  }
}

/**
 * Sends product prices to the server via the background service worker
 * to bypass CORS and Private Network Access restrictions.
 * Batches into a single array POST per 100 items (server bulk limit).
 */
export async function updateProductPrices(products: ProductData[], observedAt = new Date().toISOString()): Promise<void> {
  if (products.length === 0) return;

  const valid: QueuedPrice[] = [];
  for (const product of products) {
    try {
      valid.push(toPayload(product, observedAt));
    } catch (error) {
      // Skip one bad item, keep the rest of the batch
      console.warn('Skipping invalid product:', {
        error: error instanceof Error ? error.message : 'Unknown error occurred',
        productUrl: product.url
      });
    }
  }

  if (valid.length === 0) return;

  // ponytail: allSettled so every batch is attempted and no sibling rejection goes unhandled
  const settled = await Promise.allSettled(batchForUpload(valid).map((batch) => sendBatch(batch)));
  const failed = settled.filter((result) => result.status === 'rejected');

  if (failed.length > 0) {
    // A failed background request may be queued for its original account;
    // local history remains available even when account sync is unavailable.
    console.error('Failed to update product prices:', {
      error: failed.map((result) => (result as PromiseRejectedResult).reason?.message ?? 'Unknown error occurred'),
      itemCount: valid.length,
      timestamp: new Date().toISOString()
    });
  }
}

/**
 * Updates a single product price on the server (PDP path).
 */
export async function updateProductPrice(productData: ProductData, observedAt = new Date().toISOString()): Promise<void> {
  await updateProductPrices([productData], observedAt);
}

/** Unavailable or signed-out endpoints leave local prices untouched. */
export async function getProductPriceHistory(url: string): Promise<{ accountId: string | null; prices: PriceData[] }> {
  try {
    const response: unknown = await chrome.runtime.sendMessage({ type: 'GET_PRODUCT_PRICE_HISTORY', url });
    if (!response || typeof response !== 'object' || !('success' in response) || response.success !== true ||
      !('accountId' in response) || typeof response.accountId !== 'string' ||
      !('data' in response) || !Array.isArray(response.data)) return { accountId: null, prices: [] };
    return { accountId: response.accountId, prices: response.data as PriceData[] };
  } catch {
    return { accountId: null, prices: [] };
  }
}
