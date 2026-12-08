import { StrictMode, type ReactNode } from 'react';
import { AuthProvider } from 'react-oidc-context';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { ThemeProvider } from './shared/theme/ThemeProvider';
import { AuthTokenBridge } from './shared/AuthTokenBridge';
import { authProviderProps } from './auth/oidc';

/**
 * The providers around the application, shared by the browser entry (`main.tsx`) and the
 * build-time pre-render of the public pages (`prerender.tsx`, #742): a pre-rendered page is
 * hydrated, so both must produce the same markup, and the surest way is the same tree.
 */
export function AppProviders({ queryClient, children }: { queryClient: QueryClient; children: ReactNode }) {
  return (
    <StrictMode>
      <AuthProvider {...authProviderProps}>
        <QueryClientProvider client={queryClient}>
          {/* Publishes the session to the API client; renders nothing. */}
          <AuthTokenBridge />
          <ThemeProvider>{children}</ThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </StrictMode>
  );
}
