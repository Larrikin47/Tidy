import { Outlet, useMatch } from 'react-router-dom';
import { Sidebar } from './Sidebar';

/**
 * Two-pane master/detail frame. On phones the same DOM becomes a single pane:
 * the list index is shown at "/" and a list fills the screen at "/lists/:id".
 */
export function AppLayout() {
  const activeListMatch = useMatch('/lists/:listId');

  return (
    <div className="app-page">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <div className={`app-frame${activeListMatch ? ' is-detail-open' : ''}`}>
        <Sidebar />
        <main className="detail" id="main-content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
