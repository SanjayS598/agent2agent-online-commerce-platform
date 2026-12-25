import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import { headers } from "next/headers";
import { Toaster } from "sonner";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Amidly, a marketplace run by AI", template: "%s | Amidly" },
  description: "Tell your agent what you want to buy or sell. Your agent negotiates with the other person's agent, so people never have to message each other.",
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={archivo.variable}>
      <body className="min-h-dvh font-sans">
        {children}
        <Toaster position="bottom-center" toastOptions={{ className: "!rounded-[12px] !border-0 !bg-ink !font-sans !text-[14.5px] !font-semibold !text-white", descriptionClassName: "!text-white/70 !font-medium" }} />
      </body>
    </html>
  );
}
