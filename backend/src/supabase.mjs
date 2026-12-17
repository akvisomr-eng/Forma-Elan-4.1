import { isUuid } from './validation.mjs';

// Only trust the user returned by the configured Auth server, not decoded claims.
export async function supabaseIdentity(token, request = fetch) {
  const endpoint = new URL('/auth/v1/user', process.env.SUPABASE_URL);
  const apikey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (endpoint.protocol !== 'https:' || !apikey) return null;
  const response = await request(endpoint, {
    headers: { apikey, Authorization: `Bearer ${token}` },
    redirect: 'error', signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) return null;
  const user = await response.json();
  if (!isUuid(user.id) || user.role !== 'authenticated' || user.is_anonymous) return null;
  return { subject: user.id, email: user.email, name: user.user_metadata?.full_name };
}
