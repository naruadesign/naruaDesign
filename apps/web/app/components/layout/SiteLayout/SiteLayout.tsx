import { Outlet } from 'react-router';
import { ClientLogger } from '~/components/layout/ClientLogger/ClientLogger';
import { Footer } from '~/components/layout/Footer/Footer';
import { Header } from '~/components/layout/Header/Header';
import { PageviewTracker } from '~/components/layout/PageviewTracker/PageviewTracker';

/** Shell for all public pages: header, page content, footer. */
export default function SiteLayout() {
  return (
    <>
      <ClientLogger />
      <PageviewTracker />
      <Header />
      <main>
        <Outlet />
      </main>
      <Footer />
    </>
  );
}
