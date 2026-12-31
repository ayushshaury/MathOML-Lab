import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { InteractiveBackground } from "@/components/ui/InteractiveBackground";
import { Analytics } from "@vercel/analytics/next";

const geistSans = { variable: "--font-geist-sans" };
const geistMono = { variable: "--font-geist-mono" };

/** Runs before the first paint, so a saved dark theme never flashes light first. Light is the default. */
const THEME_SCRIPT =
  'try{if(localStorage.getItem("theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}';

export const metadata: Metadata = {
  title: "MathOML — Mathematics, Data Analysis & Machine Learning",
  description:
    "Interactive math solvers, 2D and 3D graphing, automated exploratory data analysis, and machine learning workspaces.",
  keywords: [
    "math solver",
    "eda",
    "exploratory data analysis",
    "3d graphing",
    "calculus",
    "matrix algebra",
    "machine learning",
    "ocr",
  ],
  icons: {
    icon: [
      { url: "/logo.svg", type: "image/svg+xml" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/logo.svg",
    apple: "/logo.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased bg-page text-foreground min-h-screen`}>
        <InteractiveBackground />
        <div className="relative z-10 flex min-h-screen flex-col">
          {children}
        </div>
        <Toaster />
        <Analytics />
      </body>
    </html>
  );
}
