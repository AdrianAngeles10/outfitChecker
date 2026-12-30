import type { Metadata } from "next";
import "@fontsource-variable/familjen-grotesk";
import "./globals.css";

export const metadata: Metadata = {
  title: "Outfit Checker",
  description: "Paste links to clothes from different stores and see them together before you buy.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
