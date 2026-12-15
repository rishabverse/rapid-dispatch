import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="page page--narrow">
      <h1 className="page__title">Page not found</h1>
      <p className="page__lead">
        <Link to="/">Back to the board</Link>
      </p>
    </main>
  );
}
