import { useState, useEffect, useRef } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Sidebar } from "../components/Sidebar";
import { Header } from "../components/Header";
import { HelpCenterHeader } from "../components/HelpCenterHeader";
import { CreateIncidentModal } from "../components/CreateIncidentModal";
import { useAuthStore } from "../store/authStore";
import { useTenantStore } from "../store/tenantStore";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { getUserTierInfo } from "../utils/roleUtils";
import { isReservedAppRoute } from "../utils/urlUtils";

export function MainLayout() {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isModalAnimating, setIsModalAnimating] = useState(false);
  const [initialCategory, setInitialCategory] = useState<string | undefined>(undefined);
  const closeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const tierInfo = getUserTierInfo(user);
  const { basePath, isLocalDev, mspSlug, customerSlug } = useTenantStore();

  const isStaffOrAdmin =
    !tierInfo.isEndUser &&
    !tierInfo.isEmployee &&
    (
      tierInfo.isAdmin ||
      tierInfo.isCustomerAdmin ||
      tierInfo.isManager ||
      tierInfo.isIncidentManager ||
      tierInfo.isIncidentAgent ||
      tierInfo.isL1Agent ||
      tierInfo.isL2Engineer ||
      tierInfo.isL3Engineer ||
      tierInfo.isMspUser
    );

  const isEndUserPortal = !isStaffOrAdmin;

  useEffect(() => {
    const handleOpen = (e: Event) => {
      if (closeTimeoutRef.current) {
        clearTimeout(closeTimeoutRef.current);
        closeTimeoutRef.current = null;
      }
      const customEvent = e as CustomEvent<{ category?: string; categoryId?: string }>;
      if (customEvent.detail?.category) {
        setInitialCategory(customEvent.detail.category);
      } else {
        setInitialCategory(undefined);
      }
      setIsCreateModalOpen(true);
      setIsModalAnimating(true);
    };
    window.addEventListener("open-create-incident-modal", handleOpen);

    const handleKeyDown = (e: KeyboardEvent) => {
      // Do not interfere if user is typing in an input field
      const target = e.target as HTMLElement;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }

      // Horizontal Scrolling
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const scrollableElements = Array.from(document.querySelectorAll('.overflow-x-auto, .overflow-x-scroll')).filter(el => {
          return el.scrollWidth > el.clientWidth;
        });

        if (scrollableElements.length > 0) {
          const scrollTarget = scrollableElements[0];
          const scrollAmount = 150; 
          
          if (e.key === 'ArrowLeft') {
            scrollTarget.scrollBy({ left: -scrollAmount, behavior: 'smooth' });
          } else {
            scrollTarget.scrollBy({ left: scrollAmount, behavior: 'smooth' });
          }
        }
      }

      // Vertical Scrolling
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        // Include main tags as they often handle the page scroll in this app
        const vScrollableElements = Array.from(document.querySelectorAll('.overflow-y-auto, .overflow-y-scroll, main')).filter(el => {
          return el.scrollHeight > el.clientHeight;
        });

        if (vScrollableElements.length > 0) {
          // Reverse to prioritize modals or nested containers over the main page if they are scrollable
          const scrollTarget = vScrollableElements.reverse()[0];
          const scrollAmount = 150; 
          
          if (e.key === 'ArrowUp') {
            scrollTarget.scrollBy({ top: -scrollAmount, behavior: 'smooth' });
          } else {
            scrollTarget.scrollBy({ top: scrollAmount, behavior: 'smooth' });
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("open-create-incident-modal", handleOpen);
      window.removeEventListener("keydown", handleKeyDown);
      if (closeTimeoutRef.current) {
        clearTimeout(closeTimeoutRef.current);
      }
    };
  }, []);

  // Path Sync Guard: Ensures browser URL always has the correct customer prefix when logged in as a customer user.
  useEffect(() => {
    const pathname = location.pathname;
    const search = location.search || "";
    const isPlatformOrAuth =
      pathname.startsWith("/platform") ||
      pathname.startsWith("/login") ||
      pathname.startsWith("/register") ||
      pathname.startsWith("/activate") ||
      pathname.startsWith("/change-password");
    if (isPlatformOrAuth) return;

    const userCustomerSlug = (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "")).trim();

    if (userCustomerSlug) {
      if (!pathname.startsWith(`/${userCustomerSlug}`)) {
        const cleanPath = pathname === "/" ? "/dashboard" : pathname;
        navigate(`/${userCustomerSlug}${cleanPath.startsWith("/") ? cleanPath : "/" + cleanPath}${search}`, { replace: true });
      }
    } else {
      // User is an MSP employee (no customer_slug).
      // If they navigated to a customer-scoped path (e.g. /nan or /nan/dashboard),
      // redirect them back to their standard MSP route so the URL does not display another customer's slug.
      const pathParts = pathname.split("/").filter(Boolean);
      if (pathParts.length > 0 && !isReservedAppRoute(pathParts[0].toLowerCase())) {
        const subPath = pathParts.slice(1).join("/");
        const targetPath = subPath ? `/${subPath}${search}` : `/dashboard${search}`;
        navigate(targetPath, { replace: true });
      }
    }
  }, [user, location.pathname, location.search, navigate]);

  const handleCloseCreateModal = () => {
    setIsModalAnimating(false);
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
    }
    closeTimeoutRef.current = setTimeout(() => {
      setIsCreateModalOpen(false);
      setInitialCategory(undefined);
      closeTimeoutRef.current = null;
    }, 250);
  };

  // 1. End User Self-Service Help Center Shell (No sidebar, full-width top header)
  if (isEndUserPortal) {
    const activeCustomerSlug = (user?.customer_slug || (user?.customer_code ? user.customer_code.toLowerCase() : "") || customerSlug || "").trim();
    const isDashboard =
      location.pathname === "/" ||
      location.pathname === "/dashboard" ||
      (activeCustomerSlug && (
        location.pathname === `/${activeCustomerSlug}` ||
        location.pathname === `/${activeCustomerSlug}/` ||
        location.pathname === `/${activeCustomerSlug}/dashboard`
      ));

    return (
      <div className="portal-shell flex flex-col min-h-screen bg-[#F5F7FA]">
        <HelpCenterHeader />
        <main className="flex-1 flex flex-col overflow-y-auto">
          <div className={`w-full flex-1 flex flex-col min-w-0 ${!isDashboard ? "max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-5" : ""}`}>
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
        {isCreateModalOpen && (
          <CreateIncidentModal
            isOpen={isModalAnimating}
            initialCategory={initialCategory}
            onClose={handleCloseCreateModal}
          />
        )}
      </div>
    );
  }

  // 2. Staff & Admin Shell (Sidebar + Main Header)
  return (
    <div className="flex h-screen bg-[#F5F7FA] overflow-hidden">
      <div className="w-[240px] shrink-0 h-full">
        <Sidebar />
      </div>
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        <Header />
        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-[#F5F7FA] px-4.5 py-4 flex flex-col min-w-0">
          <div className="w-full flex-1 flex flex-col min-w-0">
            <ErrorBoundary>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
      {isCreateModalOpen && (
        <CreateIncidentModal
          isOpen={isModalAnimating}
          initialCategory={initialCategory}
          onClose={handleCloseCreateModal}
        />
      )}
    </div>
  );
}

