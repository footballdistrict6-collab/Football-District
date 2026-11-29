import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Suspense } from "react"; // 🚀 تمت إضافة هذا السطر
import Script from "next/script";

// استدعاء المكونات الأساسية التي تظهر في جميع الصفحات
import Navbar from "@/components/Navbar";
import PromoPopup from "@/components/PromoPopup";
import { MetaPageViewTracker } from "@/components/Analytics";
import { FB_PIXEL_ID, GA_MEASUREMENT_ID } from "@/lib/analytics";

// إعداد الخط الأساسي للموقع
const inter = Inter({ subsets: ["latin"] });

// معلومات الـ SEO
export const metadata: Metadata = {
  title: "FOOTBALL DISTRICT | Premium Kits & Boots",
  description: "Lebanon's premier destination for football kits, professional boots, and premium equipment. Fast delivery and COD available.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        {/* Meta Pixel base code: init only. PageView is sent by <MetaPageViewTracker />
            with a shared event_id so the Pixel and CAPI copies are deduplicated. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              !function(f,b,e,v,n,t,s)
              {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
              n.callMethod.apply(n,arguments):n.queue.push(arguments)};
              if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
              n.queue=[];t=b.createElement(e);t.async=!0;
              t.src=v;s=b.getElementsByTagName(e)[0];
              s.parentNode.insertBefore(t,s)}(window, document,'script',
              'https://connect.facebook.net/en_US/fbevents.js');
              fbq('init', '${FB_PIXEL_ID}');
            `,
          }}
        />
        <noscript>
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            src={`https://www.facebook.com/tr?id=${FB_PIXEL_ID}&ev=PageView&noscript=1`}
            alt=""
          />
        </noscript>

        {/* Google Analytics 4: inline stub so gtag() calls queue before gtag.js loads.
            send_page_view stays on; SPA page views come from GA4 Enhanced Measurement. */}
        {GA_MEASUREMENT_ID && (
          <script
            dangerouslySetInnerHTML={{
              __html: `
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${GA_MEASUREMENT_ID}');
              `,
            }}
          />
        )}
      </head>
      <body className={`${inter.className} bg-[#0a0a0a] text-white antialiased flex flex-col min-h-screen`}>
        
        {/* متابعة تغيير الصفحات (SPA Navigation) للبيكسل */}
        <Suspense fallback={null}>
          <MetaPageViewTracker />
        </Suspense>
        {GA_MEASUREMENT_ID && (
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
            strategy="afterInteractive"
          />
        )}
        
        {/* شريط التنقل العلوي */}
        <Navbar />
        
        {/* نافذة العروض المنبثقة الذكية */}
        <Suspense fallback={null}>
          <PromoPopup />
        </Suspense>
        
        {/* محتوى الصفحات المتغير */}
        <main className="flex-grow">
          {children}
        </main>
        
        {/* تذييل بسيط (Footer) */}
        <footer className="border-t border-[#1f1f1f] py-8 text-center text-xs text-gray-500 bg-[#0a0a0a]">
          <p>FOOTBALL DISTRICT &copy; {new Date().getFullYear()} — All Rights Reserved.</p>
          <p className="mt-1 text-[10px]">Fast Delivery Across Lebanon &bull; Cash on Delivery</p>
        </footer>

      </body>
    </html>
  );
}