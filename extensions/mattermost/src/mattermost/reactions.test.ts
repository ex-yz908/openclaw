import type { OpenClawConfig } from "openclaw/plugin-sdk";
import { describe, expect, it, vi } from "vitest";
import { addMattermostReaction, removeMattermostReaction } from "./reactions.js";

/**
 * Creates a mock fetch that intercepts Mattermost API calls and records them.
 * Returns 200 with a JSON body for all requests by default.
 */
function createMockFetch(opts?: { meResponse?: Record<string, unknown>; failOn?: string }) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const meResponse = opts?.meResponse ?? { id: "bot123", username: "shyla" };

  const mockFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = typeof url === "string" ? url : url.toString();
    calls.push({ url: urlStr, init });

    if (opts?.failOn && urlStr.includes(opts.failOn)) {
      return new Response(JSON.stringify({ message: "API error" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }

    if (urlStr.includes("/users/me")) {
      return new Response(JSON.stringify(meResponse), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    // Reaction endpoints return 200
    return new Response(JSON.stringify({ status: "ok" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });

  return { mockFetch: mockFetch as unknown as typeof fetch, calls };
}

function cfgWithAccount(baseUrl: string, botToken: string): OpenClawConfig {
  return {
    channels: {
      mattermost: {
        enabled: true,
        baseUrl,
        botToken,
      },
    },
  };
}

describe("addMattermostReaction", () => {
  it("calls POST /reactions with correct payload", async () => {
    const { mockFetch, calls } = createMockFetch();
    const cfg = cfgWithAccount("http://localhost:8065", "xoxb-test-token");

    const result = await addMattermostReaction({
      cfg,
      postId: "post123",
      emojiName: "thumbsup",
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({ ok: true });

    // Should have called /users/me first, then /reactions
    const reactionCall = calls.find((c) => c.url.includes("/reactions"));
    expect(reactionCall).toBeDefined();
    const body = JSON.parse(reactionCall!.init?.body as string);
    expect(body.user_id).toBe("bot123");
    expect(body.post_id).toBe("post123");
    expect(body.emoji_name).toBe("thumbsup");
  });

  it("returns error when botToken is missing", async () => {
    const cfg: OpenClawConfig = {
      channels: { mattermost: { enabled: true, baseUrl: "http://localhost:8065" } },
    };

    const result = await addMattermostReaction({
      cfg,
      postId: "post123",
      emojiName: "thumbsup",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("missing");
    }
  });

  it("returns error when baseUrl is missing", async () => {
    const cfg: OpenClawConfig = {
      channels: { mattermost: { enabled: true, botToken: "tok" } },
    };

    const result = await addMattermostReaction({
      cfg,
      postId: "post123",
      emojiName: "thumbsup",
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("missing");
    }
  });

  it("returns error when bot user ID cannot be resolved", async () => {
    const { mockFetch } = createMockFetch({ meResponse: {} });
    const cfg = cfgWithAccount("http://localhost:8065", "tok");

    const result = await addMattermostReaction({
      cfg,
      postId: "post123",
      emojiName: "thumbsup",
      fetchImpl: mockFetch,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("could not resolve bot user id");
    }
  });

  it("returns error when API call fails", async () => {
    const { mockFetch } = createMockFetch({ failOn: "/reactions" });
    const cfg = cfgWithAccount("http://localhost:8065", "tok");

    const result = await addMattermostReaction({
      cfg,
      postId: "post123",
      emojiName: "thumbsup",
      fetchImpl: mockFetch,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("add reaction failed");
    }
  });
});

describe("removeMattermostReaction", () => {
  it("calls DELETE on the correct reaction endpoint", async () => {
    const { mockFetch, calls } = createMockFetch();
    const cfg = cfgWithAccount("http://localhost:8065", "xoxb-test-token");

    const result = await removeMattermostReaction({
      cfg,
      postId: "post456",
      emojiName: "thumbsdown",
      fetchImpl: mockFetch,
    });

    expect(result).toEqual({ ok: true });

    const deleteCall = calls.find(
      (c) => c.init?.method === "DELETE" && c.url.includes("/reactions/"),
    );
    expect(deleteCall).toBeDefined();
    expect(deleteCall!.url).toContain("/users/bot123/posts/post456/reactions/thumbsdown");
  });

  it("URL-encodes emoji names with special characters", async () => {
    const { mockFetch, calls } = createMockFetch();
    const cfg = cfgWithAccount("http://localhost:8065", "tok");

    await removeMattermostReaction({
      cfg,
      postId: "post789",
      emojiName: "thumbs+up",
      fetchImpl: mockFetch,
    });

    const deleteCall = calls.find((c) => c.init?.method === "DELETE");
    expect(deleteCall).toBeDefined();
    expect(deleteCall!.url).toContain("thumbs%2Bup");
  });

  it("returns error when botToken is missing", async () => {
    const cfg: OpenClawConfig = {
      channels: { mattermost: { enabled: true, baseUrl: "http://localhost:8065" } },
    };

    const result = await removeMattermostReaction({
      cfg,
      postId: "post123",
      emojiName: "thumbsup",
    });

    expect(result.ok).toBe(false);
  });

  it("returns error when API call fails", async () => {
    const { mockFetch } = createMockFetch({ failOn: "/reactions/" });
    const cfg = cfgWithAccount("http://localhost:8065", "tok");

    const result = await removeMattermostReaction({
      cfg,
      postId: "post123",
      emojiName: "thumbsup",
      fetchImpl: mockFetch,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("remove reaction failed");
    }
  });
});
