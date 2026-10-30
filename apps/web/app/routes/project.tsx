import { Navigate, useParams } from 'react-router';

/** Old links (emails, bookmarks) to /projects/<id> open that task in the dashboard workspace. */
export default function Project() {
  const { id = '' } = useParams();
  return <Navigate to={`/dashboard?task=${encodeURIComponent(id)}`} replace />;
}
