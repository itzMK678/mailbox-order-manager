import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Mailbox Order Manager",
  description: "Order and track pre-warmed Google and Microsoft mailboxes",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
