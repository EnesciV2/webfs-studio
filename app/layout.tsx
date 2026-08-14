import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${protocol}://${host}`;
  const title = "WebFS Studio · Web Arayüzünden ESP32 Firmware Paketine";
  const description = "HTML, CSS ve JavaScript dosyalarını C byte dizilerine dönüştürün; LED, motor, sensör ve özel API'ler için Arduino ESP32 firmware paketi üretin.";

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      images: [{ url: `${origin}/og-firmware.png`, width: 1731, height: 909, alt: "WebFS Studio — web arayüzünü ESP32 donanımına bağlayan firmware üreticisi" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [`${origin}/og-firmware.png`],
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
