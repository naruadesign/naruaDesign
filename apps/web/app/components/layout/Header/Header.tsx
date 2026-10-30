import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { ThemeToggle } from '~/components/layout/ThemeToggle/ThemeToggle';
import { UserMenu, UserMenuList } from '~/components/layout/UserMenu/UserMenu';
import { ButtonLink } from '~/components/ui/Button/Button';
import { Container } from '~/components/ui/Container/Container';
import { Icon } from '~/components/ui/Icon/Icon';
import { navLinks } from '~/content/navigation';
import { site } from '~/content/site';
import { homeFor } from '~/components/auth/homeFor';
import { useAuth } from '~/lib/auth';
import styles from './Header.module.css';

/** Highlights the nav link of the home-page section currently in view. */
function useActiveSection(enabled: boolean) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const sections = document.querySelectorAll<HTMLElement>('section[id]');
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActive(entry.target.id);
        }
      },
      { rootMargin: '-40% 0px -55% 0px' },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [enabled]);

  return enabled ? active : null;
}

export function Header() {
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const activeSection = useActiveSection(pathname === '/');
  const { status, user } = useAuth();
  const account =
    status === 'authenticated'
      ? { href: homeFor(user), label: homeFor(user) === '/admin' ? 'Admin' : 'Dashboard' }
      : { href: '/login', label: 'Login' };

  const linkClass = (href: string) =>
    `${styles.link} ${activeSection && href === `/#${activeSection}` ? styles.active : ''}`;

  return (
    <header className={styles.header}>
      <Container>
        <div className={styles.bar}>
          <Link to="/" className={styles.logo}>
            <img src={site.logo} alt={site.name} />
          </Link>

          <nav className={styles.desktopNav} aria-label="Main">
            {navLinks.map((link) => (
              <Link key={link.href} to={link.href} className={linkClass(link.href)}>
                {link.label}
              </Link>
            ))}
          </nav>

          <div className={styles.actions}>
            <ThemeToggle />
            <ButtonLink href={account.href} size="sm" className={styles.loginDesktop}>
              {account.label}
            </ButtonLink>
            {status === 'authenticated' && <UserMenu className={styles.userDesktop} />}
            <button
              type="button"
              className={styles.menuButton}
              aria-label="Toggle menu"
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <Icon name={menuOpen ? 'close' : 'menu'} />
            </button>
          </div>
        </div>
      </Container>

      {menuOpen && (
        <div id="mobile-menu" className={styles.mobileMenu}>
          <Container>
            <nav className={styles.mobileNav} aria-label="Mobile">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  to={link.href}
                  className={linkClass(link.href)}
                  onClick={() => setMenuOpen(false)}
                >
                  {link.label}
                </Link>
              ))}
              <ButtonLink href={account.href} size="sm" className={styles.loginMobile}>
                {account.label}
              </ButtonLink>
              {status === 'authenticated' && <UserMenuList onNavigate={() => setMenuOpen(false)} />}
            </nav>
          </Container>
        </div>
      )}
    </header>
  );
}
