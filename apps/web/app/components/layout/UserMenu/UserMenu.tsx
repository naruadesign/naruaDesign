import { isAdminRole, type PublicUser } from '@narua/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useAuth } from '~/lib/auth';
import styles from './UserMenu.module.css';

/** Account links for the signed-in user. Admins get the admin panel, clients their subscription. */
export function userMenuLinks(user: PublicUser): { href: string; label: string }[] {
  return [
    { href: '/account', label: 'Account settings' },
    isAdminRole(user.role)
      ? { href: '/admin', label: 'Admin panel' }
      : { href: '/account#subscription', label: 'Subscription' },
  ];
}

/** Header avatar (the first letter of the email) that opens the account menu. Desktop. */
export function UserMenu({ className = '' }: { className?: string }) {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  // The menu is open for one page only: navigating elsewhere closes it without an effect.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Close on a click elsewhere and on Escape (focus goes back to the button).
  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpenAt(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenAt(null);
        button.current?.focus();
      }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div ref={root} className={`${styles.root} ${className}`}>
      <button
        ref={button}
        type="button"
        className={styles.avatar}
        aria-label="User menu"
        aria-expanded={open}
        aria-controls="user-menu-panel"
        onClick={() => setOpenAt(open ? null : pathname)}
      >
        <span aria-hidden="true">{user.email.charAt(0).toUpperCase()}</span>
        <svg className={styles.caret} viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2 4.5 6 8.5l4-4" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </button>

      {open && (
        <div id="user-menu-panel" className={styles.panel}>
          <p className={styles.signedIn}>
            Signed in as <strong title={user.email}>{user.email}</strong>
          </p>
          {userMenuLinks(user).map((link) => (
            <Link key={link.href} to={link.href} className={styles.item}>
              {link.label}
            </Link>
          ))}
          <button type="button" className={styles.item} onClick={() => void logout()}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

/** The same account items as a plain list, for the mobile menu. */
export function UserMenuList({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  if (!user) return null;
  return (
    <div className={styles.list}>
      <p className={styles.signedIn}>
        Signed in as <strong title={user.email}>{user.email}</strong>
      </p>
      {userMenuLinks(user).map((link) => (
        <Link key={link.href} to={link.href} className={styles.item} onClick={onNavigate}>
          {link.label}
        </Link>
      ))}
      <button type="button" className={styles.item} onClick={() => void logout()}>
        Log out
      </button>
    </div>
  );
}
