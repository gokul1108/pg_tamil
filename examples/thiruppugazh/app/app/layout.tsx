import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import './style.css';

const tamil = localFont({
  src: '../node_modules/@fontsource-variable/noto-sans-tamil/files/noto-sans-tamil-tamil-wght-normal.woff2',
  weight: '100 900', variable: '--tamil',
});
export const metadata = { title: 'Thiruppugazh search' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={tamil.variable}>
    <body>
      <header><a href="/"><span lang="ta">திருப்புகழ்</span> / Thiruppugazh</a></header>
      <main>{children}</main>
    </body>
  </html>;
}
