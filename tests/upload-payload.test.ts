import { afterEach, expect, it, vi } from 'vitest';
import { updateProductPrices } from '../entrypoints/content/v3/api';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('captures rich listing metadata once and omits unavailable or unsafe metadata', async () => {
  vi.useFakeTimers().setSystemTime(new Date('2026-12-04T07:35:21.123Z'));
  const sendMessage = vi.fn(async () => ({ success: true }));
  vi.stubGlobal('chrome', { runtime: { sendMessage } });
  await updateProductPrices([
    { url: 'https://www.tokopedia.com/shop/item-123?utm_source=share', name: 'Sepatu', imageUrl: 'https://images.tokopedia.net/item.jpg?token=private', price: 109000, rating: 4.5, sold: 23 },
    { url: 'https://www.tokopedia.com/shop/item-456', name: '', imageUrl: 'data:image/png;base64,AAA', price: 150000, rating: null, sold: '' },
  ]);
  expect(sendMessage).toHaveBeenCalledWith({ type: 'UPDATE_PRODUCT_PRICE', payload: [
    { url: 'https://www.tokopedia.com/shop/item-123', name: 'Sepatu', image_url: 'https://images.tokopedia.net/item.jpg', price: 109000, rating: 4.5, sold: 23, observed_at: '2026-12-04T07:35:21.123Z' },
    { url: 'https://www.tokopedia.com/shop/item-456', price: 150000, observed_at: '2026-12-04T07:35:21.123Z' },
  ] });
});
