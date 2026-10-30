import { type RouteConfig, index, layout, route } from '@react-router/dev/routes';

/**
 * Every URL in the app is listed here.
 * Public pages must ALSO be added to `prerender` in react-router.config.ts.
 */
export default [
  layout('components/layout/SiteLayout/SiteLayout.tsx', [
    // Public, pre-rendered pages
    index('routes/home.tsx'),
    route('about', 'routes/about.tsx'),
    route('pricing', 'routes/pricing.tsx'),
    route('contact', 'routes/contact.tsx'),
    route('terms', 'routes/terms.tsx'),
    route('privacy', 'routes/privacy.tsx'),

    // Only for signed-out visitors
    layout('components/auth/GuestOnly/GuestOnly.tsx', [
      route('login', 'routes/login.tsx'),
      route('register', 'routes/register.tsx'),
      route('forgot-password', 'routes/forgot-password.tsx'),
    ]),

    // Links from emails (work signed in or out)
    route('verify-email', 'routes/verify-email.tsx'),
    route('reset-password', 'routes/reset-password.tsx'),
    route('confirm-email-change', 'routes/confirm-email-change.tsx'),

    // Signed-in users only
    layout('components/auth/RequireAuth/RequireAuth.tsx', [
      route('dashboard', 'routes/dashboard.tsx'),
      route('account', 'routes/account.tsx'),
      route('plans', 'routes/plans.tsx'),
      route('subscribe', 'routes/subscribe.tsx'),
      route('billing/success', 'routes/billing-success.tsx'),
      route('projects/new', 'routes/project-new.tsx'),
      route('projects/:id', 'routes/project.tsx'),
    ]),

    // Admin panel: admins with two-factor sign-in only
    layout('components/auth/RequireAdmin/RequireAdmin.tsx', [
      route('admin/setup-2fa', 'routes/admin/setup-2fa.tsx'),
      layout('components/admin/AdminLayout/AdminLayout.tsx', [
        route('admin', 'routes/admin/overview.tsx'),
        route('admin/users', 'routes/admin/users.tsx'),
        route('admin/users/:id', 'routes/admin/user.tsx'),
        route('admin/tasks', 'routes/admin/tasks.tsx'),
        route('admin/tasks/:id', 'routes/admin/task.tsx'),
        route('admin/messages', 'routes/admin/messages.tsx'),
        route('admin/analytics', 'routes/admin/analytics.tsx'),
        route('admin/audit', 'routes/admin/audit.tsx'),
        route('admin/team', 'routes/admin/team.tsx'),
      ]),
    ]),

    route('*', 'routes/not-found.tsx'),
  ]),
] satisfies RouteConfig;
