import { createBrowserRouter } from 'react-router';
import { Layout } from './Layout';
import { ComingSoonPage, NotFoundPage } from './pages';

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <ComingSoonPage title="Board" milestone="the next commit" /> },
      { path: '/ambulances', element: <ComingSoonPage title="Ambulances" milestone="M8" /> },
      { path: '/summary', element: <ComingSoonPage title="Daily summary" milestone="M8" /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
