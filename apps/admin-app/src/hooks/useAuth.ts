import React, { useState, useEffect, useRef, createContext, useContext, ReactNode } from 'react';
import { clearAnalyticsUser, identifyUser, splitDisplayName } from '@dculus/utils';
import { authService, User, Session } from '../services/auth';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  signIn: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  signOut: () => Promise<void>;
  refetch: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchSession = async (signal?: AbortSignal) => {
    try {
      const sessionData = await authService.getSession();
      if (signal?.aborted) return; // component unmounted — discard result
      if (sessionData) {
        setUser(sessionData.user);
        setSession(sessionData);
      } else {
        setUser(null);
        setSession(null);
      }
    } catch (error) {
      if (signal?.aborted) return;
      console.error('Failed to fetch session:', error);
      setUser(null);
      setSession(null);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  };

  const signIn = async (email: string, password: string) => {
    const result = await authService.signIn(email, password);
    if (result.success) {
      await fetchSession();
    }
    return result;
  };

  const signOut = async () => {
    await authService.signOut();
    setUser(null);
    setSession(null);
  };

  const refetch = async () => {
    setIsLoading(true);
    await fetchSession();
  };

  // Product analytics: profile = internal user id, with email/name on the profile only.
  // Admins belong to no customer organization, so only their platform role is recorded. It goes in
  // `platform_role`, not `role`: form-app writes the organization role to `role` on the same profile.
  const identifiedUserId = useRef<string | null>(null);
  useEffect(() => {
    if (isLoading) return;
    if (user && user.id !== identifiedUserId.current) {
      identifyUser(user.id, {
        email: user.email,
        ...splitDisplayName(user.name),
        properties: { platform_role: user.role ?? undefined, app_user_type: 'admin' },
      });
      identifiedUserId.current = user.id;
    } else if (!user && identifiedUserId.current) {
      clearAnalyticsUser();
      identifiedUserId.current = null;
    }
  }, [user, isLoading]);

  useEffect(() => {
    const controller = new AbortController();
    fetchSession(controller.signal);
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const value: AuthContextType = {
    user,
    session,
    isLoading,
    isAuthenticated: !!user,
    isAdmin: user ? authService.isAdmin(user) : false,
    isSuperAdmin: user ? authService.isSuperAdmin(user) : false,
    signIn,
    signOut,
    refetch,
  };

  return React.createElement(AuthContext.Provider, { value }, children);
}