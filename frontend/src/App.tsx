import React from "react";
import { Redirect, Route, Switch } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ThemeProvider } from "./context/ThemeContext";
import { AuthPage } from "./pages/AuthPage";
import { PublicSharePage } from "./pages/PublicSharePage";
import { SettingsPage } from "./pages/SettingsPage";
import { SundayReviewPage } from "./pages/SundayReviewPage";
import { WorkspacePage } from "./pages/WorkspacePage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      retry: 1,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-spark-canvas flex items-center justify-center text-sm text-spark-muted">
        Restoring session...
      </div>
    );
  }
  if (!user) return <AuthPage />;
  return (
    <div key={user.id} className="contents">
      {children}
    </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <Switch>
            <Route path="/share/:token" component={PublicSharePage} />
            <Route path="/">
              {() => (
                <ProtectedRoute>
                  <WorkspacePage />
                </ProtectedRoute>
              )}
            </Route>
            <Route path="/review">
              {() => (
                <ProtectedRoute>
                  <SundayReviewPage />
                </ProtectedRoute>
              )}
            </Route>
            <Route path="/settings">
              {() => (
                <ProtectedRoute>
                  <SettingsPage />
                </ProtectedRoute>
              )}
            </Route>
            <Route>{() => <Redirect to="/" />}</Route>
          </Switch>
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;
