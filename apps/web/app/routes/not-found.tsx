import { data } from 'react-router';

/** Any unknown URL lands here and renders the root ErrorBoundary as a 404. */
export function clientLoader() {
  throw data(null, { status: 404 });
}

export default function NotFound() {
  return null;
}
