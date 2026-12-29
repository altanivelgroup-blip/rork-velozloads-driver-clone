import { handleDriverApproval } from './driver-approval';

type Env = {
  EXPO_PUBLIC_TOOLKIT_URL?: string;
  EXPO_PUBLIC_RORK_TOOLKIT_SECRET_KEY?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/ping') {
      return Response.json({ ok: true, now: new Date().toISOString() });
    }
    if (url.pathname === '/driver-approval') {
      return handleDriverApproval(request, env);
    }
    return new Response('not found', { status: 404 });
  },
};
