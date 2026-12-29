import LoadError from "@/components/LoadError";
import { useHorizonUnder } from "@/components/scene/useHorizonUnder";
import ScanScene from "@/components/scene/ScanScene";
import { scoreLabel } from "@/utils/scoreDisplay";
import { trackPurchaseOnce } from "@/lib/analytics";

import { useState, useEffect, useRef } from "react";
import { Helmet } from "react-helmet-async";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import { UserProfile } from "@/components/auth/UserProfile";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useUserRole } from "@/hooks/useUserRole";
import { Link } from "react-router-dom";
import { ArrowRight, Loader2, Shield } from "lucide-react";

type ScanHistory = {
  id: string;
  token_address: string;
  chain_id: string;
  score_total: number;
  scanned_at: string;
  token_name?: string;
  token_symbol?: string;
}

/** What a visitor without a session sees: the way in, on the scene. */
function SignedOutHero() {
  const sectionRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const horizon = useHorizonUnder(sectionRef, textRef, 32);
  return (
    <main ref={sectionRef} className="on-scene tone-brand relative isolate flex flex-1 items-center justify-center overflow-hidden px-4 pb-40 pt-24">
      <ScanScene seed="dashboard" horizon={horizon} />
      <div ref={textRef} className="relative max-w-xl text-center">
        <h1 className="text-4xl font-medium">Welcome to Token Health Scan</h1>
        <p className="on-scene-muted mt-4 text-base">
          Sign in to track your token scans and manage your subscription.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Button asChild size="lg">
            <Link to="/auth">Sign In</Link>
          </Button>
          <Link to="/" className="glass-chip px-6">Back to Home</Link>
        </div>
      </div>
    </main>
  );
}

export default function Dashboard() {
  // the Stripe checkout returns here with ?subscription=success: purchase, once per checkout this browser started
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("subscription") === "success") trackPurchaseOnce();
  }, []);
  const { user, isAuthenticated } = useAuth();
  const { isAdmin } = useUserRole();
  const [scans, setScans] = useState<ScanHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const fetchScanHistory = async () => {
      if (!user) {
        setLoading(false);
        return;
      }

      setFailed(false);
      try {
        const { data: scanData, error } = await supabase
          .from("token_scans")
          .select(`
            id, 
            token_address,
            chain_id,
            score_total,
            scanned_at,
            token_data_cache (
              name,
              symbol
            )
          `)
          .eq("user_id", user.id)
          .order("scanned_at", { ascending: false })
          .limit(10);

        if (error) {
          console.error("Error fetching scan history:", error);
          setFailed(true);
          return;
        }

        // Transform the data to include token name and symbol
        const formattedScans = scanData.map(scan => ({
          id: scan.id,
          token_address: scan.token_address,
          chain_id: scan.chain_id,
          score_total: scan.score_total,
          scanned_at: scan.scanned_at,
          token_name: scan.token_data_cache?.name || "Unknown Token",
          token_symbol: scan.token_data_cache?.symbol || "???"
        }));

        setScans(formattedScans);
      } catch (error) {
        console.error("Error in scan history fetch:", error);
        setFailed(true);
      } finally {
        setLoading(false);
      }
    };

    fetchScanHistory();
  }, [user, attempt]);

  if (!isAuthenticated) {
    return (
      <div className="flex flex-col min-h-screen">
        <Navbar />
        <SignedOutHero />
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen">
      <Helmet>
        <title>Dashboard - Token Health Scan</title>
        <meta name="description" content="View your recent token scans, manage your subscription, and access your account settings on your Token Health Scan dashboard." />
        <link rel="canonical" href="https://tokenhealthscan.com/dashboard" />
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <Navbar />
      
      <main className="flex-1 container px-4 py-8">
          <div className="max-w-5xl mx-auto space-y-8">
            <div className="flex justify-between items-center">
              <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
              {isAdmin && (
                <Button asChild variant="outline">
                  <Link to="/admin/users">
                    <Shield className="h-4 w-4 mr-2" />
                    Admin Panel
                  </Link>
                </Button>
              )}
            </div>
          
          <div className="grid gap-8 md:grid-cols-3">
            <div className="md:col-span-1">
              <UserProfile />
            </div>
            
            <div className="md:col-span-2">
              <Card>
                <CardHeader>
                  <CardTitle>Recent Scans</CardTitle>
                  <CardDescription>Your most recent token health scans</CardDescription>
                </CardHeader>
                <CardContent>
                  {loading ? (
                    <div className="flex justify-center py-8">
                      <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                    </div>
                  ) : failed ? (
                    <LoadError what="your scans" onRetry={() => { setLoading(true); setAttempt((n) => n + 1); }} />
                  ) : scans.length > 0 ? (
                    <div className="space-y-4">
                      {scans.map((scan) => (
                        <div key={scan.id} className="flex items-center justify-between border-b pb-3">
                          <div>
                            <p className="font-medium">{scan.token_name} ({scan.token_symbol})</p>
                            <p className="text-sm text-muted-foreground">
                              {new Date(scan.scanned_at).toLocaleString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-4">
                            <div className="text-center">
                              <p className="text-sm text-muted-foreground">Score</p>
                              <p className="font-medium">{scoreLabel(scan.score_total, "Not scored")}</p>
                            </div>
                            <Button variant="outline" size="sm" asChild>
                              <Link to={`/scan-result?chain=${scan.chain_id}&address=${scan.token_address}`}>
                                <ArrowRight className="h-4 w-4" />
                              </Link>
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8">
                      <p className="text-muted-foreground mb-4">You haven't performed any scans yet.</p>
                      <Button asChild>
                        <Link to="/">Scan a Token Now</Link>
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}
