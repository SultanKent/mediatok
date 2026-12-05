import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MEDIATOK — твоя сторона интернета",
  description: "TikTok, Reels и YouTube в одной ленте.",
  icons: {
    icon: "/assets/favicon.svg",
    shortcut: "/assets/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body className="antialiased">{children}</body>
    </html>
  );
}
