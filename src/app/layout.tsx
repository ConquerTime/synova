import type { Metadata } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import 'katex/dist/katex.min.css';
import './globals.css';
import { KbProvider } from '@/components/KbProvider';
import { AppShell } from '@/components/AppShell';
import { buildNavCollapsedBootstrapScript } from '@/lib/kb/nav-rail';

const navCollapsedBootstrapScript = buildNavCollapsedBootstrapScript();

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex-sans',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-mono',
});

export const metadata: Metadata = {
  title: 'Synova · 星脑 · 个人知识网络与复习系统',
  description:
    'Synova · 星脑：以 Markdown 为真相源的私有知识库伴学应用，提供语义图谱、全文检索、大纲盲讲、FSRS 间隔复习与 AI 抽测。',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-CN"
      className={`${ibmPlexSans.variable} ${ibmPlexMono.variable}`}
      suppressHydrationWarning
    >
      <body>
        {/* Parser-blocking: must set data-nav-collapsed before the AppShell rail is parsed. */}
        <script
          id="nav-rail-collapsed-bootstrap"
          dangerouslySetInnerHTML={{ __html: navCollapsedBootstrapScript }}
        />
        <KbProvider>
          <AppShell>{children}</AppShell>
        </KbProvider>
      </body>
    </html>
  );
}
