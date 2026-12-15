import { createBrowserRouter } from 'react-router';
import { BoardPage } from '../features/board/BoardPage';
import { LiveIndicator } from '../features/board/LiveIndicator';
import { BookingDetailPage } from '../features/bookings/BookingDetailPage';
import { AmbulancesPage } from '../features/fleet/AmbulancesPage';
import { SummaryPage } from '../features/summary/SummaryPage';
import { Layout } from './Layout';
import { NotFoundPage } from './pages';

export const router = createBrowserRouter([
  {
    element: <Layout status={<LiveIndicator />} />,
    children: [
      { path: '/', element: <BoardPage /> },
      { path: '/bookings/:id', element: <BookingDetailPage /> },
      { path: '/ambulances', element: <AmbulancesPage /> },
      { path: '/summary', element: <SummaryPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
