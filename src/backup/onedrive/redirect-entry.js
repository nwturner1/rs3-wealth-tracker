import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';

// MSAL processes and forwards the entire response, including provider errors.
// Never parse, persist, or copy OAuth hashes in app code.
broadcastResponseToMainFrame().catch(() => {
  const message = document.getElementById('auth-status');
  if (message)
    message.textContent =
      'Microsoft sign-in could not be completed. Return to the tracker and choose Reconnect.';
});
