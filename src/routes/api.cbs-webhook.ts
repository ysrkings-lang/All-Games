import { createFileRoute } from '@tanstack/react-router';

// The payment service calls this address after a payment: POST https://yeedigames.com/api/cbs-webhook
// There is no page here and no login: the call is trusted only if its signature (X-CBS-Signature) matches the webhook secret.
export const Route = createFileRoute('/api/cbs-webhook')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleCbsWebhookRequest } = await import('@/features/gateway-webhook.server');
        return handleCbsWebhookRequest(request);
      },
    },
  },
});
