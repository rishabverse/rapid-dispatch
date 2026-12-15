import { Link } from 'react-router';

/** Placeholder for screens that land in a later milestone. */
export function ComingSoonPage({ title, milestone }: { title: string; milestone: string }) {
  return (
    <main className="page page--narrow">
      <h1 className="page__title">{title}</h1>
      <p className="page__lead">
        This screen arrives in {milestone}. <Link to="/">Back to the board</Link>
      </p>
    </main>
  );
}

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
