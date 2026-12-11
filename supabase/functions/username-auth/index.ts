import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://our-private-space.1439663296.workers.dev",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
const serviceKey = secretKeys.default ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const publishableKey = publishableKeys.default ?? Deno.env.get("SUPABASE_ANON_KEY");

if (!supabaseUrl || !serviceKey || !publishableKey) {
  throw new Error("Supabase function environment is missing required API keys.");
}

const admin = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const publicAuth = createClient(supabaseUrl, publishableKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

function normalizeUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const username = value.normalize("NFC").trim();
  const length = Array.from(username).length;
  if (length < 2 || length > 24) return null;
  if (/[\s\p{C}]/u.test(username)) return null;
  return username;
}

async function getAuthenticatedUser(req: Request) {
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return { user: null, error: "请先登录。" };
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return { user: null, error: "登录状态已失效，请重新登录。" };
  if (!data.user.email_confirmed_at) return { user: null, error: "请先完成邮箱验证。" };
  return { user: data.user, error: null };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const origin = req.headers.get("Origin");
  if (origin && origin !== corsHeaders["Access-Control-Allow-Origin"]) {
    return json({ error: "Origin not allowed" }, 403);
  }

  let body: { action?: string; username?: string; password?: string };
  try { body = await req.json(); } catch { return json({ error: "请求格式不正确。" }, 400); }

  if (body.action === "login") {
    const username = normalizeUsername(body.username);
    if (!username || typeof body.password !== "string" || body.password.length < 1 || body.password.length > 256) {
      return json({ error: "用户名或密码不正确。" }, 400);
    }
    const { data: mapping, error: lookupError } = await admin
      .from("username_login_map")
      .select("user_id")
      .eq("username_key", username.toLocaleLowerCase("en-US"))
      .maybeSingle();

    if (lookupError || !mapping) return json({ error: "用户名或密码不正确。" }, 401);

    const { data: userResult, error: userError } = await admin.auth.admin.getUserById(mapping.user_id);
    const account = userResult?.user;
    if (userError || !account?.email || !account.email_confirmed_at) {
      return json({ error: "该账号尚未完成邮箱验证，或账号暂不可用。" }, 401);
    }

    const { data: signedIn, error: signInError } = await publicAuth.auth.signInWithPassword({
      email: account.email,
      password: body.password,
    });
    if (signInError || !signedIn.session) {
      return json({ error: "用户名或密码不正确。" }, 401);
    }
    return json({
      session: {
        access_token: signedIn.session.access_token,
        refresh_token: signedIn.session.refresh_token,
      },
      username,
    });
  }

  if (body.action === "claim" || body.action === "profile" || body.action === "rename") {
    const authResult = await getAuthenticatedUser(req);
    if (!authResult.user) return json({ error: authResult.error ?? "未授权。" }, 401);
    const user = authResult.user;

    const { data: invite, error: inviteError } = await admin
      .from("workspace_invites")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (inviteError || !invite) return json({ error: "此账号尚未获准加入这个共享空间。" }, 403);

    if (body.action === "profile") {
      const { data: mapping, error } = await admin
        .from("username_login_map")
        .select("username")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) return json({ error: "读取账号资料失败，请稍后重试。" }, 500);
      return json({ username: mapping?.username ?? null });
    }

    if (body.action === "rename") {
      const username = normalizeUsername(body.username);
      if (!username) return json({ error: "昵称需为 2–24 个字符，且不能包含空格或控制字符。" }, 400);

      const { data: existing, error: lookupError } = await admin
        .from("username_login_map")
        .select("username")
        .eq("user_id", user.id)
        .maybeSingle();
      if (lookupError || !existing) return json({ error: "当前账号尚未设置用户名。" }, 404);

      const usernameKey = username.toLocaleLowerCase("en-US");
      const { error: updateError } = await admin
        .from("username_login_map")
        .update({ username, username_key: usernameKey })
        .eq("user_id", user.id);
      if (updateError) {
        if (updateError.code === "23505") return json({ error: "这个用户名已被使用，请换一个。" }, 409);
        return json({ error: "修改用户名失败，请稍后重试。" }, 500);
      }

      const { error: memberError } = await admin
        .from("workspace_members")
        .upsert({ user_id: user.id, display_name: username }, { onConflict: "user_id" });
      if (memberError) {
        await admin.from("username_login_map")
          .update({ username: existing.username, username_key: existing.username.toLocaleLowerCase("en-US") })
          .eq("user_id", user.id);
        return json({ error: "昵称更新未能同步到空间成员列表，请稍后重试。" }, 500);
      }
      return json({ username });
    }

    const username = normalizeUsername(body.username);
    if (!username) return json({ error: "昵称需为 2–24 个字符，且不能包含空格或控制字符。" }, 400);

    const { data: existing, error: existingError } = await admin
      .from("username_login_map")
      .select("username")
      .eq("user_id", user.id)
      .maybeSingle();
    if (existingError) return json({ error: "读取账号资料失败，请稍后重试。" }, 500);
    if (existing?.username) return json({ error: "这个账号已经设置过用户名。如需更改，请联系空间管理员。" }, 409);

    const usernameKey = username.toLocaleLowerCase("en-US");
    const { error: insertError } = await admin
      .from("username_login_map")
      .insert({ user_id: user.id, username, username_key: usernameKey });
    if (insertError) {
      if (insertError.code === "23505") return json({ error: "这个用户名已被使用，请换一个。" }, 409);
      return json({ error: "设置用户名失败，请稍后重试。" }, 500);
    }

    const { error: memberError } = await admin
      .from("workspace_members")
      .upsert({ user_id: user.id, display_name: username }, { onConflict: "user_id" });
    if (memberError) {
      await admin.from("username_login_map").delete().eq("user_id", user.id);
      return json({ error: "用户名已验证，但加入共享空间失败，请稍后重试。" }, 500);
    }

    return json({ username });
  }

  return json({ error: "不支持的操作。" }, 400);
});
