import { Closing } from '@/components/landing/closing';
import { Demo } from '@/components/landing/demo';
import { Hero } from '@/components/landing/hero';
import { SiteFooter } from '@/components/landing/site-footer';
import { SiteHeader } from '@/components/landing/site-header';
import { Steps } from '@/components/landing/steps';
import { TraceBand } from '@/components/landing/trace-band';

export default function Home() {
  return (
    <div id="top">
      <SiteHeader />
      <main>
        <Hero />
        <TraceBand />
        <Demo />
        <Steps />
        <Closing />
      </main>
      <SiteFooter />
    </div>
  );
}
