// Import and register all AetherUI components
import { defineAll } from '@aetherui-kit/core';
// The optional parts of the side menu, which the examples of its page show.
import '@aetherui-kit/core/sidenav/flyout';
import '@aetherui-kit/core/sidenav/hover';

// Only run in browser context
if (typeof window !== 'undefined') {
  // Function to register components
  function registerComponents() {
    try {
      defineAll();

      // Dispatch ready event
      window.dispatchEvent(new CustomEvent('aetherui:ready'));

      // Mark as initialized
      (window as any).__aetherui_initialized = true;
    } catch (error) {
      console.error('[AetherUI] Error registering components:', error);
    }
  }

  // Register immediately
  registerComponents();

  // Re-register on page navigation
  document.addEventListener('astro:page-load', registerComponents);
  document.addEventListener('astro:after-swap', registerComponents);
}
