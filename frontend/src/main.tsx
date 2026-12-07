import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App.tsx'
import { useTenantStore } from './store/tenantStore'
import { ErrorBoundary } from './components/ErrorBoundary'

// Resolve tenant context from URL immediately on app load.
// MSP slug is parsed from subdomain; customer slug from the first path segment.
// This is informational only — authorization is always enforced server-side via JWT.
try {
  useTenantStore.getState().resolve();
} catch (e) {
  console.warn("Tenant resolve initial warning:", e);
}

// Auto-tag any Cancel button across the entire application for #1B45A8 active/hover/click styling
function tagCancelButtons() {
  const buttons = document.querySelectorAll('button:not([data-cancel]), a[role="button"]:not([data-cancel]), [role="button"]:not([data-cancel])');
  buttons.forEach((btn) => {
    const text = btn.textContent?.trim().toLowerCase();
    if (text === 'cancel' || text === 'cancel...' || btn.getAttribute('aria-label')?.toLowerCase() === 'cancel') {
      btn.setAttribute('data-cancel', 'true');
      btn.classList.add('btn-cancel');
    }
  });
}

if (typeof window !== 'undefined') {
  document.addEventListener('DOMContentLoaded', tagCancelButtons);
  window.addEventListener('load', tagCancelButtons);
  let cancelRafId: number | null = null;
  const observer = new MutationObserver(() => {
    if (cancelRafId === null) {
      cancelRafId = requestAnimationFrame(() => {
        cancelRafId = null;
        tagCancelButtons();
      });
    }
  });
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
}
import { queryClient } from './lib/queryClient'
export { queryClient }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)
