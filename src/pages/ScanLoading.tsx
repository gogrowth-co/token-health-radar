import { isConnectionError } from "@/lib/fetchWithLimit";
import { scanFailReason, scoreBucket, trackScan } from "@/lib/analytics";
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import Navbar from "@/components/Navbar";
import ScanScene from "@/components/scene/ScanScene";
import Footer from "@/components/Footer";
import { Progress } from "@/components/ui/progress";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertCircle, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { normalizeChainId, getSupportedChains } from "@/utils/tokenCacheUtils";
import { isSolanaAddress } from "@/utils/addressUtils";

export default function ScanLoading() {
  const [progress, setProgress] = useState(0);
  const [currentStep, setCurrentStep] = useState(0);
  const [scanStatus, setScanStatus] = useState<'scanning' | 'success' | 'error'>('scanning');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isRetrying, setIsRetrying] = useState(false);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();

  // Get parameters from URL and normalize chain ID immediately
  const rawChain = searchParams.get("chain");
  const address = searchParams.get("address");
  const token = searchParams.get("token"); // backwards compatibility
  
  // Normalize chain ID right away
  const normalizedChain = rawChain ? normalizeChainId(rawChain) : '0x1';
  
  // Get supported chains for validation and display
  const supportedChains = getSupportedChains();

  const evmSteps = [
    "Initializing comprehensive scan...",
    "Fetching security data from GoPlus...",
    "Retrieving market data from GeckoTerminal...",
    "Collecting metadata from Etherscan...",
    "Analyzing contract security...",
    "Calculating liquidity metrics...",
    "Evaluating tokenomics...",
    "Finalizing comprehensive report..."
  ];

  const solanaSteps = [
    "Initializing Solana scan...",
    "Fetching SPL token mint data...",
    "Checking mint authority status...",
    "Analyzing freeze authority...",
    "Retrieving DEX liquidity from GeckoTerminal...",
    "Fetching market data from CoinGecko...",
    "Calculating security score...",
    "Finalizing comprehensive report..."
  ];

  // Use Solana-specific steps if scanning Solana chain
  const steps = normalizedChain === 'solana' ? solanaSteps : evmSteps;

  const cryptoTrivia = [
    "Did you know? The first cryptocurrency transaction was 10,000 Bitcoin for 2 pizzas in 2010.",
    "GoPlus Labs analyzes over 99% of tokens on supported chains for security risks.",
    "GeckoTerminal provides real-time DEX data for accurate price and liquidity metrics.",
    "Etherscan family APIs cover 50+ blockchains for comprehensive metadata analysis.",
    "Smart contracts automatically execute when predetermined conditions are met.",
    "Our security analysis includes honeypot detection, ownership verification, and audit status.",
    "Real-time market data helps identify genuine trading activity vs wash trading."
  ];

  const getChainDisplayName = (chainId: string) => {
    return supportedChains[chainId] || chainId;
  };

  const getTokenInfoFromStorage = () => {
    try {
      const selectedTokenData = localStorage.getItem("selectedToken");
      if (selectedTokenData) {
        const selectedToken = JSON.parse(selectedTokenData);
        console.log('[SCAN-LOADING] Retrieved token from localStorage:', selectedToken);
        return selectedToken;
      }
    } catch (error) {
      console.error('[SCAN-LOADING] Error parsing selectedToken from localStorage:', error);
    }
    return null;
  };

  const triggerTokenScan = async (retryAttempt = 0) => {
    let failReason: string | null = null;
    try {
      console.log('[SCAN-LOADING] Starting FRESH comprehensive token scan...');
      console.log('[SCAN-LOADING] Parameters:', { 
        rawChain, 
        normalizedChain, 
        address, 
        token, 
        user: user?.id,
        forceRefresh: true
      });
      
      // Get token info from localStorage for additional context
      const tokenInfo = getTokenInfoFromStorage();
      console.log('[SCAN-LOADING] Token info from storage:', tokenInfo);

      // Determine final parameters for scan - use address as primary identifier
      const scanParams: any = {
        force_refresh: true // Force fresh scan every time
      };

      // Use token address as the primary identifier
      let finalTokenAddress = address || token;
      let finalChainId = normalizedChain; // Use the already normalized chain ID

      if (!finalTokenAddress && tokenInfo?.address) {
        finalTokenAddress = tokenInfo.address;
        finalChainId = tokenInfo.chain_id ? normalizeChainId(tokenInfo.chain_id) : normalizedChain;
      }

      if (!finalTokenAddress) {
        throw new Error('No token address provided for comprehensive scan');
      }

      // Validate chain support using normalized chain ID
      if (!supportedChains[finalChainId]) {
        const supportedChainNames = Object.values(supportedChains).join(', ');
        throw new Error(`Unsupported chain: ${rawChain || finalChainId}. Supported chains: ${supportedChainNames}`);
      }

      // Preserve case for Solana addresses (Base58), lowercase EVM addresses
      scanParams.token_address = isSolanaAddress(finalTokenAddress) 
        ? finalTokenAddress 
        : finalTokenAddress.toLowerCase();
      scanParams.chain_id = finalChainId;

      console.log('[SCAN-LOADING] Final comprehensive scan parameters:', scanParams);
      console.log('[SCAN-LOADING] Chain validation passed:', {
        original: rawChain,
        normalized: finalChainId,
        supported: getChainDisplayName(finalChainId)
      });

      if (retryAttempt === 0) trackScan('started', { chain: scanParams.chain_id });
      // Call the run-token-scan edge function for comprehensive analysis
      const { data: scanResult, error: scanError } = await supabase.functions.invoke('run-token-scan', {
        body: scanParams
      });

      if (scanError) {
        console.error('[SCAN-LOADING] Comprehensive scan error:', scanError);
        failReason = scanFailReason(scanError);
        if (isConnectionError(scanError)) throw scanError;
        throw new Error(scanError.message || 'Failed to perform comprehensive token analysis');
      }

      if (!scanResult?.success) {
        console.error('[SCAN-LOADING] Comprehensive scan failed:', scanResult);
        throw new Error(scanResult?.error || 'Comprehensive token analysis was not successful');
      }

      console.log('[SCAN-LOADING] Comprehensive scan completed successfully:', scanResult);
      trackScan('completed', { chain: scanParams.chain_id, score_bucket: scoreBucket(scanResult?.overall_score), cached: !!scanResult?.cached });
      setScanStatus('success');
      
      // Wait a moment then navigate to results
      setTimeout(() => {
        const params = new URLSearchParams();
        params.set("chain", scanParams.chain_id);
        params.set("address", scanParams.token_address);
        
        navigate(`/scan-result?${params.toString()}`);
      }, 1000);

    } catch (error: any) {
      console.error('[SCAN-LOADING] Comprehensive token scan failed:', error);
      
      // Handle retry logic for network errors
      if (retryAttempt < 2 && (
        error.message?.includes('Failed to fetch') || 
        error.message?.includes('network') ||
        error.message?.includes('timeout')
      )) {
        console.log(`[SCAN-LOADING] Retrying comprehensive scan attempt ${retryAttempt + 1}/3`);
        setTimeout(() => triggerTokenScan(retryAttempt + 1), 2000);
        return;
      }

      trackScan('failed', { chain: normalizedChain, reason: failReason ?? scanFailReason(error) });
      setScanStatus('error');
      const words = isConnectionError(error) ? "The scan didn't answer. It may be your connection or a problem on our side. It says nothing about the token." : error.message || 'An error occurred during comprehensive token analysis';
      setErrorMessage(words);
      toast.error(words);
    }
  };

  const handleRetry = async () => {
    setIsRetrying(true);
    setScanStatus('scanning');
    setErrorMessage('');
    setProgress(0);
    setCurrentStep(0);
    
    await triggerTokenScan();
    setIsRetrying(false);
  };

  // Trigger the actual scan when component mounts
  useEffect(() => {
    const finalAddress = address || token;
    if (!finalAddress && !rawChain) {
      console.error('[SCAN-LOADING] No token parameters provided for comprehensive analysis');
      setScanStatus('error');
      setErrorMessage('No token information provided. Please go back and select a token for comprehensive analysis.');
      return;
    }

    // Validate chain support before starting scan
    if (rawChain && !supportedChains[normalizedChain]) {
      const supportedChainNames = Object.values(supportedChains).join(', ');
      setScanStatus('error');
      setErrorMessage(`Unsupported chain: ${rawChain}. Supported chains: ${supportedChainNames}`);
      return;
    }

    // Start the comprehensive scan
    triggerTokenScan();
  }, [normalizedChain, address, token, user]);

  useEffect(() => {
    if (scanStatus !== 'scanning') return;

    const interval = setInterval(() => {
      setProgress((prev) => {
        const newProgress = prev + 1.5;
        if (newProgress >= 95) {
          // Stop at 95% until scan actually completes
          return 95;
        }
        return newProgress;
      });
    }, 300);

    return () => clearInterval(interval);
  }, [scanStatus]);

  useEffect(() => {
    if (scanStatus !== 'scanning') return;

    const stepInterval = setInterval(() => {
      setCurrentStep((prev) => (prev + 1) % steps.length);
    }, 2500);

    return () => clearInterval(stepInterval);
  }, [scanStatus]);

  useEffect(() => {
    if (scanStatus === 'success') {
      setProgress(100);
    }
  }, [scanStatus]);

  if (scanStatus === 'error') {
    return (
      <div className="flex flex-col min-h-screen">
        <Navbar />
        
        <main className="flex-1 container px-4 py-8 flex items-center justify-center">
          <div className="max-w-md w-full text-center space-y-6">
            <div className="flex flex-col items-center">
              <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-destructive/15">
                <AlertCircle className="h-10 w-10 text-destructive" />
              </div>
              <h1 className="text-2xl font-bold">Comprehensive Scan Failed</h1>
              <p className="text-muted-foreground mt-2">
                {errorMessage}
              </p>
              
              <div className="flex flex-col gap-4 mt-6 w-full">
                <Button 
                  onClick={handleRetry} 
                  disabled={isRetrying}
                  className="w-full"
                >
                  {isRetrying ? (
                    <>
                      <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                      Retrying Analysis...
                    </>
                  ) : (
                    'Retry Comprehensive Scan'
                  )}
                </Button>
                <Button variant="outline" onClick={() => navigate("/")} className="w-full">
                  Back to Search
                </Button>
              </div>
            </div>
          </div>
        </main>
        
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen">
      <Navbar />
      
      <main className={`on-scene ${scanStatus === 'success' ? 'tone-healthy' : 'tone-brand'} relative isolate flex-1 overflow-hidden [--horizon:66%]`}>
        <ScanScene seed={String(address || token || 'scan')} tone={scanStatus} />
        <div className="container relative px-4 py-12 md:py-16">
          <div className="mx-auto max-w-2xl">
            <div className="mb-8 text-center">
              {normalizedChain && (address || token) && (
                <div className="mb-8 flex items-center justify-center gap-2">
                  <span className="glass data inline-flex h-8 items-center rounded-full px-4 text-sm">
                    {getChainDisplayName(normalizedChain)}
                  </span>
                  <span className="glass data inline-flex h-8 items-center rounded-full px-4 text-sm">
                    {(address || token)?.slice(0, 6)}...{(address || token)?.slice(-4)}
                  </span>
                </div>
              )}
              <p className="on-scene-muted text-sm">Analysis Progress</p>
              <div className="relative mt-2 flex items-baseline justify-center gap-2">
                <div className="scene-rings z-0" aria-hidden="true">{scanStatus === 'scanning' && <div className="scene-sweep" />}</div>
                <span className="display-number relative z-10">{Math.round(progress)}</span>
                <span className="display-unit relative z-10">%</span>
              </div>
              <h1 className="mt-8 text-xl font-medium">
                {scanStatus === 'success' ? 'Comprehensive Analysis Complete!' : 'Comprehensive Token Health Analysis'}
              </h1>
              <p className="on-scene-muted mx-auto mt-2 max-w-md text-sm">
                {scanStatus === 'success' 
                  ? 'Multi-source analysis complete! Redirecting to comprehensive results...' 
                  : 'Performing comprehensive analysis using GoPlus, GeckoTerminal, and Etherscan APIs...'
                }
              </p>
            </div>

            <div className="glass mb-4 rounded-xl p-6">
              <Progress value={progress} className="h-2 bg-white/15" aria-label="Analysis progress" />
              {/* the steps loop every few seconds: only the start and the end are read out */}
              <p className="sr-only" role="status">{scanStatus === 'success' ? 'Analysis complete' : 'Analysis running'}</p>
              <p className="on-scene-muted mt-4 text-center text-sm" aria-hidden="true">
                {scanStatus === 'success' ? 'Comprehensive analysis complete!' : steps[currentStep]}
              </p>
            </div>

            {scanStatus === 'scanning' && (
              <div className="glass rounded-xl p-6">
                <h3 className="eyebrow mb-2 text-center">Analysis Insights</h3>
                <p className="on-scene-muted text-center text-sm leading-relaxed">
                  {cryptoTrivia[currentStep % cryptoTrivia.length]}
                </p>
              </div>
            )}
          </div>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}
