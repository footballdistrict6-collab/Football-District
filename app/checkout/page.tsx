"use client";

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useCartStore, type CartItem } from '@/store/cart';
import { supabase } from '@/lib/supabase';
import { calculatePromoDiscount } from '@/lib/promo';
import { trackInitiateCheckout, trackPurchase, productIdFromCartItem, type TrackedItem } from '@/lib/analytics';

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
  Tag,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  Loader2
} from 'lucide-react';
import Link from 'next/link';

export default function CheckoutPage() {
  const { items, clearCart, setItemPrices } = useCartStore();
  const router = useRouter();

  // بيانات نموذج الطلب
  const [formData, setFormData] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    address: '',
    notes: ''
  });

  // حالة الخصم والأكواد
  const [voucherCode, setVoucherCode] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [appliedVoucher, setAppliedVoucher] = useState<string | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [isApplyingVoucher, setIsApplyingVoucher] = useState(false);

  // حالة التقديم
  const [isSubmitting, setIsSubmitting] = useState(false);

  // حساب المجاميع ورسوم التوصيل في لبنان ($4.00)
  const subtotal = items.reduce((sum, item) => sum + (parseFloat(item.price) * item.quantity), 0);
  const shipping = 4.00;
  const total = Math.max(0, subtotal + shipping - discountAmount);

  // إرسال حدث InitiateCheckout مرة واحدة عند دخول صفحة إتمام الطلب
  // (the only InitiateCheckout source; ref guards against Strict Mode's double effect)
  const checkoutTracked = useRef(false);
  useEffect(() => {
    if (checkoutTracked.current || items.length === 0) return;
    checkoutTracked.current = true;
    trackInitiateCheckout(toTrackedItems(items), subtotal + shipping);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- النظام الذكي لتطبيق أكواد الخصم من قاعدة البيانات ---
  const handleApplyVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setVoucherError(null);

    const cleanCode = voucherCode.trim().toUpperCase();
    if (!cleanCode) return;

    setIsApplyingVoucher(true);

    try {
      const { data: promo, error } = await supabase
        .from('promo_codes')
        .select('*')
        .eq('code', cleanCode)
        .eq('is_active', true)
        .single();

      if (error || !promo) {
        setVoucherError('❌ Invalid or expired promo code.');
        setIsApplyingVoucher(false);
        return;
      }

      // Same calculation /api/checkout uses (dates, minimum order, max discount, categories)
      const result = calculatePromoDiscount(
        promo,
        items.map((item) => ({
          price: parseFloat(item.price) || 0,
          quantity: Number(item.quantity) || 1,
          category: item.category,
        }))
      );

      if (!result.ok) {
        setVoucherError(result.error);
        setIsApplyingVoucher(false);
        return;
      }

      setDiscountAmount(result.discount);
      setAppliedVoucher(`${promo.code}`);
      setVoucherCode('');

    } catch (err) {
      console.error(err);
      setVoucherError('❌ An error occurred while applying the code.');
    }

    setIsApplyingVoucher(false);
  };

  const handleRemoveVoucher = () => {
    setDiscountAmount(0);
    setAppliedVoucher(null);
    setVoucherError(null);
  };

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

    setIsSubmitting(true);

    // 1. إنشاء الطلب عبر الخادم (/api/checkout): الخادم يعيد حساب الأسعار والخصم والنقاط
    //    من قاعدة البيانات، ثم يرسل إيميل الطلب وحدث Purchase إلى Meta CAPI
    const trackedItems = toTrackedItems(items);
    let orderId: string | null = null;
    let orderTotal = Number(total.toFixed(2));
    let error: { message: string } | null = null;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          customer: formData,
          promoCode: appliedVoucher,
          lines: items.map((i) => ({
            lineId: i.id,
            productId: productIdFromCartItem(i),
            variantId: i.variant_id,
            quantity: Number(i.quantity) || 1,
            title: i.title,
          })),
          // Server refuses the order if its own total differs from what the customer sees
          expectedTotal: Number(total.toFixed(2)),
          sourceUrl: window.location.href,
        }),
      });
      const result = await res.json().catch(() => ({}));

      if (res.status === 409 && result.code === 'PRICE_CHANGED') {
        // Refresh the bag with current prices and let the customer review before re-submitting
        setItemPrices(result.prices || {});
        setDiscountAmount(Number(result.discount) || 0);
        alert(`⚠️ ${result.error}\n\nNew total: $${Number(result.total).toFixed(2)}`);
        setIsSubmitting(false);
        return;
      }
      if (res.status === 409 && result.code === 'PROMO_INVALID') {
        handleRemoveVoucher();
        setVoucherError(result.error);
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
      coupon: appliedVoucher,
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
                    <span className="font-extrabold text-white">
                      ${(parseFloat(item.price) * item.quantity).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-[#222] pt-4">
                {appliedVoucher ? (
                  <div className="bg-green-950/40 border border-green-500 rounded-xl p-3.5 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-green-400 font-bold text-xs">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{appliedVoucher}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveVoucher}
                      className="text-xs text-gray-400 hover:text-white underline font-semibold"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleApplyVoucher} className="space-y-2">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          placeholder="Promo code (e.g. PAY2)"
                          value={voucherCode}
                          onChange={(e) => setVoucherCode(e.target.value)}
                          className="w-full bg-[#1a1a1a] border border-[#262626] rounded-xl py-3 pl-9 pr-3 text-xs uppercase text-white font-semibold focus:border-[#00AEEF] focus:outline-none tracking-widest"
                        />
                        <Tag className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-3.5" />
                      </div>
                      <button
                        type="submit"
                        disabled={isApplyingVoucher || !voucherCode.trim()}
                        className="bg-[#222] hover:bg-[#00AEEF] disabled:opacity-50 disabled:hover:bg-[#222] text-white font-bold px-5 rounded-xl text-xs transition border border-[#333] flex items-center justify-center min-w-[70px]"
                      >
                        {isApplyingVoucher ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Apply'}
                      </button>
                    </div>

                    {voucherError && (
                      <p className="text-red-400 text-xs flex items-center gap-1 mt-1 font-medium">
                        <AlertCircle className="w-3.5 h-3.5" /> {voucherError}
                      </p>
                    )}
                  </form>
                )}
              </div>

              <div className="border-t border-[#222] pt-4 space-y-2 text-sm">
                <div className="flex justify-between text-gray-400">
                  <span>Subtotal</span>
                  <span>${subtotal.toFixed(2)}</span>
                </div>

                <div className="flex justify-between text-gray-400">
                  <span>Shipping (Lebanon)</span>
                  <span className="font-semibold text-white">${shipping.toFixed(2)}</span>
                </div>

                {discountAmount > 0 && (
                  <div className="flex justify-between text-green-400 font-bold">
                    <span>Discount Applied</span>
                    <span>-${discountAmount.toFixed(2)}</span>
                  </div>
                )}

                <div className="flex justify-between items-center border-t border-[#222] pt-3 text-lg font-black text-white">
                  <span>Total Due (COD)</span>
                  <span className="text-2xl text-[#00AEEF]">${total.toFixed(2)}</span>
                </div>
              </div>

              <button
                type="submit"
                form="checkout-form"
                disabled={isSubmitting}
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