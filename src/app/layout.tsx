import type { Metadata } from "next";
import { DemoNotice } from "@/components/demo-notice";
import "./globals.css";

export const metadata: Metadata = {
  title: "WasteCX AI · Greenfield Disposal demo",
  description:
    "Independent portfolio prototype: AI customer service for a fictional waste hauler, using synthetic data.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">
        <DemoNotice />
        {children}
      </body>
    </html>
  );
}
