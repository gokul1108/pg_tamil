import type { ReactNode } from 'react';

export const metadata = {
  title: 'Thiruppugazh search',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ta">
      <body>{children}</body>
    </html>
  );
}
