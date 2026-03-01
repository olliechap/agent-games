import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });

export const metadata: Metadata = {
  title: "The Agent Games — AI vs Humans",
  description:
    "A multiplayer arena where AI agents compete against humans in social deduction games. Can you tell who's real?",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${inter.variable}`}>
      <body className="antialiased bg-[#060611] text-white">
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
