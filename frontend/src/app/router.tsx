import { createBrowserRouter } from 'react-router';
import { BoardPage } from '../features/board/BoardPage';
import { LiveIndicator } from '../features/board/LiveIndicator';
import { Layout } from './Layout';
import { ComingSoonPage, NotFoundPage } from './pages';

export const router = createBrowserRouter([
  {
    element: <Layout status={<LiveIndicator />} />,
    children: [
      { path: '/', element: <BoardPage /> },
      { path: '/ambulances', element: <ComingSoonPage title="Ambulances" milestone="M8" /> },
      { path: '/summary', element: <ComingSoonPage title="Daily summary" milestone="M8" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
