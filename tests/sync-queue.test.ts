import { describe, expect, it } from 'vitest';
import { validateProductData } from '../entrypoints/content/v3/utils/validation';
import {
  SYNC_QUEUE_MAX,
  batchForUpload,
  mergeIntoQueue,
  pendingCount,
  readQueue,
  type QueuedPrice,
} from '../shared/sync-queue';

function price(url: string, value = 1000): QueuedPrice {
  return { url, name: 'Product', image_url: '', price: value, rating: 0, sold: 0 };
}

function dated(url: string, observedAt: string, value = 1000): QueuedPrice {
  return { ...price(url, value), observed_at: observedAt };
}

describe('readQueue', () => {
  it('returns nothing for anything that is not an array', () => {
    expect(readQueue(undefined)).toEqual([]);
    expect(readQueue('nope')).toEqual([]);
    expect(readQueue({ url: 'x' })).toEqual([]);
  });

  it('drops entries that could not be uploaded', () => {
    expect(readQueue([price('a'), { url: 'b' }, null, price('c', NaN)])).toEqual([price('a')]);
  });

  it('drops queued zero prices before they can block a batch', () => {
    expect(readQueue([price('invalid', 0), price('valid', 1000)])).toEqual([price('valid', 1000)]);
  });

  it('keeps date-only and ISO timestamp observations but rejects malformed dates', () => {
    expect(readQueue([dated('keep', '2026-09-28')]).map((p) => p.observed_at)).toEqual(['2026-09-28']);
    // Entries queued before the field existed still drain, dated by arrival.
    expect(readQueue([price('legacy')]).map((p) => p.observed_at)).toEqual([undefined]);
    // A malformed day 400s the whole batch server-side, so it never leaves the queue.
    expect(readQueue([dated('a', '2026-9-1'), dated('b', '2026-09-28T00:00:00')])).toEqual([]);
    expect(readQueue([dated('timestamp', '2026-12-04T17:35:21.123+07:00')])).toHaveLength(1);
    expect(readQueue([dated('bad', '2026-12-04T17:35:21'), dated('bad2', 'not-a-date')])).toEqual([]);
  });
});

describe('mergeIntoQueue', () => {
  it('keeps the newest entry for a product URL without duplicating it', () => {
    expect(mergeIntoQueue([price('a', 1000), price('b', 2000)], [price('a', 3000)])).toEqual([
      price('a', 3000),
      price('b', 2000),
    ]);
  });

  it('appends new products after the ones already waiting', () => {
    expect(mergeIntoQueue([price('a')], [price('b')]).map((p) => p.url)).toEqual(['a', 'b']);
  });

  it('carries the day an observation was seen through a merge', () => {
    const merged = mergeIntoQueue([dated('a', '2026-09-20')], [dated('b', '2026-09-27')]);

    expect(merged).toEqual([dated('a', '2026-09-20'), dated('b', '2026-09-27')]);
    // Distinct days must both reach the account history after an outage.
    expect(mergeIntoQueue([dated('a', '2026-09-20')], [dated('a', '2026-09-28', 3000)])).toEqual([
      dated('a', '2026-09-20'), dated('a', '2026-09-28', 3000),
    ]);
  });

  it('keeps the newest capture per Jakarta day without losing its timestamp or valid metadata', () => {
    const earlier = { ...dated('a', '2026-12-04T16:00:00+07:00', 100), image_url: 'https://images.tokopedia.net/item.jpg' };
    const later = { url: 'a', price: 200, observed_at: '2026-12-04T12:00:00Z' };
    expect(mergeIntoQueue([earlier], [later])).toEqual([{ ...later, name: earlier.name, image_url: earlier.image_url, rating: earlier.rating, sold: earlier.sold }]);
    expect(mergeIntoQueue([later], [earlier])).toEqual([{ ...later, name: earlier.name, image_url: earlier.image_url, rating: earlier.rating, sold: earlier.sold }]);
    expect(mergeIntoQueue([later], [dated('a', '2026-12-04T18:00:00Z', 300)])).toHaveLength(2);
  });

  it('replays legacy date-only observations without inventing an instant', () => {
    expect(mergeIntoQueue([], [dated('a', '2026-11-18')])).toEqual([dated('a', '2026-11-18')]);
  });

  it('collapses Lazada SKU aliases to one canonical listing before a retry', () => {
    const url = 'https://www.lazada.co.id/products/phone-i123.html';
    const older = dated('https://www.lazada.co.id/products/phone-i123-s1.html', '2026-12-04T09:00:00Z', 100);
    const newer = dated('https://www.lazada.co.id/products/phone-i123-s2.html', '2026-12-04T10:00:00Z', 200);
    expect(mergeIntoQueue([newer, older], [])).toEqual([{ ...newer, url }]);
  });

  it('treats a missing or malformed queue as empty', () => {
    expect(mergeIntoQueue(undefined, [price('a')])).toEqual([price('a')]);
    expect(mergeIntoQueue('garbage', [price('a')])).toEqual([price('a')]);
  });

  it('drops the oldest entries past the cap', () => {
    const full = Array.from({ length: SYNC_QUEUE_MAX }, (_, i) => price(`url-${i}`));

    const merged = mergeIntoQueue(full, [price('newcomer')]);

    expect(merged).toHaveLength(SYNC_QUEUE_MAX);
    expect(merged[0].url).toBe('url-1');
    expect(merged.at(-1)?.url).toBe('newcomer');
  });
});

describe('batchForUpload', () => {
  it('splits oldest-first into server-sized requests', () => {
    const batches = batchForUpload(Array.from({ length: 205 }, (_, i) => price(`url-${i}`)));

    expect(batches.map((batch) => batch.length)).toEqual([100, 100, 5]);
    expect(batches[0][0].url).toBe('url-0');
    expect(batches[2][0].url).toBe('url-200');
  });

  it('produces no batches for an empty queue', () => {
    expect(batchForUpload([])).toEqual([]);
  });
});

describe('pendingCount', () => {
  it('counts only entries that could be uploaded', () => {
    expect(pendingCount([price('a'), price('b'), { url: 'c' }])).toBe(2);
    expect(pendingCount(undefined)).toBe(0);
  });
});

describe('product upload validation', () => {
  it('rejects zero prices while accepting positive prices', () => {
    const product = { url: 'https://www.tokopedia.com/shop/item', name: 'Item', price: 0, imageUrl: '' };
    expect(() => validateProductData(product)).toThrow();
    expect(validateProductData({ ...product, price: 1000 }).price).toBe('1000');
  });

  it('rejects prices outside the API integer range and unsupported URL authority', () => {
    const product = { url: 'https://www.tokopedia.com/shop/item', name: 'Item', price: 2147483648, imageUrl: '' };
    expect(() => validateProductData(product)).toThrow();
    expect(() => validateProductData({ ...product, price: 1000, url: 'https://user:pass@www.tokopedia.com/shop/item' })).toThrow();
    expect(() => validateProductData({ ...product, price: 1000, url: 'https://www.tokopedia.com:444/shop/item' })).toThrow();
  });
});
