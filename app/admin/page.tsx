"use client";

import React, { useEffect, useState, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import AdminGate from '@/components/admin/AdminGate';
import PromotionsManager from '@/components/admin/promotions/PromotionsManager';
import * as XLSX from 'xlsx';
import {
  Package,
  ShoppingBag,
  Award,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  Clock,
  RefreshCw,
  Upload,
  X,
  Tag,
  Power,
  PowerOff,
  Percent,
  Megaphone,
  Eye,
  EyeOff,
  Sparkles,
  Copy,
  BarChart,
  Layers,
  Smartphone,
  Box,
  DollarSign, // تم إرجاع أيقونة ميزة الأسعار المجمعة
  Search, // 🆕 للبحث في العروض
  Calendar // 🆕 لتواريخ العروض
} from 'lucide-react';

const STORE_CATEGORIES = [
  'Kits',
  'Retro Kits',
  'Kids',
  'Winter Collection',
  'Puffer Jackets',
  'Full Sets',
  'Sweatshirts',
  'Long Sleeves',
  'Tracksuits',
  'Windbreakers',
  'Special Orders',
  'Pre-Order',
  'Boots',
  'Equipment',
  'Mystery Drop'
];

// المصفوفات الثابتة للمقاسات لتوليدها أوتوماتيكياً
const KIT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const BOOT_SIZES = ['38', '39', '40', '41', '42', '43', '44', '45'];
const KIDS_SIZES = ['2-4', '4-5', '5-6', '7-8', '9', '10-11', '12-13'];

export default function AdminPage() {
  return (
    <AdminGate>
      <AdminDashboard />
    </AdminGate>
  );
}

function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<'overview' | 'products' | 'inventory' | 'orders' | 'loyalty' | 'promos' | 'promotions' | 'popup' | 'bulk_price'>('overview');

  // States
  const [products, setProducts] = useState<any[]>([]);
  const [variants, setVariants] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [promos, setPromos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [pointValueUsd, setPointValueUsd] = useState<number>(0.05);
  const [editingProduct, setEditingProduct] = useState<any | null>(null);

  // إضافتك الرائعة للفلترة
  const [adminCategoryFilter, setAdminCategoryFilter] = useState<string>('All');

  const [newProduct, setNewProduct] = useState({
    title: '', price: '', category: 'Kits', league: 'Premier League', imageUrl: '', loyalty_points_earned: 20, initial_stock: 10
  });

  // 🆕 تم تحديث حالة العروض الترويجية (Promos) لتشمل الميزات الاحترافية
  const [newPromo, setNewPromo] = useState({
    code: '', description: '', discount_type: 'percentage', discount_value: 0, target_categories: [] as string[],
    min_order_amount: 0, max_discount_amount: '', start_date: '', expiration_date: '', usage_limit: '', usage_per_customer: ''
  });
  const [editingPromo, setEditingPromo] = useState<any | null>(null);
  const [promoSearchQuery, setPromoSearchQuery] = useState('');

  const [popupSettings, setPopupSettings] = useState({
    is_active: false,
    title: 'UNLOCK SPECIAL DEALS!',
    description: 'Claim your exclusive offers before they expire.',
    button_text: 'Start Shopping Now',
    button_link: '/catalog',
    delay_seconds: 3,
    show_frequency: 'once_per_session',
    footer_text: 'Enter the promo code at checkout. Only one code per order.',
    promos: [] as { title: string, subtitle: string, code: string }[]
  });

  // ERP States
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);
  const [waOrder, setWaOrder] = useState({ first_name: '', last_name: '', phone: '', address: '', variant_id: '', qty: 1 });
  const [stockAdjustment, setStockAdjustment] = useState<{ [key: string]: number }>({});

  // ----------------------------------------------------
  // 🔥 حالات ميزة تعديل الأسعار المجمّع (Bulk Price Editor)
  // ----------------------------------------------------
  const [bulkCategory, setBulkCategory] = useState('');
  const [bulkAdjType, setBulkAdjType] = useState('fixed_price');
  const [bulkAdjValue, setBulkAdjValue] = useState<number | ''>('');
  const [previewMode, setPreviewMode] = useState(false);
  const [previewProducts, setPreviewProducts] = useState<any[]>([]);
  const [isApplyingBulk, setIsApplyingBulk] = useState(false);
  const dynamicCategories = Array.from(new Set([...STORE_CATEGORIES, ...products.map(p => p.category).filter(Boolean)]));

  const fetchData = async () => {
    setLoading(true);

    const { data: productsData } = await supabase.from('products').select('*').order('id', { ascending: false });
    if (productsData) setProducts(productsData);

    const { data: variantsData } = await supabase.from('product_variants').select(`*, products (title, category, price, in_stock)`).order('product_id', { ascending: true });
    if (variantsData) setVariants(variantsData);

    const { data: ordersData } = await supabase.from('orders').select(`*, order_items(*)`).order('created_at', { ascending: false });
    if (ordersData) setOrders(ordersData);

    const { data: storeSettings } = await supabase.from('store_settings').select('loyalty_point_value_usd').eq('id', 1).single();
    if (storeSettings && storeSettings.loyalty_point_value_usd) setPointValueUsd(Number(storeSettings.loyalty_point_value_usd));

    const { data: promoData } = await supabase.from('promo_codes').select('*').order('id', { ascending: false });
    if (promoData) setPromos(promoData);

    const { data: popupData } = await supabase.from('popup_settings').select('*').eq('id', 1).single();
    if (popupData) {
      setPopupSettings({
        ...popupSettings,
        ...popupData,
        promos: popupData.promos || []
      });
    }

    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);

  const totalRevenue = orders.filter(o => o.order_status === 'Delivered' || o.status === 'Delivered').reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
  const websiteOrdersCount = orders.filter(o => o.source === 'Website' || !o.source).length;
  const whatsappOrdersCount = orders.filter(o => o.source === 'WhatsApp').length;

  // --- إضافة منتج فردي + توليد مقاساته ---
  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProduct.title || !newProduct.price) return alert("⚠️ يرجى إدخال عنوان المنتج وسعره!");

    const { data: insertedProduct, error } = await supabase.from('products').insert([{
      title: newProduct.title, price: parseFloat(newProduct.price), category: newProduct.category, league: newProduct.league,
      image_url: newProduct.imageUrl || 'https://images.unsplash.com/photo-1583318433420-532155e9d9e4?q=80&w=500',
      image_urls: newProduct.imageUrl ? [newProduct.imageUrl] : [], loyalty_points_earned: Number(newProduct.loyalty_points_earned) || 20,
      in_stock: true
    }]).select().single();

    if (error) { alert("🚨 خطأ أثناء الإضافة: " + error.message); return; }

    if (insertedProduct) {
      const categoryLower = newProduct.category.toLowerCase();
      let sizesToCreate = KIT_SIZES;
      if (categoryLower.includes('boot') || newProduct.category === 'Boots') sizesToCreate = BOOT_SIZES;
      else if (categoryLower === 'kids' || categoryLower.includes('kids')) sizesToCreate = KIDS_SIZES;

      const defaultStockQty = Number(newProduct.initial_stock) > 0 ? Number(newProduct.initial_stock) : 10;

      const variantsToInsert = sizesToCreate.map(size => ({
        product_id: insertedProduct.id,
        size: size,
        stock_quantity: defaultStockQty,
        low_stock_threshold: 2
      }));

      await supabase.from('product_variants').insert(variantsToInsert);

      alert("✅ تم إضافة المنتج وتوليد مقاساته في قسم المخزون بحالة In Stock بنجاح!");
      setNewProduct({ title: '', price: '', category: 'Kits', league: 'Premier League', imageUrl: '', loyalty_points_earned: 20, initial_stock: 10 });
      fetchData();
    }
  };

  // --- رفع المنتجات عبر إكسل + توليد مقاساتها ---
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
        if (jsonData.length === 0) return alert("⚠️ The Excel file is empty.");

        const parsedProducts = jsonData.map((row: any) => {
          const rowStock = row.Stock !== undefined ? row.Stock : row.Quantity !== undefined ? row.Quantity : row.stock_quantity;
          const parsedStock = rowStock !== undefined && !isNaN(parseInt(rowStock)) ? parseInt(rowStock) : 10;
          let rawCategory = (row.Category || row.category || 'Kits').toString().trim();
          if (rawCategory.toLowerCase() === 'long sleeve') rawCategory = 'Long Sleeves';
          if (rawCategory.toLowerCase() === 'training suits' || rawCategory.toLowerCase() === 'training suit') rawCategory = 'Tracksuits';
          if (rawCategory.toLowerCase() === 'windbreaker') rawCategory = 'Windbreakers';

          return {
            product: {
              title: row.Title || row.title || 'Unnamed',
              price: parseFloat(row.Price || row.price) || 0,
              category: rawCategory,
              league: row.League || row.league || '',
              image_url: row.ImageUrl || row.image_url || 'https://images.unsplash.com/photo-1583318433420-532155e9d9e4',
              image_urls: row.ImageUrl || row.image_url ? [row.ImageUrl || row.image_url] : [],
              loyalty_points_earned: parseInt(row.Points || row.loyalty_points_earned) || 20,
              in_stock: row.InStock !== undefined ? String(row.InStock).toLowerCase() === 'true' : true
            },
            initial_stock: parsedStock > 0 ? parsedStock : 10
          };
        });

        const formattedProducts = parsedProducts.map(p => p.product);
        const { data: insertedProducts, error } = await supabase.from('products').insert(formattedProducts).select();

        if (error) throw error;

        let allVariantsToInsert: any[] = [];
        if (insertedProducts && insertedProducts.length > 0) {
          insertedProducts.forEach((prod, idx) => {
            const catLower = prod.category?.toLowerCase() || '';
            let sizes = KIT_SIZES;
            if (catLower.includes('boot') || prod.category === 'Boots') sizes = BOOT_SIZES;
            else if (catLower === 'kids' || catLower.includes('kids')) sizes = KIDS_SIZES;

            const defaultStock = parsedProducts[idx]?.initial_stock || 10;

            sizes.forEach(s => {
              allVariantsToInsert.push({
                product_id: prod.id,
                size: s,
                stock_quantity: defaultStock,
                low_stock_threshold: 2
              });
            });
          });

          if (allVariantsToInsert.length > 0) {
            await supabase.from('product_variants').insert(allVariantsToInsert);
          }
        }

        alert(`✅ Successfully added ${formattedProducts.length} products with In Stock status generated in Inventory!`);
        fetchData();
      } catch (error: any) { alert("❌ Error: " + error.message); }
      finally { setIsUploading(false); if (fileInputRef.current) fileInputRef.current.value = ''; }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleSaveEditProduct = async () => {
    if (!editingProduct) return;
    const { error } = await supabase.from('products').update({
      title: editingProduct.title, price: parseFloat(editingProduct.price), category: editingProduct.category,
      league: editingProduct.league, image_url: editingProduct.imageUrl,
      image_urls: editingProduct.imageUrl ? [editingProduct.imageUrl] : editingProduct.image_urls,
      loyalty_points_earned: Number(editingProduct.loyalty_points_earned) || 20,
      in_stock: editingProduct.in_stock
    }).eq('id', editingProduct.id);
    if (!error) { alert("✅ تم التحديث!"); setEditingProduct(null); fetchData(); }
  };

  const handleDeleteProduct = async (id: number | string) => {
    if (!confirm("❓ هل أنت متأكد من الحذف؟ سيتم حذف جميع مقاسات هذا المنتج من المخزون أيضاً.")) return;
    await supabase.from('products').delete().eq('id', id); fetchData();
  };

  const toggleProductAvailability = async (id: number, currentStatus: boolean) => {
    await supabase.from('products').update({ in_stock: !currentStatus }).eq('id', id); fetchData();
  };

  const handleAddManualStock = async (variantId: string, currentStock: number) => {
    const qtyToAdd = Number(stockAdjustment[variantId]);
    if (!qtyToAdd || qtyToAdd <= 0) return;

    const newStock = currentStock + qtyToAdd;
    await supabase.from('product_variants').update({ stock_quantity: newStock }).eq('id', variantId);
    await supabase.from('stock_movements').insert([{ variant_id: variantId, quantity_change: qtyToAdd, quantity_after: newStock, reason: 'Manual Stock Addition' }]);

    alert(`✅ Stock updated successfully. Added +${qtyToAdd}`);
    setStockAdjustment({ ...stockAdjustment, [variantId]: 0 });
    fetchData();
  };

  const updateOrderStatus = async (orderId: string, newStatus: string, currentStatus: string) => {
    if ((newStatus === 'Cancelled' || newStatus === 'Returned') && currentStatus !== 'Cancelled' && currentStatus !== 'Returned') {
      const { data: orderItems } = await supabase.from('order_items').select('*').eq('order_id', orderId);
      if (orderItems && orderItems.length > 0) {
        for (const item of orderItems) {
          const { data: vData } = await supabase.from('product_variants').select('stock_quantity').eq('id', item.variant_id).single();
          if (vData) {
            const returnedStock = vData.stock_quantity + item.quantity;
            await supabase.from('product_variants').update({ stock_quantity: returnedStock }).eq('id', item.variant_id);
            await supabase.from('stock_movements').insert([{ variant_id: item.variant_id, quantity_change: item.quantity, quantity_after: returnedStock, reason: `${newStatus} Order`, order_id: orderId }]);
          }
        }
      }
    }

    if (newStatus === 'Delivered') {
      const { data: order } = await supabase.from('orders').select('*').eq('id', orderId).single();
      if (order && order.user_id && !order.points_awarded) {
        const pts = Number(order.points_earned) > 0 ? Number(order.points_earned) : 20;
        const { data: profile } = await supabase.from('profiles').select('loyalty_points').eq('id', order.user_id).single();
        let currentPts = profile ? Number(profile.loyalty_points) || 0 : 0;
        if (!profile) await supabase.from('profiles').insert([{ id: order.user_id, full_name: `${order.first_name || ''} ${order.last_name || ''}`.trim(), loyalty_points: 0, role: 'customer' }]);
        await supabase.from('profiles').update({ loyalty_points: currentPts + pts }).eq('id', order.user_id);
        await supabase.from('orders').update({ points_awarded: true }).eq('id', orderId);
      }
    }

    await supabase.from('orders').update({ order_status: newStatus, status: newStatus }).eq('id', orderId);
    fetchData();
  };

  const handleCreateWhatsappOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!waOrder.variant_id) return alert('⚠️ Please select a product/size.');

    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch('/api/admin/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token ?? ''}` },
      body: JSON.stringify({ ...waOrder, variant_id: Number(waOrder.variant_id), qty: Number(waOrder.qty) }),
    });
    const created = await res.json().catch(() => ({}));
    const error = res.ok ? null : { message: String(created.error || `Request failed (${res.status})`) };

    if (error) {
      if (error.message.includes('Out of stock')) alert("⚠️ This size does not have enough stock!");
      else alert("🚨 Error: " + error.message);
      return;
    }

    alert("✅ WhatsApp Order created and inventory deducted successfully!");
    setWaOrder({ first_name: '', last_name: '', phone: '', address: '', variant_id: '', qty: 1 });
    setIsWhatsAppModalOpen(false);
    fetchData();
  };

  const handleSaveLoyaltySettings = async () => {
    await supabase.from('store_settings').upsert([{ id: 1, loyalty_point_value_usd: pointValueUsd }]); alert("✅ تم الحفظ!");
  };

  // -----------------------------------------------------------------------------------
  // 🔥 دوال الأكواد الترويجية (الاحترافية والمحدثة) 🆕
  // -----------------------------------------------------------------------------------
  const toggleCategoryForPromo = (category: string) => {
    const isSelected = newPromo.target_categories.includes(category);
    if (isSelected) setNewPromo({ ...newPromo, target_categories: newPromo.target_categories.filter(c => c !== category) });
    else setNewPromo({ ...newPromo, target_categories: [...newPromo.target_categories, category] });
  };

  const handleAddPromoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPromo.code) return;
    const finalCategories = newPromo.target_categories.length > 0 ? newPromo.target_categories : STORE_CATEGORIES;

    const payload = {
      code: newPromo.code.toUpperCase().replace(/\s/g, ''),
      description: newPromo.description,
      discount_type: newPromo.discount_type,
      discount_value: Number(newPromo.discount_value),
      target_categories: finalCategories,
      min_order_amount: Number(newPromo.min_order_amount) || 0,
      max_discount_amount: newPromo.max_discount_amount ? Number(newPromo.max_discount_amount) : null,
      start_date: newPromo.start_date ? new Date(newPromo.start_date).toISOString() : null,
      expiration_date: newPromo.expiration_date ? new Date(newPromo.expiration_date).toISOString() : null,
      usage_limit: newPromo.usage_limit ? Number(newPromo.usage_limit) : null,
      usage_per_customer: newPromo.usage_per_customer ? Number(newPromo.usage_per_customer) : null,
    };

    const { error } = await supabase.from('promo_codes').insert([payload]);
    if (!error) {
      alert("✅ Promo Code successfully created!");
      setNewPromo({ code: '', description: '', discount_type: 'percentage', discount_value: 0, target_categories: [], min_order_amount: 0, max_discount_amount: '', start_date: '', expiration_date: '', usage_limit: '', usage_per_customer: '' });
      fetchData();
    }
    else alert("🚨 Error: This code might already exist or you didn't run the SQL update.");
  };

  // 🆕 دالة جديدة لحفظ تعديلات كود موجود
  const handleSaveEditPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPromo) return;
    const payload = {
      code: editingPromo.code.toUpperCase().replace(/\s/g, ''),
      description: editingPromo.description,
      discount_type: editingPromo.discount_type,
      discount_value: Number(editingPromo.discount_value),
      min_order_amount: Number(editingPromo.min_order_amount) || 0,
      max_discount_amount: editingPromo.max_discount_amount ? Number(editingPromo.max_discount_amount) : null,
      start_date: editingPromo.start_date ? new Date(editingPromo.start_date).toISOString() : null,
      expiration_date: editingPromo.expiration_date ? new Date(editingPromo.expiration_date).toISOString() : null,
      usage_limit: editingPromo.usage_limit ? Number(editingPromo.usage_limit) : null,
    };

    const { error } = await supabase.from('promo_codes').update(payload).eq('id', editingPromo.id);
    if (!error) { alert("✅ Promo updated successfully!"); setEditingPromo(null); fetchData(); }
    else alert("🚨 Error updating promo.");
  };

  const togglePromoStatus = async (id: number, currentStatus: boolean) => { await supabase.from('promo_codes').update({ is_active: !currentStatus }).eq('id', id); fetchData(); };
  const handleDeletePromo = async (id: number) => { if (!confirm("❓ Delete this promotion?")) return; await supabase.from('promo_codes').delete().eq('id', id); fetchData(); };

  const getPromoTypeBadge = (type: string, value: number) => {
    switch (type) {
      case 'percentage': return <span className="text-blue-400 bg-blue-900/30 px-2 py-1 rounded text-xs border border-blue-500/30">{value}% OFF</span>;
      case 'fixed': return <span className="text-green-400 bg-green-900/30 px-2 py-1 rounded text-xs border border-green-500/30">${value} OFF</span>;
      case 'b1g1_free': return <span className="text-pink-400 bg-pink-900/30 px-2 py-1 rounded text-xs border border-pink-500/30">Buy 1 Get 1 FREE</span>;
      case 'bogo_50': return <span className="text-amber-400 bg-amber-900/30 px-2 py-1 rounded text-xs border border-amber-500/30">Buy 1 Get 1 50%</span>;
      case 'b2g1_free': return <span className="text-purple-400 bg-purple-900/30 px-2 py-1 rounded text-xs border border-purple-500/30">Buy 2 Get 1 FREE</span>;
      case 'b1g1_fixed': return <span className="text-cyan-400 bg-cyan-900/30 px-2 py-1 rounded text-xs border border-cyan-500/30">Buy 1, 2nd for ${Number(value).toFixed(2)}</span>;
      default: return <span className="text-gray-400">Discount</span>;
    }
  };

  // 🆕 فلترة العروض باستخدام شريط البحث
  const filteredPromos = promos.filter(p => p.code.toLowerCase().includes(promoSearchQuery.toLowerCase()) || p.description?.toLowerCase().includes(promoSearchQuery.toLowerCase()));

  // -----------------------------------------------------------------------------------

  const handleAddPopupPromo = () => {
    setPopupSettings({
      ...popupSettings,
      promos: [...popupSettings.promos, { title: 'New Offer', subtitle: 'Valid on specific items', code: 'NEWCODE' }]
    });
  };

  const handleUpdatePopupPromo = (index: number, field: string, value: string) => {
    const updatedPromos = [...popupSettings.promos];
    updatedPromos[index] = { ...updatedPromos[index], [field]: value };
    setPopupSettings({ ...popupSettings, promos: updatedPromos });
  };

  const handleRemovePopupPromo = (index: number) => {
    const updatedPromos = popupSettings.promos.filter((_, i) => i !== index);
    setPopupSettings({ ...popupSettings, promos: updatedPromos });
  };

  const handleSavePopupSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from('popup_settings').upsert([{ id: 1, ...popupSettings }]);
    if (!error) alert("✅ Popup settings saved successfully!");
    else alert("🚨 Error saving popup: " + error.message);
  };

  // -----------------------------------------------------------------------------------
  // 🔥 دوال التسعير المجمّع (Bulk Price Editor Logic)
  // -----------------------------------------------------------------------------------
  const handlePreviewBulkPrice = () => {
    if (!bulkCategory) return alert("⚠️ Please select a product category first.");
    const val = Number(bulkAdjValue);
    if ((!bulkAdjValue || isNaN(val)) && bulkAdjType !== 'fixed_amount') return alert("⚠️ Please enter a valid numerical value.");

    const affectedProducts = products.filter(p => p.category === bulkCategory);
    if (affectedProducts.length === 0) return alert(`⚠️ No products found in the "${bulkCategory}" category.`);

    const preview = affectedProducts.map(p => {
      let newPrice = Number(p.price);
      switch (bulkAdjType) {
        case 'fixed_price':
          newPrice = val;
          break;
        case 'increase_percent':
          newPrice = newPrice * (1 + (val / 100));
          break;
        case 'decrease_percent':
          newPrice = newPrice * (1 - (val / 100));
          break;
        case 'fixed_amount':
          newPrice = newPrice + val;
          break;
      }

      newPrice = Math.max(0, newPrice); // منع الأسعار بالسالب

      return {
        id: p.id,
        title: p.title,
        category: p.category,
        currentPrice: Number(p.price),
        newPrice: Number(newPrice.toFixed(2))
      };
    });

    setPreviewProducts(preview);
    setPreviewMode(true);
  };

  const handleApplyBulkPrice = async () => {
    if (previewProducts.length === 0) return;
    setIsApplyingBulk(true);

    try {
      await Promise.all(
        previewProducts.map(p =>
          supabase.from('products').update({ price: p.newPrice }).eq('id', p.id)
        )
      );

      alert(`✅ Successfully updated prices for ${previewProducts.length} products!`);
      setPreviewMode(false);
      setPreviewProducts([]);
      setBulkAdjValue('');
      fetchData();
    } catch (error: any) {
      alert("🚨 Error updating prices: " + error.message);
    }

    setIsApplyingBulk(false);
  };

  return (
    <div className="bg-[#0a0a0a] min-h-screen py-10 text-white">
      <div className="container mx-auto px-6 max-w-7xl">

        {/* الترويسة والتبويبات المجمعة */}
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center mb-10 border-b border-[#1f1f1f] pb-6 gap-4">
          <div>
            <h1 className="text-3xl font-extrabold uppercase tracking-tight">ADMIN <span className="text-[#00AEEF]">ERP SYSTEM</span></h1>
            <p className="text-gray-400 text-sm mt-1">Football District Complete Management</p>
          </div>
          <div className="flex flex-wrap bg-[#121212] p-1.5 rounded-xl border border-[#222] gap-1.5">
            <button onClick={() => setActiveTab('overview')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'overview' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><BarChart className="w-4 h-4" /> Overview</button>
            <button onClick={() => setActiveTab('inventory')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'inventory' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><Layers className="w-4 h-4" /> Inventory</button>
            <button onClick={() => setActiveTab('products')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'products' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><Package className="w-4 h-4" /> Products</button>

            <button onClick={() => setActiveTab('bulk_price')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'bulk_price' ? 'bg-green-600 text-white' : 'text-gray-400 hover:text-green-400 border border-transparent hover:border-green-600/30'}`}><DollarSign className="w-4 h-4" /> Bulk Pricing</button>

            <button onClick={() => setActiveTab('orders')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'orders' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><ShoppingBag className="w-4 h-4" /> Orders</button>
            <button onClick={() => setActiveTab('promos')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'promos' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><Tag className="w-4 h-4" /> Promo codes (old)</button>
            <button onClick={() => setActiveTab('promotions')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'promotions' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><Sparkles className="w-4 h-4" /> Promotions</button>
            <button onClick={() => setActiveTab('popup')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'popup' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><Megaphone className="w-4 h-4" /> Popup</button>
            <button onClick={() => setActiveTab('loyalty')} className={`px-3 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${activeTab === 'loyalty' ? 'bg-[#00AEEF] text-white' : 'text-gray-400 hover:text-white'}`}><Award className="w-4 h-4" /> Loyalty</button>
          </div>
        </div>

        {loading ? (<div className="text-center py-20 text-gray-400">Loading ERP Data...</div>) : (
          <>
            {/* 1. تبويب Overview */}
            {activeTab === 'overview' && (
              <div className="space-y-8 animate-fadeIn">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                  <div className="bg-[#121212] border border-[#222] p-6 rounded-2xl">
                    <p className="text-gray-400 text-xs font-bold uppercase tracking-wider mb-2">Total Delivered Revenue</p>
                    <h2 className="text-3xl font-black text-white">${totalRevenue.toFixed(2)}</h2>
                  </div>
                  <div className="bg-[#121212] border border-[#222] p-6 rounded-2xl">
                    <p className="text-gray-400 text-xs font-bold uppercase tracking-wider mb-2">Total Orders</p>
                    <h2 className="text-3xl font-black text-white">{orders.length}</h2>
                  </div>
                  <div className="bg-[#121212] border border-[#222] p-6 rounded-2xl border-b-4 border-b-[#00AEEF]">
                    <p className="text-[#00AEEF] text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-2"><Box className="w-4 h-4" /> Website Orders</p>
                    <h2 className="text-3xl font-black text-white">{websiteOrdersCount}</h2>
                  </div>
                  <div className="bg-[#121212] border border-[#222] p-6 rounded-2xl border-b-4 border-b-[#25D366]">
                    <p className="text-[#25D366] text-xs font-bold uppercase tracking-wider mb-2 flex items-center gap-2"><Smartphone className="w-4 h-4" /> WhatsApp Orders</p>
                    <h2 className="text-3xl font-black text-white">{whatsappOrdersCount}</h2>
                  </div>
                </div>
              </div>
            )}

            {/* 2. تبويب Inventory */}
            {activeTab === 'inventory' && (
              <div className="bg-[#121212] rounded-2xl border border-[#1f1f1f] overflow-hidden animate-fadeIn">
                <div className="p-6 border-b border-[#222] flex justify-between items-center bg-[#1a1a1a]">
                  <h3 className="font-bold text-lg flex items-center gap-2"><Layers className="w-5 h-5 text-[#00AEEF]" /> Master Inventory</h3>
                  <button onClick={fetchData} className="text-xs text-[#00AEEF] hover:underline flex items-center gap-1 font-bold"><RefreshCw className="w-3 h-3" /> Refresh Stock</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#0a0a0a] text-xs uppercase text-gray-500 font-extrabold border-b border-[#222]">
                      <tr>
                        <th className="px-6 py-4">Product Name</th>
                        <th className="px-6 py-4">Variant / Size</th>
                        <th className="px-6 py-4">Current Stock</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Add New Stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1f1f1f]">
                      {variants.map(v => {
                        const isOutOfStock = v.stock_quantity === 0;
                        const isLowStock = v.stock_quantity > 0 && v.stock_quantity <= (v.low_stock_threshold || 2);
                        return (
                          <tr key={v.id} className="hover:bg-[#161616] transition">
                            <td className="px-6 py-4 font-bold text-white max-w-[200px] truncate" title={v.products?.title}>{v.products?.title || 'Unknown Product'}</td>
                            <td className="px-6 py-4 font-extrabold text-[#00AEEF]">{v.size}</td>
                            <td className="px-6 py-4 font-mono font-bold text-lg">{v.stock_quantity}</td>
                            <td className="px-6 py-4">
                              {isOutOfStock ? <span className="bg-red-950 text-red-400 text-[10px] font-black uppercase px-2 py-1 rounded border border-red-500/30">Out of Stock</span> :
                                isLowStock ? <span className="bg-amber-950 text-amber-400 text-[10px] font-black uppercase px-2 py-1 rounded border border-amber-500/30">Low Stock</span> :
                                  <span className="bg-green-950 text-green-400 text-[10px] font-black uppercase px-2 py-1 rounded border border-green-500/30">In Stock</span>}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex justify-end items-center gap-2">
                                <input type="number" min="1" placeholder="+ Qty" value={stockAdjustment[v.id] || ''} onChange={(e) => setStockAdjustment({ ...stockAdjustment, [v.id]: Number(e.target.value) })} className="w-16 bg-[#0a0a0a] border border-[#333] rounded-lg p-2 text-center text-xs text-white focus:border-[#00AEEF]" />
                                <button onClick={() => handleAddManualStock(v.id, v.stock_quantity)} className="bg-[#00AEEF] hover:bg-blue-500 text-white p-2 rounded-lg text-xs font-bold transition"><Plus className="w-4 h-4" /></button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 3. تبويب المنتجات */}
            {activeTab === 'products' && (
              <div className="space-y-8 animate-fadeIn">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <form onSubmit={handleAddProduct} className="bg-[#121212] p-6 rounded-2xl border border-[#1f1f1f] space-y-4">
                    <h3 className="font-bold text-lg border-b border-[#222] pb-3 flex items-center gap-2"><Plus className="w-5 h-5 text-[#00AEEF]" /> Add Base Product</h3>
                    <input type="text" required value={newProduct.title} onChange={(e) => setNewProduct({ ...newProduct, title: e.target.value })} placeholder="Title (e.g. Arsenal Home)" className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" />
                    <div className="grid grid-cols-3 gap-3">
                      <input type="number" step="0.01" required value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })} placeholder="Base Price ($)" className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" />
                      <input type="number" value={newProduct.loyalty_points_earned} onChange={(e) => setNewProduct({ ...newProduct, loyalty_points_earned: Number(e.target.value) })} placeholder="Loyalty Pts" className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" />
                      <input type="number" min="0" value={newProduct.initial_stock} onChange={(e) => setNewProduct({ ...newProduct, initial_stock: Number(e.target.value) })} placeholder="Stock / Size" className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" title="Default Stock Quantity per Size (Default: 10)" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <select value={newProduct.category} onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]">
                        {STORE_CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                      </select>
                      <select value={newProduct.league} onChange={(e) => setNewProduct({ ...newProduct, league: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]">
                        <option value="Premier League">Premier League</option><option value="La Liga">La Liga</option><option value="Serie A">Serie A</option><option value="Bundesliga">Bundesliga</option><option value="Ligue 1">Ligue 1</option><option value="Other / National">Other / National</option>
                      </select>
                    </div>
                    <input type="url" value={newProduct.imageUrl} onChange={(e) => setNewProduct({ ...newProduct, imageUrl: e.target.value })} placeholder="Image URL" className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" />
                    <button type="submit" className="w-full bg-[#00AEEF] hover:bg-blue-500 text-white font-extrabold py-3 rounded-xl transition">+ Create Product & Sync In-Stock Inventory</button>
                  </form>

                  <div className="bg-[#121212] p-6 rounded-2xl border border-[#1f1f1f] flex flex-col justify-center items-center text-center">
                    <h2 className="text-xl font-bold mb-2 flex items-center gap-2"><Upload className="w-5 h-5 text-[#00AEEF]" /> Bulk Upload via Excel</h2>
                    <p className="text-gray-400 text-xs mb-6 max-w-sm leading-relaxed">Upload an Excel (.xlsx) or CSV file. Columns can include:<br /> <strong className="text-white">Title, Price, Category, League, ImageUrl, Points, InStock, Stock</strong> (Default stock is 10, In Stock automatically)</p>
                    <input type="file" accept=".xlsx, .xls, .csv" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
                    <button onClick={() => fileInputRef.current?.click()} disabled={isUploading} className={`w-full py-5 border-2 border-dashed rounded-2xl font-bold transition flex items-center justify-center gap-3 ${isUploading ? 'border-gray-600 text-gray-500' : 'border-[#00AEEF] text-[#00AEEF] hover:bg-[#00AEEF]/10'}`}>
                      {isUploading ? <>Processing File...</> : <><Upload className="w-5 h-5" /> Select Excel File</>}
                    </button>
                  </div>
                </div>

                <div className="bg-[#121212] rounded-2xl border border-[#1f1f1f] overflow-hidden">
                  <div className="p-6 border-b border-[#222] flex flex-col sm:flex-row justify-between sm:items-center gap-4">
                    <div>
                      <h3 className="font-bold text-lg">Base Products List ({products.filter(p => adminCategoryFilter === 'All' ? true : p.category === adminCategoryFilter).length})</h3>
                      <p className="text-xs text-gray-400">Filter and manage products across categories</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <select
                        value={adminCategoryFilter}
                        onChange={(e) => setAdminCategoryFilter(e.target.value)}
                        className="bg-[#1a1a1a] border border-[#333] rounded-lg px-3 py-1.5 text-xs text-white focus:border-[#00AEEF]"
                      >
                        <option value="All">All Categories ({products.length})</option>
                        {STORE_CATEGORIES.map(cat => (
                          <option key={cat} value={cat}>{cat} ({products.filter(p => p.category === cat).length})</option>
                        ))}
                      </select>
                      <button onClick={fetchData} className="text-xs text-[#00AEEF] hover:underline flex items-center gap-1 font-bold"><RefreshCw className="w-3 h-3" /> Refresh List</button>
                    </div>
                  </div>
                  <div className="divide-y divide-[#1f1f1f] max-h-[600px] overflow-y-auto">
                    {products.filter(p => adminCategoryFilter === 'All' ? true : p.category === adminCategoryFilter).map((p) => {
                      const img = Array.isArray(p.image_urls) && p.image_urls.length > 0 ? p.image_urls[0] : p.imageUrl || p.image_url;
                      const isAvailable = p.in_stock !== false;
                      return (
                        <div key={p.id} className={`p-4 flex items-center justify-between gap-4 transition ${!isAvailable ? 'bg-[#1a0505] opacity-70' : 'hover:bg-[#161616]'}`}>
                          <div className="flex items-center gap-4">
                            <img src={img || 'https://images.unsplash.com/photo-1583318433420-532155e9d9e4?q=80&w=500'} alt="" className={`w-14 h-14 rounded-lg object-cover bg-[#1a1a1a] border border-[#333] ${!isAvailable ? 'grayscale' : ''}`} />
                            <div>
                              <p className={`font-bold text-sm ${!isAvailable ? 'text-gray-400 line-through' : 'text-white'}`}>{p.title}</p>
                              <div className="flex flex-wrap items-center gap-2 mt-1">
                                <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-[#1f1f1f] text-[#00AEEF] border border-[#333]">{p.category || 'Kits'}</span>
                                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${isAvailable ? 'bg-green-900/30 text-green-400 border-green-500/30' : 'bg-red-900/30 text-red-400 border-red-500/30'}`}>
                                  {isAvailable ? 'Web Vis: ON' : 'Web Vis: OFF'}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-4">
                            <span className={`font-black text-lg ${!isAvailable ? 'text-gray-500' : 'text-white'}`}>${p.price}</span>
                            <div className="flex items-center gap-2">
                              <button onClick={() => toggleProductAvailability(p.id, isAvailable)} className={`p-2 rounded-lg transition ${isAvailable ? 'bg-[#1f1f1f] hover:bg-yellow-600 text-gray-300 hover:text-white' : 'bg-red-900 hover:bg-green-600 text-red-300 hover:text-white'}`} title={isAvailable ? "Hide from Website" : "Show on Website"}>
                                {isAvailable ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                              </button>
                              <button onClick={() => setEditingProduct({ ...p, imageUrl: img })} className="p-2 bg-[#1f1f1f] hover:bg-[#00AEEF] text-gray-300 hover:text-white rounded-lg transition" title="Edit"><Edit3 className="w-4 h-4" /></button>
                              <button onClick={() => handleDeleteProduct(p.id)} className="p-2 bg-[#1f1f1f] hover:bg-red-600 text-gray-300 hover:text-white rounded-lg transition" title="Delete"><Trash2 className="w-4 h-4" /></button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* 4. התبويب الخاص بميزة Bulk Pricing (تعديل الأسعار المجمّع) */}
            {activeTab === 'bulk_price' && (
              <div className="space-y-8 animate-fadeIn">
                <div className="bg-[#121212] p-6 md:p-8 rounded-2xl border border-[#1f1f1f] shadow-xl">
                  <h3 className="font-bold text-xl border-b border-[#222] pb-4 flex items-center gap-2 mb-6">
                    <DollarSign className="w-6 h-6 text-green-500" /> Bulk Price Editor
                  </h3>

                  {!previewMode ? (
                    <div className="space-y-6">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div>
                          <label className="block text-sm font-bold text-gray-300 mb-2">1. Select Category</label>
                          <select value={bulkCategory} onChange={(e) => setBulkCategory(e.target.value)} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3.5 text-white focus:border-[#00AEEF]">
                            <option value="">-- Choose Category --</option>
                            {dynamicCategories.map(cat => <option key={cat as string} value={cat as string}>{cat as string}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-gray-300 mb-2">2. Adjustment Type</label>
                          <select value={bulkAdjType} onChange={(e) => setBulkAdjType(e.target.value)} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3.5 text-white focus:border-[#00AEEF]">
                            <option value="fixed_price">Set Fixed Price ($)</option>
                            <option value="increase_percent">Increase by Percentage (+%)</option>
                            <option value="decrease_percent">Decrease by Percentage (-%)</option>
                            <option value="fixed_amount">Increase/Decrease Amount (+/- $)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-gray-300 mb-2">3. Value</label>
                          <input type="number" step="0.01" value={bulkAdjValue} onChange={(e) => setBulkAdjValue(e.target.value === '' ? '' : Number(e.target.value))} placeholder="e.g. 15 or 49.99" className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3.5 text-white focus:border-[#00AEEF]" />
                          {bulkAdjType === 'fixed_amount' && <p className="text-[10px] text-gray-500 mt-1">Use a negative number (e.g. -5) to reduce price.</p>}
                        </div>
                      </div>
                      <button onClick={handlePreviewBulkPrice} className="w-full bg-green-600 hover:bg-green-500 text-white font-extrabold py-4 rounded-xl transition shadow-lg text-lg flex justify-center items-center gap-2">
                        <Eye className="w-5 h-5" /> Preview Price Changes
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-6 animate-fadeIn">
                      <div className="bg-amber-900/20 border border-amber-500/30 p-5 rounded-xl flex items-center justify-between">
                        <div>
                          <h4 className="text-amber-400 font-bold text-lg mb-1">Previewing Changes</h4>
                          <p className="text-sm text-gray-300">You are about to update the prices of <strong className="text-white text-base">{previewProducts.length}</strong> products in the <strong className="text-white text-base">{bulkCategory}</strong> category.</p>
                        </div>
                      </div>

                      <div className="max-h-[400px] overflow-y-auto border border-[#333] rounded-xl">
                        <table className="w-full text-left text-sm">
                          <thead className="bg-[#1a1a1a] text-xs uppercase text-gray-500 font-extrabold border-b border-[#333] sticky top-0">
                            <tr>
                              <th className="px-6 py-4">Product Name</th>
                              <th className="px-6 py-4">Current Price</th>
                              <th className="px-6 py-4 text-green-400">New Price</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#1f1f1f]">
                            {previewProducts.map(p => (
                              <tr key={p.id} className="hover:bg-[#161616]">
                                <td className="px-6 py-3 font-bold text-white max-w-[250px] truncate" title={p.title}>{p.title}</td>
                                <td className="px-6 py-3 text-gray-400 line-through">${p.currentPrice.toFixed(2)}</td>
                                <td className="px-6 py-3 text-green-400 font-black">${p.newPrice.toFixed(2)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-4 pt-4 border-t border-[#222]">
                        <button onClick={() => setPreviewMode(false)} disabled={isApplyingBulk} className="flex-1 bg-[#1a1a1a] text-gray-300 hover:text-white py-4 rounded-xl border border-[#333] font-bold transition">
                          Cancel & Go Back
                        </button>
                        <button onClick={handleApplyBulkPrice} disabled={isApplyingBulk} className="flex-1 bg-green-600 hover:bg-green-500 text-white py-4 rounded-xl font-extrabold flex justify-center items-center gap-2 transition shadow-lg">
                          {isApplyingBulk ? <><RefreshCw className="w-5 h-5 animate-spin" /> Updating Database...</> : `Confirm & Apply to ${previewProducts.length} Products`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 5. تبويب الطلبات */}
            {activeTab === 'orders' && (
              <div className="space-y-6 animate-fadeIn">
                <button onClick={() => setIsWhatsAppModalOpen(true)} className="bg-[#25D366] hover:bg-[#20b858] text-white font-extrabold px-6 py-4 rounded-xl shadow-lg flex items-center gap-2 transition">
                  <Smartphone className="w-5 h-5" /> + New WhatsApp Order
                </button>

                <div className="bg-[#121212] rounded-2xl border border-[#1f1f1f] overflow-hidden">
                  <div className="p-6 border-b border-[#222] flex justify-between items-center">
                    <h3 className="font-bold text-lg">Central Orders Tracker ({orders.length})</h3>
                    <button onClick={fetchData} className="text-xs text-[#00AEEF] hover:underline flex items-center gap-1 font-bold"><RefreshCw className="w-3 h-3" /> Refresh Orders</button>
                  </div>
                  <div className="divide-y divide-[#1f1f1f]">
                    {orders.length === 0 ? <div className="p-12 text-center text-gray-400">No orders placed yet.</div> : orders.map((order) => {
                      const status = order.order_status || order.status || 'Pending';
                      const isWebsite = order.source !== 'WhatsApp';
                      return (
                        <div key={order.id} className="p-6 space-y-4 hover:bg-[#161616] transition">
                          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                            <div>
                              <div className="flex items-center gap-2 mb-1">
                                <p className="font-mono text-xs text-gray-400">ORDER #{order.id.slice(0, 8).toUpperCase()}</p>
                                <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded border ${isWebsite ? 'bg-[#00AEEF]/20 text-[#00AEEF] border-[#00AEEF]/30' : 'bg-[#25D366]/20 text-[#25D366] border-[#25D366]/30'}`}>
                                  {isWebsite ? '🌐 Website' : '💬 WhatsApp'}
                                </span>
                              </div>
                              <h4 className="font-extrabold text-white text-base mt-1">{order.first_name} {order.last_name} ({order.phone})</h4>
                              <p className="text-xs text-gray-400 mt-1">{order.address}</p>
                              {order.promo_code && <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold bg-purple-500/10 text-purple-400 border border-purple-500/30 px-3 py-1.5 rounded-lg"><Tag className="w-3.5 h-3.5" /> Promo Used: {order.promo_code}</div>}
                              {order.notes && <p className="text-xs text-amber-400 mt-2 bg-amber-500/10 p-2 rounded border border-amber-500/30">📝 Notes: {order.notes}</p>}
                            </div>
                            <div className="flex items-center gap-3">
                              <select
                                value={status}
                                onChange={(e) => updateOrderStatus(order.id, e.target.value, status)}
                                className={`text-xs font-bold rounded-lg p-2 border focus:outline-none 
                                    ${status === 'Delivered' ? 'bg-green-950 text-green-400 border-green-500/30' :
                                    status === 'Cancelled' || status === 'Returned' ? 'bg-red-950 text-red-400 border-red-500/30' :
                                      'bg-yellow-950 text-yellow-400 border-yellow-500/30'}`}
                              >
                                <option value="Pending">Pending</option>
                                <option value="Confirmed">Confirmed</option>
                                <option value="Processing">Processing</option>
                                <option value="Shipped">Shipped</option>
                                <option value="Delivered">Delivered</option>
                                <option value="Returned">Returned (Restocks)</option>
                                <option value="Cancelled">Cancelled (Restocks)</option>
                              </select>
                            </div>
                          </div>
                          <div className="bg-[#1a1a1a] p-3 rounded-xl border border-[#262626] space-y-1">
                            {order.order_items && order.order_items.length > 0 ? (
                              order.order_items.map((item: any, idx: number) => {
                                const v = variants.find(vr => vr.id === item.variant_id);
                                return (
                                  <div key={idx} className="flex justify-between text-xs text-gray-300">
                                    <span>{item.quantity}x {item.title || v?.products?.title || 'Item'}{!item.title && ` (Size: ${v?.size || '?'})`}</span>
                                    <span className="font-bold text-white">
                                      ${item.unit_price}
                                      {Number(item.discount_amount) > 0 && <span className="text-green-400 ml-2">−${Number(item.discount_amount).toFixed(2)}</span>}
                                    </span>
                                  </div>
                                )
                              })
                            ) : (
                              Array.isArray(order.items) && order.items.map((item: any, idx: number) => (
                                <div key={idx} className="flex justify-between text-xs text-gray-300"><span>{item.quantity}x {item.title}</span><span className="font-bold text-white">${item.price}</span></div>
                              ))
                            )}
                            {Number(order.discount_total) > 0 && (
                              <div className="border-t border-[#2d2d2d] pt-2 mt-2 flex justify-between text-xs text-green-400 font-bold">
                                <span>
                                  Discount{order.promo_code ? ` (${order.promo_code})` : ''}
                                  {Array.isArray(order.pricing?.applied) && order.pricing.applied.length > 0 && (
                                    <span className="text-gray-500 font-normal"> · {order.pricing.applied.map((a: { name: string }) => a.name).join(', ')}</span>
                                  )}
                                </span>
                                <span>−${Number(order.discount_total).toFixed(2)}</span>
                              </div>
                            )}
                            {Number(order.shipping_discount) > 0 && (
                              <div className="flex justify-between text-xs text-green-400"><span>Free delivery</span><span>−${Number(order.shipping_discount).toFixed(2)}</span></div>
                            )}
                            <div className="border-t border-[#2d2d2d] pt-2 mt-2 flex justify-between items-center text-sm font-extrabold text-white"><span>Total (COD):</span><span className="text-[#00AEEF]">${order.total_amount}</span></div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* 🆕 6. تبويب الأكواد الذكية (Promos) المحدث والمطور 🆕 */}
            {activeTab === 'promos' && (
              <div className="space-y-8 animate-fadeIn">
                <form onSubmit={handleAddPromoCode} className="bg-[#121212] p-8 rounded-2xl border border-[#1f1f1f] shadow-xl max-w-5xl mx-auto space-y-6">
                  <h3 className="font-bold text-xl border-b border-[#222] pb-4 flex items-center gap-2">
                    <Tag className="w-6 h-6 text-[#00AEEF]" /> Advanced Promo Code Builder
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div><label className="block text-sm font-bold text-gray-300 mb-2">Promo Code (e.g. PAY2, SAVE10)</label><input type="text" required value={newPromo.code} onChange={(e) => setNewPromo({ ...newPromo, code: e.target.value.toUpperCase() })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF] tracking-widest font-mono" /></div>
                    <div><label className="block text-sm font-bold text-gray-300 mb-2">Internal Description (Optional)</label><input type="text" value={newPromo.description} onChange={(e) => setNewPromo({ ...newPromo, description: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF]" /></div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-5 bg-[#161616] rounded-xl border border-[#2b2b2b]">
                    <div>
                      <label className="block text-sm font-bold text-gray-300 mb-2">Offer Type</label>
                      <select value={newPromo.discount_type} onChange={(e) => setNewPromo({ ...newPromo, discount_type: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white text-sm focus:border-[#00AEEF]">
                        <option value="percentage">Discount Percentage (%)</option>
                        <option value="fixed">Fixed Amount ($)</option>
                        <option value="b1g1_free">Buy 1 Get 1 FREE</option>
                        <option value="bogo_50">Buy 1 Get 1 50% OFF</option>
                        <option value="b2g1_free">Buy 2 Get 1 FREE</option>
                        <option value="b1g1_fixed">Buy 1, Get 2nd for $X</option>
                      </select>
                    </div>
                    {(newPromo.discount_type === 'percentage' || newPromo.discount_type === 'fixed') && (
                      <div>
                        <label className="block text-sm font-bold text-gray-300 mb-2 flex items-center gap-1"><Percent className="w-4 h-4 text-amber-400" /> Value</label>
                        <input type="number" required min="0" step="0.01" value={newPromo.discount_value} onChange={(e) => setNewPromo({ ...newPromo, discount_value: Number(e.target.value) })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF]" />
                      </div>
                    )}
                    {newPromo.discount_type === 'b1g1_fixed' && (
                      <div className="md:col-span-2">
                        <label className="block text-sm font-bold text-gray-300 mb-2">Price of the 2nd Item ($)</label>
                        <input type="number" required min="0" step="0.01" value={newPromo.discount_value} onChange={(e) => setNewPromo({ ...newPromo, discount_value: Number(e.target.value) })} placeholder="e.g. 9.99" className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF]" />
                        <p className="text-xs text-gray-500 mt-2">
                          Customer pays full price for the 1st item and ${(Number(newPromo.discount_value) || 0).toFixed(2)} for the 2nd. In each pair the cheaper item gets the special price (e.g. $24.99 + $24.99 → $24.99 + ${(Number(newPromo.discount_value) || 0).toFixed(2)}).
                        </p>
                      </div>
                    )}
                    {newPromo.discount_type === 'percentage' && (
                      <div>
                        <label className="block text-sm font-bold text-gray-300 mb-2">Max Discount Amount ($)</label>
                        <input type="number" min="0" value={newPromo.max_discount_amount} onChange={(e) => setNewPromo({ ...newPromo, max_discount_amount: e.target.value })} placeholder="Optional limit" className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF]" />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-5 bg-[#161616] rounded-xl border border-[#2b2b2b]">
                    <div>
                      <label className="block text-sm font-bold text-gray-300 mb-2">Min Order Amount ($)</label>
                      <input type="number" min="0" value={newPromo.min_order_amount} onChange={(e) => setNewPromo({ ...newPromo, min_order_amount: Number(e.target.value) })} placeholder="0" className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white text-sm focus:border-[#00AEEF]" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-300 mb-2">Total Usage Limit</label>
                      <input type="number" min="1" value={newPromo.usage_limit} onChange={(e) => setNewPromo({ ...newPromo, usage_limit: e.target.value })} placeholder="Unlimited if empty" className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white text-sm focus:border-[#00AEEF]" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-300 mb-2">Start Date</label>
                      <input type="datetime-local" value={newPromo.start_date} onChange={(e) => setNewPromo({ ...newPromo, start_date: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white text-xs focus:border-[#00AEEF] [color-scheme:dark]" />
                    </div>
                    <div>
                      <label className="block text-sm font-bold text-gray-300 mb-2">Expiration Date</label>
                      <input type="datetime-local" value={newPromo.expiration_date} onChange={(e) => setNewPromo({ ...newPromo, expiration_date: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white text-xs focus:border-[#00AEEF] [color-scheme:dark]" />
                    </div>
                  </div>

                  <div className="p-5 bg-[#161616] rounded-xl border border-[#2b2b2b]">
                    <label className="block text-sm font-bold text-gray-300 mb-3">Target Categories (Leave empty for entire store)</label>
                    <div className="flex flex-wrap gap-3">
                      {STORE_CATEGORIES.map(cat => (
                        <label key={cat} className={`cursor-pointer px-4 py-2 rounded-lg text-sm font-bold border transition flex items-center gap-2 ${newPromo.target_categories.includes(cat) ? 'bg-[#00AEEF]/20 border-[#00AEEF] text-[#00AEEF]' : 'bg-[#1a1a1a] border-[#333] text-gray-400 hover:border-gray-500'}`}>
                          <input type="checkbox" className="hidden" checked={newPromo.target_categories.includes(cat)} onChange={() => toggleCategoryForPromo(cat)} />
                          {newPromo.target_categories.includes(cat) && <CheckCircle2 className="w-4 h-4" />} {cat}
                        </label>
                      ))}
                    </div>
                  </div>
                  <button type="submit" className="w-full bg-[#00AEEF] hover:bg-blue-500 text-white font-extrabold py-4 rounded-xl transition shadow-lg text-lg">+ Launch Custom Promo</button>
                </form>

                <div className="bg-[#121212] rounded-2xl border border-[#1f1f1f] overflow-hidden">
                  <div className="p-6 border-b border-[#222] flex flex-col md:flex-row justify-between items-center gap-4">
                    <h3 className="font-bold text-lg">Active & Past Campaigns ({promos.length})</h3>
                    <div className="relative w-full md:w-64">
                      <input type="text" placeholder="Search codes..." value={promoSearchQuery} onChange={(e) => setPromoSearchQuery(e.target.value)} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl py-2 pl-9 pr-4 text-sm text-white focus:border-[#00AEEF] outline-none" />
                      <Search className="w-4 h-4 text-gray-500 absolute left-3 top-2.5" />
                    </div>
                  </div>
                  <div className="divide-y divide-[#1f1f1f]">
                    {filteredPromos.length === 0 ? <div className="p-12 text-center text-gray-500">No campaigns found.</div> : filteredPromos.map((promo) => {
                      const isExpired = promo.expiration_date && new Date(promo.expiration_date) < new Date();
                      const isLimitReached = promo.usage_limit && promo.usage_count >= promo.usage_limit;
                      return (
                        <div key={promo.id} className={`p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 transition ${isExpired || isLimitReached ? 'opacity-60 bg-[#161616]' : 'hover:bg-[#161616]'}`}>
                          <div>
                            <div className="flex items-center gap-3 mb-2">
                              <span className="font-mono text-xl font-black text-[#00AEEF] tracking-widest">{promo.code}</span>
                              {getPromoTypeBadge(promo.discount_type, promo.discount_value)}
                              {isExpired && <span className="text-[10px] bg-red-900/30 text-red-400 px-2 py-0.5 rounded border border-red-500/30">Expired</span>}
                              {isLimitReached && <span className="text-[10px] bg-amber-900/30 text-amber-400 px-2 py-0.5 rounded border border-amber-500/30">Limit Reached</span>}
                            </div>
                            <p className="text-sm text-gray-400 mb-2">{promo.description || 'No description'}</p>
                            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-gray-500 font-medium">
                              <span className="flex items-center gap-1"><ShoppingBag className="w-3.5 h-3.5" /> Min Order: ${promo.min_order_amount || 0}</span>
                              <span className="flex items-center gap-1 text-purple-400"><RefreshCw className="w-3.5 h-3.5" /> Used: {promo.usage_count || 0} {promo.usage_limit ? `/ ${promo.usage_limit}` : 'times'}</span>
                              {promo.expiration_date && <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> Expires: {new Date(promo.expiration_date).toLocaleDateString()}</span>}
                            </div>
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {promo.target_categories && promo.target_categories.length > 0 ? promo.target_categories.map((c: string) => <span key={c} className="text-[10px] bg-[#1a1a1a] border border-[#333] px-2 py-1 rounded text-gray-400">{c}</span>) : <span className="text-[10px] bg-green-900/20 border border-green-500/30 px-2 py-1 rounded text-green-400">Entire Store</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-extrabold uppercase px-3 py-1.5 rounded-full border ${promo.is_active ? 'bg-green-950/40 text-green-400 border-green-500/30' : 'bg-red-950/40 text-red-400 border-red-500/30'}`}>{promo.is_active ? 'Active' : 'Disabled'}</span>
                            <button onClick={() => togglePromoStatus(promo.id, promo.is_active)} className={`p-2.5 rounded-xl transition ${promo.is_active ? 'bg-[#1a1a1a] hover:bg-yellow-600 text-gray-300 border border-[#333]' : 'bg-[#1a1a1a] hover:bg-green-600 text-gray-300 border border-[#333]'}`} title="Toggle Status">{promo.is_active ? <PowerOff className="w-4 h-4" /> : <Power className="w-4 h-4" />}</button>
                            <button onClick={() => setEditingPromo(promo)} className="p-2.5 bg-[#1a1a1a] border border-[#333] hover:bg-[#00AEEF] hover:text-white text-gray-300 rounded-xl transition" title="Edit Offer"><Edit3 className="w-4 h-4" /></button>
                            <button onClick={() => handleDeletePromo(promo.id)} className="p-2.5 bg-[#1a1a1a] border border-[#333] hover:bg-red-600 hover:text-white text-gray-300 rounded-xl transition" title="Delete"><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'promotions' && <PromotionsManager />}

            {/* 7. تبويب الـ Popup Builder */}
            {activeTab === 'popup' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 animate-fadeIn">
                <form onSubmit={handleSavePopupSettings} className="bg-[#121212] p-6 md:p-8 rounded-2xl border border-[#1f1f1f] shadow-xl space-y-6">
                  <div className="flex items-center justify-between border-b border-[#222] pb-4">
                    <h3 className="font-bold text-xl flex items-center gap-2"><Megaphone className="w-6 h-6 text-[#00AEEF]" /> Global Popup Builder</h3>
                    <button type="button" onClick={() => setPopupSettings({ ...popupSettings, is_active: !popupSettings.is_active })} className={`relative w-16 h-8 rounded-full transition-colors duration-300 focus:outline-none ${popupSettings.is_active ? 'bg-[#00AEEF]' : 'bg-[#333]'}`}>
                      <div className={`absolute top-1 left-1 bg-white w-6 h-6 rounded-full transition-transform duration-300 shadow-sm flex items-center justify-center ${popupSettings.is_active ? 'translate-x-8' : ''}`}>{popupSettings.is_active && <Power className="w-3 h-3 text-[#00AEEF]" />}</div>
                    </button>
                  </div>

                  <div className="space-y-6">
                    <div className="space-y-4 bg-[#161616] p-5 rounded-xl border border-[#222]">
                      <div><label className="block text-xs font-bold text-gray-400 mb-1">Headline (Title)</label><input type="text" value={popupSettings.title} onChange={(e) => setPopupSettings({ ...popupSettings, title: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF] uppercase font-black" /></div>
                      <div><label className="block text-xs font-bold text-gray-400 mb-1">Subtext (Description)</label><input type="text" value={popupSettings.description} onChange={(e) => setPopupSettings({ ...popupSettings, description: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF]" /></div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-1">Show Frequency</label>
                          <select value={popupSettings.show_frequency} onChange={(e) => setPopupSettings({ ...popupSettings, show_frequency: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white text-sm focus:border-[#00AEEF]">
                            <option value="always">Always Show</option>
                            <option value="once_per_session">Once per visit (Session)</option>
                            <option value="once_per_day">Once every 24 hours</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-1">Delay (Seconds)</label>
                          <input type="number" min="0" value={popupSettings.delay_seconds} onChange={(e) => setPopupSettings({ ...popupSettings, delay_seconds: Number(e.target.value) })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF]" />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-[#222] pt-4">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-sm text-gray-300">Promo Code Blocks</h4>
                        <button type="button" onClick={handleAddPopupPromo} className="text-[#00AEEF] text-xs font-bold flex items-center gap-1 hover:underline"><Plus className="w-3 h-3" /> Add Promo</button>
                      </div>

                      {popupSettings.promos.map((promo, index) => (
                        <div key={index} className="bg-[#1a1a1a] p-4 rounded-xl border border-[#333] relative">
                          <button type="button" onClick={() => handleRemovePopupPromo(index)} className="absolute top-2 right-2 text-gray-500 hover:text-red-500"><X className="w-4 h-4" /></button>
                          <div className="space-y-3 mt-2">
                            <input type="text" value={promo.title} onChange={(e) => handleUpdatePopupPromo(index, 'title', e.target.value)} placeholder="Title (e.g. Buy 1, Get 1 50% OFF)" className="w-full bg-[#121212] border border-[#222] rounded-lg p-2 text-xs text-white" />
                            <input type="text" value={promo.subtitle} onChange={(e) => handleUpdatePopupPromo(index, 'subtitle', e.target.value)} placeholder="Subtitle (e.g. Valid on all kits)" className="w-full bg-[#121212] border border-[#222] rounded-lg p-2 text-xs text-white" />
                            <input type="text" value={promo.code} onChange={(e) => handleUpdatePopupPromo(index, 'code', e.target.value.toUpperCase())} placeholder="PROMO CODE" className="w-full bg-[#121212] border border-[#222] rounded-lg p-2 text-xs font-mono tracking-widest text-[#00AEEF]" />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-4 border-t border-[#222] pt-4">
                      <div><label className="block text-xs font-bold text-gray-400 mb-1">Button Text</label><input type="text" value={popupSettings.button_text} onChange={(e) => setPopupSettings({ ...popupSettings, button_text: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF] font-bold text-sm" /></div>
                      <div><label className="block text-xs font-bold text-gray-400 mb-1">Button Link</label><input type="text" value={popupSettings.button_link} onChange={(e) => setPopupSettings({ ...popupSettings, button_link: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF] text-sm" /></div>
                    </div>
                    <div><label className="block text-xs font-bold text-gray-400 mb-1">Footer Note</label><input type="text" value={popupSettings.footer_text} onChange={(e) => setPopupSettings({ ...popupSettings, footer_text: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-3 text-white focus:border-[#00AEEF] text-xs" /></div>
                  </div>

                  <button type="submit" className="w-full bg-[#00AEEF] hover:bg-blue-500 text-white font-extrabold py-4 rounded-xl transition shadow-lg text-lg">Save Popup Settings</button>
                </form>

                <div className="hidden lg:flex flex-col items-center justify-center p-8 bg-[#0a0a0a] border-2 border-dashed border-[#222] rounded-2xl relative">
                  <div className="absolute top-4 left-4 text-xs font-bold text-gray-500 uppercase flex items-center gap-2"><span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span> Live Preview</div>

                  <div className={`relative w-full max-w-[380px] bg-[#0d0d0d] border border-[#1f1f1f] rounded-3xl overflow-hidden shadow-2xl transition-all duration-500 p-6 ${!popupSettings.is_active ? 'opacity-40 grayscale scale-95' : 'opacity-100 scale-100'}`}>
                    <button disabled className="absolute top-4 right-4 text-gray-400 hover:text-white p-1.5 bg-[#1a1a1a] rounded-full"><X className="w-4 h-4" /></button>

                    <div className="flex flex-col items-center mb-6">
                      <div className="w-12 h-12 rounded-full border border-[#222] flex items-center justify-center mb-4 bg-[#121212]">
                        <Sparkles className="text-[#00AEEF] w-6 h-6" />
                      </div>
                      <h2 className="text-xl font-black uppercase text-center text-white mb-2 leading-tight">{popupSettings.title}</h2>
                      <p className="text-sm text-gray-400 text-center">{popupSettings.description}</p>
                    </div>

                    <div className="space-y-4 mb-6">
                      {popupSettings.promos.map((promo, idx) => (
                        <div key={idx} className="bg-[#121212] border border-[#222] rounded-2xl p-4">
                          <h3 className="font-bold text-white text-[15px] mb-1">{promo.title}</h3>
                          <p className="text-xs text-gray-400 mb-4">{promo.subtitle}</p>
                          <div className="flex items-center justify-between bg-[#1a1a1a] border border-[#333] rounded-xl px-4 py-3">
                            <div className="flex items-center gap-2 text-white font-bold tracking-widest text-sm">
                              <Tag className="w-4 h-4 text-gray-500" /> {promo.code}
                            </div>
                            <button className="flex items-center gap-1.5 text-gray-400 hover:text-white text-xs font-bold transition">
                              <Copy className="w-3.5 h-3.5" /> Copy
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <button disabled className="w-full bg-[#005c8a] text-white font-bold py-4 rounded-xl flex items-center justify-center gap-2 text-sm shadow-md">
                      <ShoppingBag className="w-4 h-4" /> {popupSettings.button_text}
                    </button>

                    <p className="text-[10px] text-gray-500 text-center mt-4 px-4">{popupSettings.footer_text}</p>
                  </div>
                  {!popupSettings.is_active && <p className="text-red-400 text-xs font-bold mt-6">⚠️ Currently Disabled. Toggle the switch to activate.</p>}
                </div>
              </div>
            )}

            {/* 8. تبويب الولاء */}
            {activeTab === 'loyalty' && (
              <div className="bg-[#121212] p-8 rounded-2xl border border-[#1f1f1f] max-w-xl space-y-6">
                <h3 className="font-bold text-xl border-b border-[#222] pb-4 flex items-center gap-2">
                  <Award className="w-6 h-6 text-amber-400" /> Loyalty Program Settings
                </h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-bold text-gray-300 mb-2">1 Loyalty Point Value (in USD)</label>
                    <input type="number" step="0.001" value={pointValueUsd} onChange={(e) => setPointValueUsd(Number(e.target.value))} className="w-full bg-[#1a1a1a] border border-[#333] rounded-xl p-4 text-white font-bold text-lg focus:border-[#00AEEF] focus:outline-none" />
                  </div>
                  <button onClick={handleSaveLoyaltySettings} className="w-full bg-[#00AEEF] hover:bg-blue-500 text-white font-extrabold py-4 rounded-xl transition shadow-lg">Save Loyalty Settings</button>
                </div>
              </div>
            )}
          </>
        )}

        {/* --- 🆕 نافذة تعديل الأكواد الترويجية (Edit Promo Modal) 🆕 --- */}
        {editingPromo && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-[60] p-4">
            <div className="bg-[#121212] border border-[#222] rounded-2xl p-6 max-w-2xl w-full space-y-4 relative shadow-2xl overflow-y-auto max-h-[90vh]">
              <button onClick={() => setEditingPromo(null)} className="absolute top-4 right-4 text-gray-400 hover:text-white"><X className="w-5 h-5" /></button>
              <h3 className="font-extrabold text-xl border-b border-[#222] pb-3 flex items-center gap-2"><Edit3 className="w-5 h-5 text-[#00AEEF]" /> Edit Promo: {editingPromo.code}</h3>
              <form onSubmit={handleSaveEditPromo} className="space-y-4 pt-2">
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="block text-xs text-gray-400 mb-1">Code</label><input type="text" value={editingPromo.code} onChange={(e) => setEditingPromo({ ...editingPromo, code: e.target.value.toUpperCase() })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF] font-mono" /></div>
                  <div><label className="block text-xs text-gray-400 mb-1">Description</label><input type="text" value={editingPromo.description || ''} onChange={(e) => setEditingPromo({ ...editingPromo, description: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" /></div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">Offer Type</label>
                    <select value={editingPromo.discount_type} onChange={(e) => setEditingPromo({ ...editingPromo, discount_type: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]">
                      <option value="percentage">Percentage (%)</option><option value="fixed">Fixed (\$)</option><option value="b1g1_free">Buy 1 Get 1 FREE</option><option value="bogo_50">Buy 1 Get 1 50%</option><option value="b2g1_free">Buy 2 Get 1 FREE</option><option value="b1g1_fixed">Buy 1, Get 2nd for $X</option>
                    </select>
                  </div>
                  <div><label className="block text-xs text-gray-400 mb-1">{editingPromo.discount_type === 'b1g1_fixed' ? 'Price of 2nd Item ($)' : 'Value'}</label><input type="number" min="0" step="0.01" value={editingPromo.discount_value} onChange={(e) => setEditingPromo({ ...editingPromo, discount_value: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" /></div>
                  <div><label className="block text-xs text-gray-400 mb-1">Max Discount (\$)</label><input type="number" min="0" value={editingPromo.max_discount_amount || ''} onChange={(e) => setEditingPromo({ ...editingPromo, max_discount_amount: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" /></div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="block text-xs text-gray-400 mb-1">Min Order Amount (\$)</label><input type="number" min="0" value={editingPromo.min_order_amount || 0} onChange={(e) => setEditingPromo({ ...editingPromo, min_order_amount: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" /></div>
                  <div><label className="block text-xs text-gray-400 mb-1">Usage Limit</label><input type="number" min="1" value={editingPromo.usage_limit || ''} onChange={(e) => setEditingPromo({ ...editingPromo, usage_limit: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#00AEEF]" /></div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div><label className="block text-xs text-gray-400 mb-1">Start Date</label><input type="datetime-local" value={editingPromo.start_date ? new Date(editingPromo.start_date).toISOString().slice(0, 16) : ''} onChange={(e) => setEditingPromo({ ...editingPromo, start_date: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-xs focus:border-[#00AEEF] [color-scheme:dark]" /></div>
                  <div><label className="block text-xs text-gray-400 mb-1">Expiration Date</label><input type="datetime-local" value={editingPromo.expiration_date ? new Date(editingPromo.expiration_date).toISOString().slice(0, 16) : ''} onChange={(e) => setEditingPromo({ ...editingPromo, expiration_date: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-xs focus:border-[#00AEEF] [color-scheme:dark]" /></div>
                </div>
                <div className="flex gap-3 pt-4 border-t border-[#222]">
                  <button type="button" onClick={() => setEditingPromo(null)} className="flex-1 bg-[#1a1a1a] text-gray-300 py-3 rounded-xl border border-[#333]">Cancel</button>
                  <button type="submit" className="flex-1 bg-[#00AEEF] text-white py-3 rounded-xl font-extrabold">Save Promo Code</button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* --- نوافذ منبثقة للمنتجات --- */}
        {editingProduct && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
            <div className="bg-[#121212] border border-[#222] rounded-2xl p-6 max-w-lg w-full space-y-4 relative shadow-2xl">
              <button onClick={() => setEditingProduct(null)} className="absolute top-4 right-4 text-gray-400 hover:text-white"><X className="w-5 h-5" /></button>
              <h3 className="font-extrabold text-xl border-b border-[#222] pb-3">Edit Base Product</h3>
              <div className="space-y-3">
                <input type="text" value={editingProduct.title || ''} onChange={(e) => setEditingProduct({ ...editingProduct, title: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm" />
                <div className="grid grid-cols-2 gap-4">
                  <input type="number" step="0.01" value={editingProduct.price || ''} onChange={(e) => setEditingProduct({ ...editingProduct, price: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm" />
                  <input type="number" value={editingProduct.loyalty_points_earned || 20} onChange={(e) => setEditingProduct({ ...editingProduct, loyalty_points_earned: Number(e.target.value) })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <select value={editingProduct.category || 'Kits'} onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm">
                    {STORE_CATEGORIES.map(cat => <option key={cat} value={cat}>{cat}</option>)}
                    {editingProduct.category && !STORE_CATEGORIES.includes(editingProduct.category) && (
                      <option value={editingProduct.category}>{editingProduct.category}</option>
                    )}
                  </select>
                  <select value={editingProduct.league || 'Premier League'} onChange={(e) => setEditingProduct({ ...editingProduct, league: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm">
                    <option value="Premier League">Premier League</option><option value="La Liga">La Liga</option><option value="Serie A">Serie A</option><option value="Bundesliga">Bundesliga</option><option value="Ligue 1">Ligue 1</option><option value="Other / National">Other / National</option>
                  </select>
                </div>
                <input type="url" value={editingProduct.imageUrl || ''} onChange={(e) => setEditingProduct({ ...editingProduct, imageUrl: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm" />

                <div className="flex items-center justify-between bg-[#1a1a1a] p-3 rounded-lg border border-[#333]">
                  <span className="text-sm font-bold text-gray-300">Website Visibility</span>
                  <button type="button" onClick={() => setEditingProduct({ ...editingProduct, in_stock: !editingProduct.in_stock })} className={`relative w-12 h-6 rounded-full transition-colors duration-300 ${editingProduct.in_stock !== false ? 'bg-[#00AEEF]' : 'bg-[#444]'}`}>
                    <div className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full transition-transform duration-300 ${editingProduct.in_stock !== false ? 'translate-x-6' : ''}`}></div>
                  </button>
                </div>
              </div>
              <div className="flex gap-3 pt-3 border-t border-[#222]">
                <button type="button" onClick={() => setEditingProduct(null)} className="flex-1 bg-[#1a1a1a] text-gray-300 py-3 rounded-xl border border-[#333]">Cancel</button>
                <button type="button" onClick={handleSaveEditProduct} className="flex-1 bg-[#00AEEF] text-white py-3 rounded-xl font-extrabold">Save Changes</button>
              </div>
            </div>
          </div>
        )}

        {isWhatsAppModalOpen && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
            <div className="bg-[#121212] border border-[#25D366]/40 rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-[0_0_50px_rgba(37,211,102,0.1)]">
              <div className="flex justify-between items-center border-b border-[#222] pb-3">
                <h3 className="font-extrabold text-xl flex items-center gap-2 text-[#25D366]"><Smartphone className="w-6 h-6" /> Manual WhatsApp Order</h3>
                <button onClick={() => setIsWhatsAppModalOpen(false)} className="text-gray-400 hover:text-white"><X className="w-5 h-5" /></button>
              </div>
              <form onSubmit={handleCreateWhatsappOrder} className="space-y-4 pt-2">
                <div className="grid grid-cols-2 gap-4">
                  <input type="text" required placeholder="First Name" value={waOrder.first_name} onChange={e => setWaOrder({ ...waOrder, first_name: e.target.value })} className="bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#25D366] outline-none" />
                  <input type="text" required placeholder="Last Name" value={waOrder.last_name} onChange={e => setWaOrder({ ...waOrder, last_name: e.target.value })} className="bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#25D366] outline-none" />
                </div>
                <input type="tel" required placeholder="Phone Number" value={waOrder.phone} onChange={e => setWaOrder({ ...waOrder, phone: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#25D366] outline-none" />
                <input type="text" required placeholder="Full Address" value={waOrder.address} onChange={e => setWaOrder({ ...waOrder, address: e.target.value })} className="w-full bg-[#1a1a1a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#25D366] outline-none" />

                <div className="bg-[#161616] p-4 rounded-xl border border-[#222]">
                  <label className="block text-xs font-bold text-gray-400 mb-2">Select Product Variant & Size *</label>
                  <select required value={waOrder.variant_id} onChange={e => setWaOrder({ ...waOrder, variant_id: e.target.value })} className="w-full bg-[#0a0a0a] border border-[#333] rounded-lg p-3 text-white text-sm mb-3 focus:border-[#25D366] outline-none">
                    <option value="">-- Choose Product/Size --</option>
                    {variants.filter(v => v.stock_quantity > 0).map(v => (
                      <option key={v.id} value={v.id}>{v.products?.title} | Size: {v.size} | Stock: {v.stock_quantity} | \${v.products?.price}</option>
                    ))}
                  </select>
                  <label className="block text-xs font-bold text-gray-400 mb-2">Quantity</label>
                  <input type="number" min="1" required value={waOrder.qty} onChange={e => setWaOrder({ ...waOrder, qty: Number(e.target.value) })} className="w-full bg-[#0a0a0a] border border-[#333] rounded-lg p-3 text-white text-sm focus:border-[#25D366] outline-none" />
                </div>

                <button type="submit" className="w-full bg-[#25D366] hover:bg-[#20b858] text-white py-4 rounded-xl font-extrabold shadow-lg transition flex items-center justify-center gap-2">
                  Create Order & Deduct Stock
                </button>
              </form>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}