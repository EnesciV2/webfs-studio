import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${protocol}://${host}`;
  const title = "WebFS Studio · Çoklu Kart WebFS ve Kaynak Kod Üreticisi";
  const description = "Web varlıklarını gömülü C dizilerine dönüştürün; ESP32, Mega 2560, STM32 ve Generic HAL hedefleri için kaynak kod veya entegrasyon iskeleti oluşturun.";

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      images: [{ url: `${origin}/og-multiboard.png`, width: 1731, height: 909, alt: "WebFS Studio — bir web arayüzünden ESP32, Arduino, STM32 ve taşınabilir HAL hedeflerine uzanan WebFS kaynak akışı" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${origin}/og-multiboard.png`],
    },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
