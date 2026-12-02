import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Smart Blind Stick — Monitoring IoT ESP32",
  description:
    "Sistem monitoring real-time Smart Blind Stick berbasis ESP32, sensor ultrasonik HC-SR04, dan buzzer untuk keluarga serta pendamping.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-[#f4f7fb] text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
