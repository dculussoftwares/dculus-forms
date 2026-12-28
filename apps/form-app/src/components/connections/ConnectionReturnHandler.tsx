import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { strayReturnPath } from '../../lib/connectionReturn';

/** Takes a failed connect that landed on the home page back to where the user left. */
export const ConnectionReturnHandler = () => {
  const navigate = useNavigate();
  useEffect(() => {
    const path = strayReturnPath();
    if (path) void navigate(path, { replace: true });
  }, [navigate]);
  return null;
};
