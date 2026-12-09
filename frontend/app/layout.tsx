import type { Metadata } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { BRAND, TAGLINE } from "@/lib/constants";
import { Providers } from "@/components/providers";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { AuthModal } from "@/components/layout/auth-modal";

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: `${BRAND} – ${TAGLINE}`,
  description:
    "Multi-agent AI campus Lost & Found platform that matches lost and found items using visual, text, OCR, location, and timing signals, then verifies ownership securely.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body
        className={`${fraunces.variable} ${plusJakarta.variable} min-h-screen antialiased bg-[var(--bg)] text-[var(--fg)]`}
      >
        <Providers>
          <Navbar />
          <main className="min-h-[calc(100vh-14rem)]">{children}</main>
          <Footer />
          <AuthModal />
        </Providers>
      </body>
    </html>
  );
}
