
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ScrollToTop from "@/components/ScrollToTop";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { AuthProvider } from "@/contexts/AuthContext";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import ConsentBar from "@/components/ConsentBar";
import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import Confirm from "./pages/Confirm";
import ResetPassword from "./pages/ResetPassword";
import ScanChain from "./pages/ScanChain";
import ScanLoading from "./pages/ScanLoading";
import ScanResult from "./pages/ScanResult";
import Pricing from "./pages/Pricing";
import Dashboard from "./pages/Dashboard";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import TokenScanGuide from "./pages/TokenScanGuide";
import TokenSnifferComparison from "./pages/TokenSnifferComparison";
import SolanaLaunchpads from "./pages/SolanaLaunchpads";
import EthereumLaunchpads from "./pages/EthereumLaunchpads";
import TokenReport from "./pages/TokenReport";
import TokenDirectory from "./pages/TokenDirectory";
import Copilot from "./pages/Copilot";
import NotFound from "./pages/NotFound";
import Publications from "./pages/Publications";
import DynamicPage from "./pages/DynamicPage";
import AgentPayments from "./pages/AgentPayments";
import AIAgents from "./pages/AIAgents";
import AgentScan from "./pages/AgentScan";
import AgentScanResult from "./pages/AgentScanResult";
import AgentScanSearch from "./pages/AgentScanSearch";
import AgentDirectory from "./pages/AgentDirectory";
import Unsubscribe from "./pages/Unsubscribe";
import AdminRoute from "./components/admin/AdminRoute";
import { lazy, Suspense, useEffect } from "react";
import { Loader2 } from "lucide-react";

// Lazy-loaded admin/CMS pages (admin-only, rarely accessed by most users)
const Admin = lazy(() => import("./pages/Admin"));
const AdminNew = lazy(() => import("./pages/AdminNew"));
const AdminEdit = lazy(() => import("./pages/AdminEdit"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));

const AdminFallback = () => (
  <div className="flex items-center justify-center min-h-screen">
    <Loader2 className="h-8 w-8 animate-spin text-primary" />
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error: any) => {
        // Don't retry on 4xx errors
        if (error?.status >= 400 && error?.status < 500) {
          return false;
        }
        // no answer within the time limit: say so now, instead of making the visitor wait for three more
        if (/TimeoutError|AbortError|No answer in/.test(String(error?.message ?? error))) return false;
        return failureCount < 3;
      },
      staleTime: 60 * 60 * 1000, // 1 hour - token reports don't change frequently
      gcTime: 24 * 60 * 60 * 1000, // 24 hours - keep in cache longer
      refetchOnWindowFocus: false, // Don't refetch when user returns to tab
      refetchOnReconnect: true, // Refetch on network reconnection
    },
  },
});

// Component that handles static file routes without rendering React content
const StaticFileRoute = ({ filePath }: { filePath: string }) => {
  useEffect(() => {
    // Immediately redirect to the static file
    window.location.replace(filePath);
  }, [filePath]);

  // Return null to prevent any React content from rendering
  return null;
};

// Component that redirects to the RSS feed from Supabase Edge Function
const RSSFeedRoute = () => {
  useEffect(() => {
    // Redirect to the RSS feed Edge Function
    window.location.replace('https://qaqebpcqespvzbfwawlp.supabase.co/functions/v1/rss-feed');
  }, []);

  return null;
};

// Every route's own canonical (2026-11-18). A page's SeoHead canonical, rendered deeper, wins (react-helmet-async keeps one
// rel=canonical); a page without one still points at itself, never at the home page from index.html.
const RouteCanonical = () => {
  const { pathname } = useLocation();
  const path = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  return (
    <Helmet>
      <link rel="canonical" href={`https://tokenhealthscan.com${path}`} />
    </Helmet>
  );
};

const App = () => {
  return (
    <ErrorBoundary>
      <HelmetProvider>
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <AuthProvider>
              <Toaster />
              <Sonner />
              <BrowserRouter>
                <RouteCanonical />
                <ScrollToTop />
                <ConsentBar />
                <ErrorBoundary>
                  <Routes>
                    {/* Static file routes - handle these first to prevent React rendering */}
                    <Route path="/sitemap.xml" element={<StaticFileRoute filePath="/sitemap.xml" />} />
                    <Route path="/robots.txt" element={<StaticFileRoute filePath="/robots.txt" />} />
                    <Route path="/rss.xml" element={<RSSFeedRoute />} />
                    <Route path="/feed.xml" element={<RSSFeedRoute />} />

                    {/* Regular app routes */}
                    <Route path="/" element={<Landing />} />
                    <Route path="/auth" element={
                      <ErrorBoundary>
                        <Auth />
                      </ErrorBoundary>
                    } />
                    <Route path="/confirm" element={<Confirm />} />
                    <Route path="/reset-password" element={<ResetPassword />} />
                    <Route path="/scan/:chain/:address" element={<ScanChain />} />
                    <Route path="/scan-loading" element={<ScanLoading />} />
                    <Route path="/scan-result" element={<ScanResult />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="/copilot" element={<Copilot />} />
                    <Route path="/dashboard" element={<Dashboard />} />
                    {/* Lifetime deal sunset 2026-10-13: old links go to pricing. */}
                    <Route path="/ltd" element={<Navigate to="/pricing" replace />} />
                    <Route path="/ltd-thank-you" element={<Navigate to="/pricing" replace />} />
                    <Route path="/privacy" element={<Privacy />} />
                    <Route path="/terms" element={<Terms />} />
                    <Route path="/unsubscribe" element={<Unsubscribe />} />
                    <Route path="/token-scan-guide" element={<TokenScanGuide />} />
                    <Route path="/token-sniffer-vs-tokenhealthscan" element={<TokenSnifferComparison />} />
                    <Route path="/solana-launchpads" element={<SolanaLaunchpads />} />
                    <Route path="/ethereum-launchpads" element={<EthereumLaunchpads />} />
                    <Route path="/ai-agents" element={<AIAgents />} />
                    <Route path="/agent-payments" element={<AgentPayments />} />
                    <Route path="/agent-scan" element={<AgentScan />} />
                    <Route path="/agent-scan/search" element={<AgentScanSearch />} />
                    <Route path="/agent-scan/:chain/:agentId" element={<AgentScanResult />} />
                    <Route path="/agent-directory" element={<AgentDirectory />} />
                    <Route path="/token" element={<TokenDirectory />} />
                    <Route path="/token/:symbol" element={<TokenReport />} />
                    <Route path="/publications" element={<Publications />} />
                    <Route path="/publications/:slug" element={<DynamicPage />} />
                    <Route path="/admin" element={
                      <AdminRoute>
                        <Suspense fallback={<AdminFallback />}><Admin /></Suspense>
                      </AdminRoute>
                    } />
                    <Route path="/admin/new" element={
                      <AdminRoute>
                        <Suspense fallback={<AdminFallback />}><AdminNew /></Suspense>
                      </AdminRoute>
                    } />
                    <Route path="/admin/edit/:id" element={
                      <AdminRoute>
                        <Suspense fallback={<AdminFallback />}><AdminEdit /></Suspense>
                      </AdminRoute>
                    } />
                    <Route path="/admin/users" element={
                      <AdminRoute>
                        <Suspense fallback={<AdminFallback />}><AdminUsers /></Suspense>
                      </AdminRoute>
                    } />
                    <Route path="*" element={<NotFound />} />
                  </Routes>
                </ErrorBoundary>
              </BrowserRouter>
            </AuthProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </HelmetProvider>
    </ErrorBoundary>
  );
};

export default App;
