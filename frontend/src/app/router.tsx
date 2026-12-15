import { createBrowserRouter } from 'react-router';
import { BoardPage } from '../features/board/BoardPage';
import { LiveIndicator } from '../features/board/LiveIndicator';
import { BookingDetailPage } from '../features/bookings/BookingDetailPage';
import { AmbulancesPage } from '../features/fleet/AmbulancesPage';
import { Layout } from './Layout';
import { ComingSoonPage, NotFoundPage } from './pages';

export const router = createBrowserRouter([
  {
    element: <Layout status={<LiveIndicator />} />,
    children: [
      { path: '/', element: <BoardPage /> },
      { path: '/bookings/:id', element: <BookingDetailPage /> },
      { path: '/ambulances', element: <AmbulancesPage /> },
      { path: '/summary', element: <ComingSoonPage title="Daily summary" milestone="M8" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
