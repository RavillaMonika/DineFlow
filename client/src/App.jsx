import { useCallback, useEffect, useState } from 'react';
import RoleHub from './pages/RoleHub.jsx';
import CustomerApp from './pages/customer/CustomerApp.jsx';
import KitchenApp from './pages/kitchen/KitchenApp.jsx';
import AdminApp from './pages/admin/AdminApp.jsx';
import Toast from './components/Toast.jsx';

// Strictly THREE dashboards: Customer, Kitchen, Admin (+ Main Demo Home Page)
const VALID_ROLES = new Set(['hub', 'customer', 'kitchen', 'admin']);

function readRouteFromUrl() {
  const url = new URL(window.location.href);
  const pathSegment = url.pathname.replace(/^\/+/, '').split('/')[0]?.toLowerCase() || '';
  const queryRole = (url.searchParams.get('role') || '').toLowerCase();
  const rawTable = Number(url.searchParams.get('table'));
  const tableNumber = Number.isInteger(rawTable) && rawTable >= 1 ? rawTable : null;
  const tableToken = (url.searchParams.get('t') || '').trim();
  const demoFlag = url.searchParams.get('demo') === '1' || url.searchParams.get('mode') === 'demo';

  // Table QR scans (e.g. /?role=customer&table=3&t=...) open Customer Dashboard directly
  // without Demo Mode or any navigation back to Kitchen/Admin.
  let role = VALID_ROLES.has(queryRole)
    ? queryRole
    : VALID_ROLES.has(pathSegment)
    ? pathSegment
    : tableNumber
    ? 'customer'
    : 'hub';

  const isDemo = role === 'hub' ? true : demoFlag;
  if (role === 'customer' && tableNumber && !demoFlag) {
    return { role: 'customer', tableNumber, tableToken, isDemo: false };
  }

  return { role, tableNumber, tableToken: role === 'customer' ? tableToken : '', isDemo };
}

export default function App() {
  const [route, setRoute] = useState(() => readRouteFromUrl());
  const [toast, setToast] = useState(null);

  const handleNotify = useCallback((message, type = 'success') => {
    setToast({ message, type, id: `${Date.now()}-${Math.random()}` });
  }, []);

  const navigateToRole = useCallback(
    (nextRole, tableNumber = null, preserveDemo = false, tableToken = '') => {
      const safeRole = VALID_ROLES.has(nextRole) ? nextRole : 'hub';
      const url = new URL(window.location.href);
      url.pathname = safeRole === 'hub' ? '/' : `/${safeRole}`;
      url.searchParams.delete('role');
      url.searchParams.delete('mode');

      if (safeRole === 'hub') {
        url.searchParams.delete('table');
        url.searchParams.delete('t');
        url.searchParams.delete('demo');
      } else if (preserveDemo) {
        url.searchParams.set('demo', '1');
      } else {
        url.searchParams.delete('demo');
      }

      if (safeRole === 'customer' && tableNumber) {
        url.searchParams.set('table', String(tableNumber));
        if (tableToken) {
          url.searchParams.set('t', tableToken);
        } else {
          url.searchParams.delete('t');
        }
      } else if (safeRole !== 'customer') {
        url.searchParams.delete('table');
        url.searchParams.delete('t');
      }

      window.history.pushState({}, '', url.toString());
      setRoute({
        role: safeRole,
        tableNumber: safeRole === 'customer' ? tableNumber : null,
        tableToken: safeRole === 'customer' ? tableToken : '',
        isDemo: safeRole === 'hub' ? true : preserveDemo,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  useEffect(() => {
    const onPopState = () => setRoute(readRouteFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return (
    <>
      {route.role === 'hub' && (
        <RoleHub onSelectRole={(nextRole) => navigateToRole(nextRole, null, true)} />
      )}
      {route.role === 'customer' && (
        <CustomerApp
          initialTableNumber={route.tableNumber}
          initialTableToken={route.tableToken}
          onBackToHome={route.isDemo ? () => navigateToRole('hub') : null}
          onNotify={handleNotify}
        />
      )}
      {route.role === 'kitchen' && (
        <KitchenApp
          onBack={() => navigateToRole('hub')}
          onNotify={handleNotify}
        />
      )}
      {route.role === 'admin' && (
        <AdminApp
          onBack={() => navigateToRole('hub')}
          onOpenCustomerTable={(tbl, tok = '') => navigateToRole('customer', tbl, false, tok)}
          onNotify={handleNotify}
        />
      )}

      <Toast toast={toast} onClose={() => setToast(null)} />
    </>
  );
}
