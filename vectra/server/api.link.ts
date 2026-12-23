// TALK's meeting point: POST /api/link. All the rules live in the talk_link database function.
import { createFileRoute } from "@tanstack/react-router";

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export const Route = createFileRoute("/api/link")({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        const text = await request.text();
        if (text.length > 200_000) return reply({ err: "bad" }, 413);
        let q: Record<string, unknown>;
        try {
          q = JSON.parse(text);
        } catch {
          return reply({ err: "bad" }, 400);
        }
        if (!q || typeof q.op !== "string" || typeof q.room !== "string" || typeof q.key !== "string")
          return reply({ err: "bad" }, 400);

        // Counts tries per visitor without keeping anyone's address
        const from =
          request.headers.get("cf-connecting-ip") ??
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          "unknown";
        const salt = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + from));
        const who = Array.from(new Uint8Array(digest).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("talk_link" as never, {
          p_op: q.op,
          p_room: q.room,
          p_key: q.key,
          p_send: Array.isArray(q.send) ? q.send.filter((s) => typeof s === "string") : [],
          p_after: Number.isSafeInteger(q.after) ? q.after : 0,
          p_who: who,
        } as never);
        if (error) {
          console.error("talk_link", error.message);
          return reply({ err: "down" }, 503);
        }
        return reply(data);
      },
    },
  },
});
