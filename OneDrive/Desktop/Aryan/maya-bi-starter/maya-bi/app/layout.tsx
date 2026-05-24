import type { Metadata } from 'next';
import { Heebo, Inter, Manrope } from 'next/font/google';

import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
});

const heebo = Heebo({
  subsets: ['hebrew', 'latin'],
  variable: '--font-heebo',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Maya · BI Analyst',
  description:
    'A working demo of Maya, a Microsoft Teams BI analyst for sales, inventory, and procurement — bilingual Hebrew + English.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${manrope.variable} ${heebo.variable}`}
    >
      <body className="bg-[#F5F5F7] text-ink-900">{children}</body>
    </html>
  );
}
