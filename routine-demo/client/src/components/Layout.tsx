import { Outlet } from 'react-router-dom';
import { RoutineProvider } from '../context/RoutineContext';

const Layout = () => {
  return (
    <RoutineProvider>
      <div className="relative w-full h-full overflow-hidden overscroll-none bg-black text-white">
        <Outlet />
      </div>
    </RoutineProvider>
  );
};

export default Layout;
