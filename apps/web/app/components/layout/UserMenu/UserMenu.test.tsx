import type { PublicUser } from '@narua/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserMenu, UserMenuList, userMenuLinks } from './UserMenu';

const logout = vi.fn();
afterEach(() => {
  cleanup();
  logout.mockClear();
});
let current: Partial<PublicUser> | null = null;

vi.mock('~/lib/auth', () => ({
  useAuth: () => ({ user: current, logout }),
}));

const client = { email: 'getme@gmail.com', role: 'client' } as PublicUser;
const admin = { email: 'boss@naruadesign.com', role: 'owner' } as PublicUser;

function renderMenu(user: PublicUser | null, ui = <UserMenu />) {
  current = user;
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('userMenuLinks', () => {
  it('gives clients Subscription and admins the Admin panel', () => {
    expect(userMenuLinks(client).map((l) => l.label)).toEqual(['Account settings', 'Subscription']);
    expect(userMenuLinks(admin).map((l) => l.label)).toEqual(['Account settings', 'Admin panel']);
  });
});

describe('UserMenu', () => {
  it('shows an avatar with the first letter and nothing for signed-out visitors', () => {
    const { unmount } = renderMenu(client);
    expect(screen.getByRole('button', { name: 'User menu' })).toHaveTextContent('G');
    unmount();
    renderMenu(null);
    expect(screen.queryByRole('button', { name: 'User menu' })).toBeNull();
  });

  it('opens with the email, links and Log out, and closes on Escape', () => {
    renderMenu(client);
    const button = screen.getByRole('button', { name: 'User menu' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('getme@gmail.com')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Account settings' })).toHaveAttribute(
      'href',
      '/account',
    );
    expect(screen.getByRole('link', { name: 'Subscription' })).toHaveAttribute(
      'href',
      '/account#subscription',
    );
    expect(screen.queryByRole('link', { name: 'Admin panel' })).toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Account settings' })).toBeNull();
  });

  it('closes on a click elsewhere and logs out from the menu', () => {
    renderMenu(admin);
    fireEvent.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.getByRole('link', { name: 'Admin panel' })).toHaveAttribute('href', '/admin');

    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(logout).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('link', { name: 'Admin panel' })).toBeNull();
  });
});

describe('UserMenuList (mobile)', () => {
  it('lists the same items inline', () => {
    renderMenu(client, <UserMenuList />);
    expect(screen.getByText('getme@gmail.com')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Account settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument();
  });
});
