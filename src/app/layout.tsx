import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { headers } from "next/headers";
import { Toaster } from "sonner";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Concordly — your agent buys and sells for you", template: "%s · Concordly" },
  description: "A marketplace where personal commerce agents find, negotiate and complete deals on physical goods — inside the limits you set.",
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={archivo.variable}>
      <body className="min-h-dvh font-sans">
        {children}
        <Toaster position="bottom-center" toastOptions={{ className: "!rounded-[12px] !border-line !font-sans !text-[14px]" }} />
      </body>
    </html>
  );
}
