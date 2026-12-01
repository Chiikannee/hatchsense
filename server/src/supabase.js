import { createClient } from '@supabase/supabase-js';

const opts = { auth: { persistSession: false, autoRefreshToken: false } };
// Service-role client: full access, used only on the server
export const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
// Anon client: used only to verify user passwords at sign-in
export const anon = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, opts);
