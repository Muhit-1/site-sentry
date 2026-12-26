import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'SiteSentry: hear it from us, not from your customers', template: '%s · SiteSentry' },
  description:
    'SiteSentry checks your websites and servers every minute, opens one incident when something breaks, alerts the right person once and suggests what to check first.',
};

export const viewport: Viewport = {
  themeColor: '#12322a',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
