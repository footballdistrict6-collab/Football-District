import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface CartItem {
  id: string;
  product_id?: string; // base products.id, used for analytics content_ids
  title: string;
  price: string;
  image: string;
  quantity: number;
  category?: string;
  loyalty_points_earned?: number;
  variant_id?: any;
  /** Free gift added by a promotion (priced at $0 by the server while the promotion applies). */
  is_gift?: boolean;
}

interface CartState {
  items: CartItem[];
  addItem: (item: CartItem) => void;
  removeItem: (id: string) => void;
  clearCart: () => void;
  // أضفنا تعريف دالة تحديث الكمية هنا
  updateQuantity: (id: string, quantity: number) => void;
  // تحديث الأسعار بالأسعار الحالية من الخادم (عند تغيّر السعر) — { [cartLineId]: unitPrice }
  setItemPrices: (prices: Record<string, number>) => void;
  /** Promo code the shopper entered (validated by /api/cart/price). */
  promoCode: string | null;
  setPromoCode: (code: string | null) => void;
  /** Gift products the shopper removed: don't add them back automatically. */
  dismissedGifts: string[];
  dismissGift: (productId: string) => void;
  /** Removes gift lines a promotion no longer covers (not a dismissal). */
  removeGiftLines: (ids: string[]) => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],

      // دالة الإضافة
      addItem: (newItem) => set((state) => {
        const existingItem = state.items.find((item) => item.id === newItem.id);
        if (existingItem) {
          return {
            items: state.items.map((item) =>
              item.id === newItem.id
                ? { ...item, quantity: item.quantity + (newItem.quantity || 1) }
                : item
            ),
          };
        }
        return { items: [...state.items, newItem] };
      }),

      // دالة الحذف
      removeItem: (id) => set((state) => {
        const removed = state.items.find((item) => item.id === id);
        const dismissed = removed?.is_gift && removed.product_id && !state.dismissedGifts.includes(removed.product_id)
          ? [...state.dismissedGifts, removed.product_id]
          : state.dismissedGifts;
        return { items: state.items.filter((item) => item.id !== id), dismissedGifts: dismissed };
      }),

      // دالة تفريغ السلة
      clearCart: () => set({ items: [], promoCode: null, dismissedGifts: [] }),

      dismissedGifts: [],
      dismissGift: (productId) => set((state) => ({
        dismissedGifts: state.dismissedGifts.includes(productId) ? state.dismissedGifts : [...state.dismissedGifts, productId],
      })),
      removeGiftLines: (ids) => set((state) => ({
        items: state.items.filter((item) => !(item.is_gift && ids.includes(item.id))),
      })),

      promoCode: null,
      setPromoCode: (code) => set({ promoCode: code ? code.trim().toUpperCase() : null }),

      // دالة تحديث الكمية (التي كانت تسبب الخطأ)
      updateQuantity: (id, quantity) => set((state) => ({
        items: state.items.map((item) =>
          item.id === id
            // نستخدم Math.max لضمان أن الكمية لا تقل عن 1 أبداً
            ? { ...item, quantity: Math.max(1, quantity) } 
            : item
        ),
      })),

      setItemPrices: (prices) => set((state) => ({
        items: state.items.map((item) =>
          prices[item.id] !== undefined ? { ...item, price: String(prices[item.id]) } : item
        ),
      })),

    }),
    {
      name: 'football-district-cart', // اسم الملف المحفوظ في ذاكرة المتصفح
    }
  )
);