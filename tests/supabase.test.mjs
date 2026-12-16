import test from 'node:test';
import assert from 'node:assert/strict';
import { supabaseIdentity } from '../backend/src/supabase.mjs';
process.env.SUPABASE_URL = 'https://auth.invalid';
process.env.SUPABASE_PUBLISHABLE_KEY = 'test';
const id = crypto.randomUUID();
test('Auth validates token and supplies authoritative subject', async () => {
  const user = await supabaseIdentity('sample', async (url, options) => {
    assert.equal(url.href, 'https://auth.invalid/auth/v1/user');
    assert.equal(options.headers.Authorization, 'Bearer sample');
    return Response.json({id, role:'authenticated'});
  });
  assert.equal(user.subject, id);
});
test('reject expired and anonymous sessions', async () => {
  for (const response of [new Response(null,{status:401}), Response.json({id,role:'authenticated',is_anonymous:true})]) {
    assert.equal(await supabaseIdentity('sample', async () => response), null);
  }
});
