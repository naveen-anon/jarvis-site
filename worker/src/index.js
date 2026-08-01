/**
 * Jarvis site API — Cloudflare Worker
 * Routes:
 *   GET  /api/health
 *   GET  /api/updates              public
 *   POST /api/login                { password } → { token }
 *   POST /api/updates              admin create
 *   PUT  /api/updates/:id          admin
 *   DELETE /api/updates/:id        admin
 *   POST /api/feedback             public { name?, contact?, message, rating? }
 *   GET  /api/feedback             admin list
 *   DELETE /api/feedback/:id       admin
 *   POST /api/download             public — increment download counter
 *   GET  /api/stats                public { downloads, feedbackCount }
 *   GET  /api/admin/stats          admin detailed stats
 */

const UPDATES_KEY = "updates_v1";
const FEEDBACK_KEY = "feedback_v1";
const STATS_KEY = "stats_v1";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    },
  });
}

function corsOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    },
  });
}

function isAuthed(request, env) {
  const h = request.headers.get("Authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  return token && env.ADMIN_TOKEN && token === env.ADMIN_TOKEN;
}

function uid(prefix) {
  return prefix + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

async function kvGet(env, key, fallback) {
  if (!env.JARVIS_KV) return fallback;
  const raw = await env.JARVIS_KV.get(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function kvPut(env, key, value) {
  if (!env.JARVIS_KV) throw new Error("JARVIS_KV missing");
  await env.JARVIS_KV.put(key, JSON.stringify(value));
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      const method = request.method;

      if (method === "OPTIONS") return corsOptions();

      // ---- Health ----
      if (path === "/api/health") {
        return json({
          ok: true,
          service: "jarvis-site",
          hasKV: !!env.JARVIS_KV,
          hasAssets: !!env.ASSETS,
        });
      }

      // ---- Login ----
      if (path === "/api/login" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!env.ADMIN_PASSWORD) return json({ error: "ADMIN_PASSWORD not set" }, 500);
        if ((body.password || "") !== env.ADMIN_PASSWORD) {
          return json({ error: "Wrong password" }, 401);
        }
        if (!env.ADMIN_TOKEN) return json({ error: "ADMIN_TOKEN not set" }, 500);
        return json({ token: env.ADMIN_TOKEN });
      }

      // ---- Public stats (download count + feedback count) ----
      if (path === "/api/stats" && method === "GET") {
        const stats = await kvGet(env, STATS_KEY, { downloads: 0 });
        const feedback = await kvGet(env, FEEDBACK_KEY, []);
        return json({
          downloads: stats.downloads || 0,
          feedbackCount: feedback.length,
        });
      }

      // ---- Download counter ----
      if (path === "/api/download" && method === "POST") {
        const stats = await kvGet(env, STATS_KEY, { downloads: 0, lastDownloadAt: null });
        stats.downloads = (stats.downloads || 0) + 1;
        stats.lastDownloadAt = Date.now();
        // optional client hint
        const body = await request.json().catch(() => ({}));
        if (body.source) stats.lastSource = String(body.source).slice(0, 64);
        await kvPut(env, STATS_KEY, stats);
        return json({ ok: true, downloads: stats.downloads });
      }

      // ---- Feedback (public POST) ----
      if (path === "/api/feedback" && method === "POST") {
        const body = await request.json().catch(() => ({}));
        const message = (body.message || "").toString().trim();
        if (!message || message.length < 3) {
          return json({ error: "message required (min 3 chars)" }, 400);
        }
        if (message.length > 2000) {
          return json({ error: "message too long" }, 400);
        }
        const name = (body.name || "").toString().trim().slice(0, 80);
        const contact = (body.contact || "").toString().trim().slice(0, 120);
        let rating = parseInt(body.rating, 10);
        if (isNaN(rating) || rating < 1 || rating > 5) rating = null;

        const list = await kvGet(env, FEEDBACK_KEY, []);
        const item = {
          id: uid("fb_"),
          name: name || "Anonymous",
          contact: contact || "",
          message,
          rating,
          createdAt: Date.now(),
          ua: (request.headers.get("User-Agent") || "").slice(0, 160),
        };
        list.unshift(item);
        // keep last 500
        if (list.length > 500) list.length = 500;
        await kvPut(env, FEEDBACK_KEY, list);
        return json({ ok: true, id: item.id }, 201);
      }

      // ---- Feedback list (admin) ----
      if (path === "/api/feedback" && method === "GET") {
        if (!isAuthed(request, env)) return json({ error: "Unauthorized" }, 401);
        const list = await kvGet(env, FEEDBACK_KEY, []);
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return json({ feedback: list, total: list.length });
      }

      // ---- Delete feedback ----
      const fbMatch = path.match(/^\/api\/feedback\/([^/]+)$/);
      if (fbMatch && method === "DELETE") {
        if (!isAuthed(request, env)) return json({ error: "Unauthorized" }, 401);
        const id = fbMatch[1];
        let list = await kvGet(env, FEEDBACK_KEY, []);
        const before = list.length;
        list = list.filter((f) => f.id !== id);
        if (list.length === before) return json({ error: "Not found" }, 404);
        await kvPut(env, FEEDBACK_KEY, list);
        return json({ ok: true });
      }

      // ---- Admin detailed stats ----
      if (path === "/api/admin/stats" && method === "GET") {
        if (!isAuthed(request, env)) return json({ error: "Unauthorized" }, 401);
        const stats = await kvGet(env, STATS_KEY, { downloads: 0 });
        const feedback = await kvGet(env, FEEDBACK_KEY, []);
        const updates = await kvGet(env, UPDATES_KEY, []);
        const withContact = feedback.filter((f) => f.contact).length;
        const withName = feedback.filter((f) => f.name && f.name !== "Anonymous").length;
        const rated = feedback.filter((f) => f.rating != null);
        const avgRating =
          rated.length > 0
            ? Math.round((rated.reduce((s, f) => s + f.rating, 0) / rated.length) * 10) / 10
            : null;
        return json({
          downloads: stats.downloads || 0,
          lastDownloadAt: stats.lastDownloadAt || null,
          feedbackTotal: feedback.length,
          feedbackWithContact: withContact,
          feedbackWithName: withName,
          feedbackAnonymous: feedback.length - withName,
          avgRating,
          updatesTotal: updates.length,
        });
      }

      // ---- Updates ----
      if (path === "/api/updates" && method === "GET") {
        const list = await kvGet(env, UPDATES_KEY, []);
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return json({ updates: list });
      }

      if (path === "/api/updates" && method === "POST") {
        if (!isAuthed(request, env)) return json({ error: "Unauthorized" }, 401);
        const body = await request.json().catch(() => ({}));
        const title = (body.title || "").toString().trim();
        const bodyText = (body.body || "").toString().trim();
        const tag = (body.tag || "update").toString().trim().slice(0, 32);
        if (!title || !bodyText) return json({ error: "title and body required" }, 400);
        const list = await kvGet(env, UPDATES_KEY, []);
        const item = {
          id: uid("u_"),
          title,
          body: bodyText,
          tag,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        list.unshift(item);
        await kvPut(env, UPDATES_KEY, list);
        return json({ ok: true, update: item }, 201);
      }

      const upMatch = path.match(/^\/api\/updates\/([^/]+)$/);
      if (upMatch) {
        if (!isAuthed(request, env)) return json({ error: "Unauthorized" }, 401);
        const id = upMatch[1];
        if (method === "PUT") {
          const body = await request.json().catch(() => ({}));
          const list = await kvGet(env, UPDATES_KEY, []);
          const idx = list.findIndex((u) => u.id === id);
          if (idx < 0) return json({ error: "Not found" }, 404);
          if (body.title != null) list[idx].title = String(body.title).trim();
          if (body.body != null) list[idx].body = String(body.body).trim();
          if (body.tag != null) list[idx].tag = String(body.tag).trim().slice(0, 32);
          list[idx].updatedAt = Date.now();
          await kvPut(env, UPDATES_KEY, list);
          return json({ ok: true, update: list[idx] });
        }
        if (method === "DELETE") {
          let list = await kvGet(env, UPDATES_KEY, []);
          const before = list.length;
          list = list.filter((u) => u.id !== id);
          if (list.length === before) return json({ error: "Not found" }, 404);
          await kvPut(env, UPDATES_KEY, list);
          return json({ ok: true });
        }
      }

      // Static assets
      if (env.ASSETS) {
        return env.ASSETS.fetch(request);
      }
      return json({ error: "Not found", path }, 404);
    } catch (e) {
      return json({ error: String(e && e.message ? e.message : e) }, 500);
    }
  },
};
