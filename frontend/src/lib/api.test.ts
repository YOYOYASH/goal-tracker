import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveApiBase, resolveWsBase } from "./api.ts";

describe("API and WebSocket base resolution", () => {
  it("routes Vercel hosts to the Render backend even if VITE_API_BASE is unset or relative /api", () => {
    assert.equal(
      resolveApiBase(undefined, "goal-tracker-xi-eight.vercel.app"),
      "https://goal-tracker-5qvy.onrender.com/api"
    );
    assert.equal(
      resolveApiBase("/api", "goal-tracker-xi-eight.vercel.app"),
      "https://goal-tracker-5qvy.onrender.com/api"
    );
    assert.equal(
      resolveApiBase("", "goal-tracker-preview-123.vercel.app"),
      "https://goal-tracker-5qvy.onrender.com/api"
    );
  });

  it("uses explicit absolute VITE_API_BASE or local /api proxy when appropriate", () => {
    assert.equal(
      resolveApiBase("https://custom.example.com/api/", "goal-tracker-xi-eight.vercel.app"),
      "https://custom.example.com/api"
    );
    assert.equal(resolveApiBase(undefined, "localhost"), "/api");
  });

  it("resolves WebSocket base to Render wss on Vercel deployments", () => {
    assert.equal(
      resolveWsBase("https://goal-tracker-5qvy.onrender.com/api"),
      "wss://goal-tracker-5qvy.onrender.com/api"
    );
    assert.equal(
      resolveWsBase("/api", {
        hostname: "goal-tracker-xi-eight.vercel.app",
        host: "goal-tracker-xi-eight.vercel.app",
        protocol: "https:",
      }),
      "wss://goal-tracker-5qvy.onrender.com/api"
    );
  });
});
