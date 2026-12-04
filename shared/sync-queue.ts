/**
 * Prices the API refused to accept. They are kept locally so a later
 * successful request can deliver them, and so the popup can report a backlog.
 *
 * One owner for three things that must agree: the payload shape the content
 * script sends, the server's per-request batch limit, and the on-disk queue.
 */

export const SYNC_QUEUE_KEY = 'sync_queue';
export const ACCOUNT_SYNC_QUEUE_KEY = 'account_sync_queue';
export const ACCOUNT_SYNC_REJECTED_KEY = 'account_sync_rejected';

/** The API accepts at most this many products per request. */
export const PRICE_BATCH_LIMIT = 100;

/**
 * ponytail: flat FIFO keyed by product URL, capped at 5000 entries (~1.2 KB
 * each worst case, so ~1 MB against a 10 MB storage quota). The cap is what
 * bounds an outage: search and wishlist pages enqueue up to 100 observations
 * per flush, so 500 was roughly one browsing session and the oldest were
 * evicted before the API came back. Evicting the oldest is the right loss
 * order; revisit if backlogs ever approach this cap.
 */
export const SYNC_QUEUE_MAX = 5000;
const IMAGE_HOSTS = ['tokopedia.net', 'tokopedia-static.net', 'tokopedia.com', 'susercontent.com', 'shopee.co.id', 'shopeemobile.com', 'shopeeusercontent.com', 'blibli.com', 'static-src.com', 'slatic.net', 'lazcdn.com', 'laz-img-cdn.alicdn.com', 'lazada.co.id'];

/** Only marketplace image hosts accepted by the account catalog; strip URL trackers. */
export function catalogImageUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.toString().length > 2048) return undefined;
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !IMAGE_HOSTS.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`))) return undefined;
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch { return undefined; }
}

export interface QueuedPrice {
  url: string;
  price: number;
  name?: string;
  image_url?: string;
  rating?: number;
  sold?: number;
  /** Full capture instant, or a legacy YYYY-MM-DD without an invented time. */
  observed_at?: string;
}

/** The server accepts a local day or an ISO instant with an explicit offset. */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

function isQueuedPrice(value: unknown): value is QueuedPrice {
  const candidate = value as Partial<QueuedPrice> | null;
  const observedAt = candidate?.observed_at;
  return (
    !!candidate &&
    typeof candidate === 'object' &&
    typeof candidate.url === 'string' &&
    candidate.url.length > 0 &&
    typeof candidate.price === 'number' &&
    Number.isInteger(candidate.price) &&
    candidate.price > 0 && candidate.price <= 2_147_483_647 &&
    // Invalid timestamps 400 an entire batch; keep legacy entries without dates local.
    (observedAt === undefined || (typeof observedAt === 'string' &&
      (ISO_DAY.test(observedAt) || ISO_INSTANT.test(observedAt)) && !Number.isNaN(Date.parse(observedAt))))
  );
}

/** Reads a stored or incoming value, dropping anything malformed. */
export function readQueue(value: unknown): QueuedPrice[] {
  return Array.isArray(value) ? value.filter(isQueuedPrice) : [];
}

/** Keeps one latest capture per product/Jakarta day, without truncating its timestamp. */
export function mergeIntoQueue(queue: unknown, incoming: unknown): QueuedPrice[] {
  const byProductDay = new Map<string, QueuedPrice>();
  for (const original of [...readQueue(queue), ...readQueue(incoming)]) {
    let url = original.url;
    try {
      const parsed = new URL(url);
      if (parsed.hostname === 'lazada.co.id' || parsed.hostname.endsWith('.lazada.co.id')) {
        parsed.pathname = parsed.pathname.replace(/-s\d+(?=\.html$)/, '');
        parsed.search = '';
        parsed.hash = '';
        url = parsed.toString();
      }
    } catch { /* Leave legacy invalid URLs to the server's rejection path. */ }
    const item = url === original.url ? original : { ...original, url };
    const day = item.observed_at?.length === 10 ? item.observed_at
      : item.observed_at ? new Date(Date.parse(item.observed_at) + 7 * 3_600_000).toISOString().slice(0, 10) : '';
    const key = `${item.url}\0${day}`;
    const previous = byProductDay.get(key);
    if (previous && item.observed_at && previous.observed_at &&
      (item.observed_at.length === 10 ? -Infinity : Date.parse(item.observed_at)) <
      (previous.observed_at.length === 10 ? -Infinity : Date.parse(previous.observed_at))) {
      byProductDay.set(key, { ...item, ...previous });
    } else {
      byProductDay.set(key, { ...previous, ...item });
    }
  }
  return [...byProductDay.values()].slice(-SYNC_QUEUE_MAX);
}

export function pendingCount(queue: unknown): number {
  return readQueue(queue).length;
}

/** Splits a queue into server-sized requests, oldest first. */
export function batchForUpload(queue: QueuedPrice[]): QueuedPrice[][] {
  const batches: QueuedPrice[][] = [];
  for (let i = 0; i < queue.length; i += PRICE_BATCH_LIMIT) {
    batches.push(queue.slice(i, i + PRICE_BATCH_LIMIT));
  }
  return batches;
}
