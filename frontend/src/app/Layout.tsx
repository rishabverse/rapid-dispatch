import type { ReactNode } from 'react';
import { Link, NavLink, Outlet } from 'react-router';

function NavItem({ to, children, soon }: { to: string; children: ReactNode; soon?: boolean }) {
  return (
    <NavLink to={to} end className="nav__link">
      {children}
      {soon && <span className="nav__soon">soon</span>}
    </NavLink>
  );
}

/** Top bar shared by every page; pages render into <Outlet />. */
export function Layout({ status }: { status?: ReactNode }) {
  return (
    <>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="RapidDispatch home">
          <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
            <rect width="30" height="30" rx="8" fill="#D92D20" />
            <path d="M15 8v14M8 15h14" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
          <span className="brand__name">RapidDispatch</span>
          <span className="brand__city">Hyderabad</span>
        </Link>
        <nav className="nav" aria-label="Main">
          <NavItem to="/">Board</NavItem>
          <NavItem to="/ambulances" soon>
            Ambulances
          </NavItem>
          <NavItem to="/summary" soon>
            Daily summary
          </NavItem>
        </nav>
        <div className="topbar__spacer" />
        {status}
        <Link to="/?new=1" className="btn btn--primary">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
          </svg>
          New booking
        </Link>
      </header>
      <Outlet />
    </>
  );
}
