import Navbar from "@/components/Navbar";
import ScanScene from "@/components/scene/ScanScene";
import { Button } from "@/components/ui/button";
import { useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <main className="on-scene tone-brand relative isolate flex flex-1 items-center justify-center overflow-hidden px-4 py-24 [--horizon:70%]">
        <ScanScene seed="404" boxed />
        <div className="relative text-center">
          <p className="on-scene-muted text-sm">Oops! Page not found</p>
          <h1 className="display-number plain mt-2">404</h1>
          <div className="mt-8 flex flex-wrap justify-center gap-2">
            <Button asChild>
              <a href="/">Return to Home</a>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
};

export default NotFound;
