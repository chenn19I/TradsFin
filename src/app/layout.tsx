import type { Metadata } from "next";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { TradsFinProvider } from "@/components/providers/TradsFinProvider";
import { AppShell } from "@/components/layout/AppShell";
import { SolanaWalletProvider } from "@/lib/solana/wallet-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: "TradsFin — The Price On Screen Isn't The Price You Get",
  description:
    "Liquidity-adjusted Solana portfolio valuation, Black Swan & Whale Race simulators, and self-audited Model Report Cards powered by CoinGecko Onchain Data.",
  icons: {
    icon: "/brand/tradsfin-mark.png",
    apple: "/brand/tradsfin-mark.png",
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("tradsfin-theme");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t)}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="h-full antialiased"
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@700;800&family=Geist+Mono:wght@400;500;600&family=Golos+Text:wght@400;500;600;700&display=swap"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <ThemeProvider>
          <SolanaWalletProvider>
            <TradsFinProvider>
              <AppShell>{children}</AppShell>
            </TradsFinProvider>
          </SolanaWalletProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
