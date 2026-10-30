import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from 'react-router';
import type { Route } from './+types/root';
import { useEffect } from 'react';
import { logEvent } from '~/lib/clientLog';
import { Container } from '~/components/ui/Container/Container';
import { site } from '~/content/site';
import { AuthProvider } from '~/lib/auth';
import { themeInitScript } from '~/lib/theme';
import './styles/index.css';

export const links: Route.LinksFunction = () => [
  { rel: 'icon', href: site.icon, type: 'image/svg+xml' },
  { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
  { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
  {
    rel: 'stylesheet',
    href: 'https://fonts.googleapis.com/css2?family=Albert+Sans:wght@300;400;500;600;700&family=Parisienne&display=swap',
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Outlet />
    </AuthProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  useEffect(() => {
    logEvent({
      kind: 'error',
      file: 'root.tsx',
      action: `page crashed: ${error instanceof Error ? error.message : isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : 'unknown error'}`,
    });
  }, [error]);

  let title = 'Something went wrong';
  let details = 'An unexpected error occurred. Please try again.';
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      title = 'Page not found';
      details = "The page you're looking for doesn't exist.";
    }
  } else if (import.meta.env.DEV && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <Container size="md">
      <div style={{ paddingBlock: 'var(--space-20)' }}>
        <h1>{title}</h1>
        <p style={{ marginTop: 'var(--space-4)' }}>{details}</p>
        <p style={{ marginTop: 'var(--space-6)' }}>
          <a href="/" style={{ color: 'var(--color-primary)' }}>
            Go to the home page
          </a>
        </p>
        {stack && <pre style={{ marginTop: 'var(--space-6)', overflowX: 'auto' }}>{stack}</pre>}
      </div>
    </Container>
  );
}
