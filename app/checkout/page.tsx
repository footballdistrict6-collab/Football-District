"use client";

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useCartStore, type CartItem } from '@/store/cart';
import { trackInitiateCheckout, trackPurchase, productIdFromCartItem, type TrackedItem } from '@/lib/analytics';
import { authHeaders, toApiLines, usePricing } from '@/lib/usePricing';
import PromoCodeBox from '@/components/cart/PromoCodeBox';
import PriceSummary from '@/components/cart/PriceSummary';
import CartOffers from '@/components/cart/CartOffers';

const toTrackedItems = (items: CartItem[]): TrackedItem[] =>
  items.map((i) => ({
    productId: productIdFromCartItem(i),
    name: i.title,
    category: i.category,
    price: parseFloat(i.price) || 0,
    quantity: Number(i.quantity) || 1,
  }));
import {
  ShoppingBag,
  Truck,
  ShieldCheck,
  ArrowLeft,
  Loader2
} from 'lucide-react';
import Link from 'next/link';

export default function CheckoutPage() {
  const { items, clearCart, setItemPrices, promoCode, setPromoCode } = useCartStore();
  const router = useRouter();

  // بيانات نموذج الطلب
  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    address: '',
    notes: ''
  });

  // حالة التقديم
  const [isSubmitting, setIsSubmitting] = useState(false);

  // الأسعار والعروض من الخادم (/api/cart/price) — the phone lets per-customer offers be checked
  const { pricing, loading: pricingLoading, error: pricingError, refresh: refreshPricing } = usePricing(items, promoCode, formData.phone);
  const subtotal = items.reduce((sum, item) => sum + (parseFloat(item.price) * item.quantity), 0);
  const shipping = pricing ? pricing.shipping - pricing.shippingDiscount : 4.0;
  const total = pricing?.total ?? subtotal + shipping;
  const appliedCode = pricing?.code?.ok ? pricing.code.code : null;
  const lineOf = (id: string) => pricing?.lines.find((l) => l.lineId === id);

  // إرسال حدث InitiateCheckout مرة واحدة عند دخول صفحة إتمام الطلب
  // (the only InitiateCheckout source; ref guards against Strict Mode's double effect)
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || items.length === 0) return;
    checkoutTracked.current = true;
    trackInitiateCheckout(toTrackedItems(items), subtotal + shipping);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- التحديث هنا: استخدام الدالة الآمنة (RPC) وحل مشكلة توافر المخزون ---
  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();

    if (items.length === 0) {
      alert("⚠️ Your shopping bag is empty!");
      return;
    }

    // حماية: إذا كان لدى الزبون منتجات قديمة في السلة من قبل التحديث لا تحتوي على variant_id
    const missingVariant = items.find((i: any) => !i.variant_id);
    if (missingVariant) {
      alert("⚠️ Some items in your bag require an update. Please clear your cart, re-add your items, and try again!");
      return;
    }

    if (!pricing || pricingLoading) {
      alert("⏳ Updating your total, please try again in a second.");
      return;
    }

    setIsSubmitting(true);

    // 1. إنشاء الطلب عبر الخادم (/api/checkout): الخادم يعيد حساب الأسعار والخصم والنقاط
    //    من قاعدة البيانات، ثم يرسل إيميل الطلب وحدث Purchase إلى Meta CAPI
    const trackedItems = toTrackedItems(items);
    let orderId: string | null = null;
    let orderTotal = Number(total.toFixed(2));
    let error: { message: string } | null = null;
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({
          customer: formData,
          promoCode: appliedCode,
          lines: toApiLines(items),
          // Server refuses the order if its own total differs from what the customer sees
          expectedTotal: Number(total.toFixed(2)),
          sourceUrl: window.location.href,
        }),
      });
      const result = await res.json().catch(() => ({}));

      if (res.status === 409 && result.code === 'PRICE_CHANGED') {
        // Refresh the bag with current prices and let the customer review before re-submitting
        setItemPrices(result.prices || {});
        refreshPricing();
        alert(`⚠️ ${result.error}\n\nNew total: $${Number(result.total).toFixed(2)}`);
        setIsSubmitting(false);
        return;
      }
      if (res.status === 409 && result.code === 'PROMO_INVALID') {
        setPromoCode(null);
        alert(`${result.error}\n\nThe code was removed. Please review your total and place the order again.`);
        setIsSubmitting(false);
        return;
      }

      if (res.ok && result.orderId) {
        orderId = String(result.orderId);
        orderTotal = Number(result.total) || orderTotal;
      } else {
        error = { message: result.error || `Request failed (${res.status})` };
      }
    } catch {
      error = { message: 'Network error, please check your connection and try again.' };
    }

    if (error || !orderId) {
      const message = error?.message || 'Order could not be created';
      // إذا نفدت الكمية أثناء الدفع
      if (message.includes('Out of stock')) {
        alert("⚠️ Sorry, one or more items in your cart just went out of stock! Please review your cart.");
      } else {
        alert("🚨 Something went wrong placing your order: " + message);
      }
      setIsSubmitting(false);
      return;
    }

    // 2. إيميل الطلب يُرسل من الخادم (/api/checkout) ببيانات موثّقة

    // 3. حدث Purchase: Pixel في المتصفح + GA4 (نسخة CAPI أُرسلت من الخادم بنفس event_id)
    // value = the total the server saved on the order (subtotal - discount + shipping)
    trackPurchase({
      orderId,
      items: trackedItems,
      value: orderTotal,
      shipping,
      coupon: appliedCode,
    });

    // 4. تفريغ السلة وتوجيه العميل
    clearCart();
    router.push('/success');
  };

  if (items.length === 0) {
    return (
      <div className="bg-[#0a0a0a] min-h-screen py-20 text-white flex flex-col items-center justify-center px-6">
        <ShoppingBag className="w-16 h-16 text-gray-600 mb-4" />
        <h2 className="text-2xl font-bold mb-2">Your Bag is Empty</h2>
        <p className="text-gray-400 mb-8 text-sm">Add some jerseys or boots before checking out.</p>
        <Link
          href="/catalog"
          className="bg-[#00AEEF] hover:bg-blue-500 text-white font-extrabold px-8 py-4 rounded-xl transition"
        >
          Explore Catalog
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-[#0a0a0a] min-h-screen py-12 text-white">
      <div className="container mx-auto px-6 max-w-6xl">

        <Link
          href="/cart"
          className="inline-flex items-center gap-2 text-gray-400 hover:text-white mb-8 transition text-sm font-semibold"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Cart
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">

          <div className="lg:col-span-7 space-y-6">
            <div className="bg-[#121212] p-6 md:p-8 rounded-2xl border border-[#1f1f1f]">
              <h2 className="text-xl font-extrabold uppercase tracking-tight mb-6 flex items-center gap-2">
                <Truck className="w-5 h-5 text-[#00AEEF]" /> Lebanon Delivery Details
              </h2>

              <form id="checkout-form" onSubmit={handleSubmitOrder} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-400 mb-1">First Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="Hussein"
                      value={formData.first_name}
                      onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                      className="w-full bg-[#1a1a1a] border border-[#262626] rounded-xl p-3.5 text-white text-sm focus:border-[#00AEEF] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-400 mb-1">Last Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="Ali"
                      value={formData.last_name}
                      onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                      className="w-full bg-[#1a1a1a] border border-[#262626] rounded-xl p-3.5 text-white text-sm focus:border-[#00AEEF] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 mb-1">Phone Number (Lebanon) *</label>
                  <input
                    type="tel"
                    required
                    placeholder="+961 70 000 000"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full bg-[#1a1a1a] border border-[#262626] rounded-xl p-3.5 text-white text-sm focus:border-[#00AEEF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 mb-1">Detailed Delivery Address *</label>
                  <input
                    type="text"
                    required
                    placeholder="City, Street, Building, Floor number"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full bg-[#1a1a1a] border border-[#262626] rounded-xl p-3.5 text-white text-sm focus:border-[#00AEEF] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 mb-1">Order Notes (Optional)</label>
                  <textarea
                    rows={2}
                    placeholder="Any special instructions for courier delivery?"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    className="w-full bg-[#1a1a1a] border border-[#262626] rounded-xl p-3.5 text-white text-sm focus:border-[#00AEEF] focus:outline-none"
                  />
                </div>
              </form>
            </div>

            <div className="p-4 bg-[#121212] rounded-xl border border-[#1f1f1f] flex items-center justify-between text-xs text-gray-400">
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-green-400" /> Payment Method:
              </span>
              <span className="font-bold text-white uppercase">Cash on Delivery (COD)</span>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6">
            <div className="bg-[#121212] p-6 md:p-8 rounded-2xl border border-[#1f1f1f] space-y-6">
              <h2 className="text-xl font-extrabold uppercase tracking-tight border-b border-[#222] pb-4">
                Order Summary ({items.reduce((acc, item) => acc + (Number(item.quantity) || 1), 0)})
              </h2>

              <div className="space-y-4 max-h-60 overflow-y-auto pr-1 divide-y divide-[#1f1f1f]">
                {items.map((item: any) => (
                  <div key={item.id} className="pt-3 first:pt-0 flex justify-between items-center text-sm">
                    <div className="flex items-center gap-3">
                      <span className="font-extrabold text-gray-400 text-xs bg-[#1a1a1a] px-2 py-1 rounded">
                        {item.quantity}x
                      </span>
                      <div>
                        <p className="font-bold text-white text-xs leading-tight">{item.title}</p>
                        {item.category && (
                          <span className="text-[10px] text-gray-500 uppercase">{item.category}</span>
                        )}
                      </div>
                    </div>
                    {lineOf(item.id)?.discount ? (
                      <span className="font-extrabold text-right">
                        <span className="block text-[11px] text-gray-500 line-through">${lineOf(item.id)!.subtotal.toFixed(2)}</span>
                        <span className="text-green-400">${lineOf(item.id)!.total.toFixed(2)}</span>
                      </span>
                    ) : (
                      <span className="font-extrabold text-white">
                        ${(parseFloat(item.price) * item.quantity).toFixed(2)}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              <CartOffers pricing={pricing} loading={pricingLoading} compact />

              <div className="border-t border-[#222] pt-4">
                <PromoCodeBox pricing={pricing} loading={pricingLoading} />
              </div>

              <div className="border-t border-[#222] pt-4">
                <PriceSummary pricing={pricing} loading={pricingLoading} error={pricingError} fallbackSubtotal={subtotal} totalLabel="Total Due (COD)" />
              </div>

              <button
                type="submit"
                form="checkout-form"
                disabled={isSubmitting || !pricing}
                className={`w-full font-extrabold py-5 rounded-xl transition shadow-xl text-base flex items-center justify-center gap-2 ${isSubmitting
                  ? 'bg-gray-700 text-gray-300 cursor-not-allowed'
                  : 'bg-[#00AEEF] hover:bg-blue-500 text-white shadow-[0_0_20px_rgba(0,174,239,0.3)]'
                  }`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" /> Processing Order...
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-5 h-5" /> Place Order — ${total.toFixed(2)} COD
                  </>
                )}
              </button>

            </div>
          </div>

        </div>

      </div>
    </div>
  );
}