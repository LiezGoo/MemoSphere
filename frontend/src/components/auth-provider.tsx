'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, authService } from '@/services/api';
import FloatingAssistant from '@/components/floating-assistant';
import MiniPlayer from '@/components/mini-player';
import { PageLoadingState } from '@/components/loading-states';

export type AuthUser = { id: string; fullName: string; email: string; accountStatus: string; createdAt: string };
type AuthContextValue = { user: AuthUser | null; isLoading: boolean };
const AuthContext = createContext<AuthContextValue>({ user: null, isLoading: true });

export default function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const mounted = useRef(false);

  const loadSession = useCallback(async () => {
    setIsLoading(true);
    setSessionError('');
    try {
      const result = await authService.me();
      if (mounted.current) setUser(result.data.user);
    } catch (error) {
      if (!mounted.current) return;
      setUser(null);
      if (error instanceof ApiError && error.status === 401) {
        window.location.replace('/login');
        return;
      }
      console.error('Session verification failed:', error);
      setSessionError(error instanceof ApiError ? error.message : 'Unable to verify your secure session.');
    } finally {
      if (mounted.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void loadSession();
    return () => { mounted.current = false; };
  }, [loadSession]);

  if (isLoading) return <PageLoadingState message="Preparing your secure session..." variant="full" />;
  if (!user) return <div className="session-error page-loading-state page-loading-full" role="alert"><div><h1>Your session is unavailable</h1><p>{sessionError || 'Please sign in again to continue.'}</p><button className="button button-secondary" type="button" onClick={() => void loadSession()}>Retry</button></div></div>;
  return <AuthContext.Provider value={{ user, isLoading }}>{children}<FloatingAssistant userId={user.id} /><MiniPlayer /></AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
