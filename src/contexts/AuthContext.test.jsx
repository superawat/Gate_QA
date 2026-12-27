/**
 * AuthContext.test.jsx
 * --------------------
 * Unit tests for AuthProvider, guest mode fallback,
 * Google OAuth trigger, sign-out safety, and sync scheduler.
 *
 * @vitest-environment jsdom
 */

import React from "react";
import { render, screen, act, waitFor } from "@testing-library/react";
import { describe, test, expect, beforeEach, vi } from "vitest";
import { AuthProvider, useAuth, isNonRetryableSyncError } from "./AuthContext";
import * as supabaseService from "../services/supabase";
import * as cloudSyncManager from "../utils/cloudSyncManager";

function TestConsumer() {
  const { user, session, loading, isSyncing, signInWithGoogle, signOut } = useAuth();
  return (
    <div>
      <div data-testid="loading">{String(loading)}</div>
      <div data-testid="user">{user ? user.email : "guest"}</div>
      <div data-testid="session">{session ? "has-session" : "no-session"}</div>
      <div data-testid="isSyncing">{String(isSyncing)}</div>
      <button onClick={signInWithGoogle}>Sign In</button>
      <button onClick={signOut}>Sign Out</button>
    </div>
  );
}

describe("AuthContext", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  test("falls back immediately to Guest Mode if Supabase client is missing", async () => {
    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue(null);

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });
    expect(screen.getByTestId("user").textContent).toBe("guest");
    expect(screen.getByTestId("session").textContent).toBe("no-session");
  });

  test("initializes existing active session and triggers sync on mount", async () => {
    const mockUser = { id: "user-123", email: "student@gateqa.in" };
    const mockSession = { user: mockUser, access_token: "fake-jwt" };

    const mockUnsubscribe = vi.fn();
    const mockGetSession = vi.fn().mockResolvedValue({
      data: { session: mockSession },
    });
    const mockOnAuthStateChange = vi.fn().mockReturnValue({
      data: { subscription: { unsubscribe: mockUnsubscribe } },
    });

    const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({
      success: true,
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: mockGetSession,
        onAuthStateChange: mockOnAuthStateChange,
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });

    expect(screen.getByTestId("user").textContent).toBe("student@gateqa.in");
    expect(screen.getByTestId("session").textContent).toBe("has-session");
    expect(mockSyncUserData).toHaveBeenCalledWith("user-123", { force: true });
  });

  test("does not schedule repeated syncs during the cooldown window", async () => {
    vi.useFakeTimers();
    const mockUser = { id: "user-123", email: "student@gateqa.in" };
    const mockSession = { user: mockUser, access_token: "fake-jwt" };
    const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData")
      .mockResolvedValue({ success: true });
    const mockGetSession = vi.fn().mockResolvedValue({
      data: { session: mockSession },
    });
    const mockOnAuthStateChange = vi.fn().mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: mockGetSession,
        onAuthStateChange: mockOnAuthStateChange,
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await waitFor(() => expect(mockSyncUserData).toHaveBeenCalledTimes(1));

    window.dispatchEvent(new CustomEvent("gateqa:sync-request"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(750);
    });

    expect(mockSyncUserData).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  test("calls signInWithOAuth on signInWithGoogle", async () => {
    const mockSignInWithOAuth = vi.fn().mockResolvedValue({ error: null });
    const mockGetSession = vi.fn().mockResolvedValue({ data: { session: null } });
    const mockOnAuthStateChange = vi.fn().mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: mockGetSession,
        onAuthStateChange: mockOnAuthStateChange,
        signInWithOAuth: mockSignInWithOAuth,
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });

    await act(async () => {
      screen.getByText("Sign In").click();
    });

    expect(mockSignInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "google",
      })
    );
  });

  test("calls signOut without erasing local guest data", async () => {
    localStorage.setItem("gate_qa_solved_questions", JSON.stringify({ "go:1": true }));
    vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({ success: true });
    const mockSignOut = vi.fn().mockResolvedValue({ error: null });
    const mockGetSession = vi.fn().mockResolvedValue({
      data: { session: { user: { id: "u-1" } } },
    });
    const mockOnAuthStateChange = vi.fn().mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: mockGetSession,
        onAuthStateChange: mockOnAuthStateChange,
        signOut: mockSignOut,
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading").textContent).toBe("false");
    });

    await act(async () => {
      screen.getByText("Sign Out").click();
    });

    expect(mockSignOut).toHaveBeenCalled();
    // Verify local storage is preserved!
    expect(localStorage.getItem("gate_qa_solved_questions")).not.toBeNull();
  });

  test("triggers sync on visibilitychange only when hidden and cooldown fulfilled", async () => {
    const originalVisibility = document.visibilityState;
    const realNow = Date.now;
    let mockTime = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => mockTime);

    try {
      const mockUser = { id: "user-123", email: "student@gateqa.in" };
      const mockSession = { user: mockUser, access_token: "fake-jwt" };
      const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({
        success: true,
      });
      vi.spyOn(cloudSyncManager, "isProgressDirty").mockReturnValue(true);

      const mockGetSession = vi.fn().mockResolvedValue({
        data: { session: mockSession },
      });
      const mockOnAuthStateChange = vi.fn().mockReturnValue({
        data: { subscription: { unsubscribe: vi.fn() } },
      });

      vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
        auth: {
          getSession: mockGetSession,
          onAuthStateChange: mockOnAuthStateChange,
        },
      });

      render(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(mockSyncUserData).toHaveBeenCalledWith("user-123", { force: true });
      });

      mockSyncUserData.mockClear();

      // Case 1: Tab reveal (visibilityState: "visible") -> should NOT sync
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(mockSyncUserData).not.toHaveBeenCalled();

      // Case 2: Tab hide (visibilityState: "hidden") but elapsed < 60s -> should NOT sync
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      mockTime += 30_000; // only 30s elapsed
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(mockSyncUserData).not.toHaveBeenCalled();

      // Case 3: Tab hide (visibilityState: "hidden") and elapsed >= 60s -> SHOULD sync!
      mockTime += 35_000; // total 65s elapsed
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });

      await waitFor(() => {
        expect(mockSyncUserData).toHaveBeenCalledWith("user-123", {});
      });
    } finally {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: originalVisibility,
      });
      vi.spyOn(Date, "now").mockImplementation(realNow);
    }
  });

  test("skips sync if Web Lock is held by another tab", async () => {
    const mockUser = { id: "user-123", email: "student@gateqa.in" };
    const mockSession = { user: mockUser, access_token: "fake-jwt" };
    const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({
      success: true,
    });
    vi.spyOn(cloudSyncManager, "isProgressDirty").mockReturnValue(true);

    const mockGetSession = vi.fn().mockResolvedValue({
      data: { session: mockSession },
    });
    const mockOnAuthStateChange = vi.fn().mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: mockGetSession,
        onAuthStateChange: mockOnAuthStateChange,
      },
    });

    // Mock navigator.locks to simulate contested lock (lock is null)
    const originalLocks = window.navigator.locks;
    Object.defineProperty(window.navigator, "locks", {
      configurable: true,
      value: {
        request: vi.fn().mockImplementation((name, options, cb) => cb(null)),
      },
    });

    try {
      render(
        <AuthProvider>
          <TestConsumer />
        </AuthProvider>
      );

      await waitFor(() => {
        expect(window.navigator.locks.request).toHaveBeenCalled();
      });

      // Because lock was null (held by peer tab), syncUserData was skipped!
      expect(mockSyncUserData).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window.navigator, "locks", {
        configurable: true,
        value: originalLocks,
      });
    }
  });

  test("respects 2-minute cooldown before firing routine sync request", async () => {
    vi.useFakeTimers();
    const mockUser = { id: "user-123", email: "student@gateqa.in" };
    const mockSession = { user: mockUser, access_token: "fake-jwt" };
    const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({
      success: true,
    });
    vi.spyOn(cloudSyncManager, "isProgressDirty").mockReturnValue(true);

    const mockGetSession = vi.fn().mockResolvedValue({
      data: { session: mockSession },
    });
    const mockOnAuthStateChange = vi.fn().mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: mockGetSession,
        onAuthStateChange: mockOnAuthStateChange,
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    // Initial mount sync
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mockSyncUserData).toHaveBeenCalledWith("user-123", { force: true });
    expect(mockSyncUserData).toHaveBeenCalledTimes(1);

    // Dispatch sync request at t=30s
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    window.dispatchEvent(new CustomEvent("gateqa:sync-request"));

    // At t=60s (elapsed 60s, cooldown remaining 60s), should NOT have synced again yet
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(mockSyncUserData).toHaveBeenCalledTimes(1);

    // At t=120s+ (elapsed 120s, cooldown fulfilled), syncUserData should now be called!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(65_000);
    });
    expect(mockSyncUserData).toHaveBeenCalledTimes(2);

    vi.useRealTimers();
  });

  test("coordinates with BroadcastChannel across tabs to avoid redundant syncs", async () => {
    class MockBroadcastChannel {
      static instances = [];
      constructor(name) {
        this.name = name;
        this.onmessage = null;
        MockBroadcastChannel.instances.push(this);
      }
      postMessage(data) {
        MockBroadcastChannel.instances.forEach((inst) => {
          if (inst !== this && inst.name === this.name && inst.onmessage) {
            inst.onmessage({ data });
          }
        });
      }
      close() {
        MockBroadcastChannel.instances = MockBroadcastChannel.instances.filter((inst) => inst !== this);
      }
    }
    window.BroadcastChannel = MockBroadcastChannel;

    vi.useFakeTimers();
    const mockUser = { id: "user-123", email: "student@gateqa.in" };
    const mockSession = { user: mockUser, access_token: "fake-jwt" };
    const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({
      success: true,
    });
    vi.spyOn(cloudSyncManager, "isProgressDirty").mockReturnValue(true);

    const mockGetSession = vi.fn().mockResolvedValue({
      data: { session: mockSession },
    });
    const mockOnAuthStateChange = vi.fn().mockReturnValue({
      data: { subscription: { unsubscribe: vi.fn() } },
    });

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: mockGetSession,
        onAuthStateChange: mockOnAuthStateChange,
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    // Initial mount sync
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mockSyncUserData).toHaveBeenCalledTimes(1);

    // Fast-forward past the 2-minute cooldown
    await act(async () => {
      await vi.advanceTimersByTimeAsync(121_000);
    });

    // Schedule a sync request (debounced 750ms)
    window.dispatchEvent(new CustomEvent("gateqa:sync-request"));

    // Tab B broadcasts sync-started
    const otherTab = new MockBroadcastChannel("gateqa_sync_channel");
    act(() => {
      otherTab.postMessage({ type: "sync-started", userId: "user-123" });
    });

    // Advance 1000ms - since Tab B reported sync-started, this tab should NOT trigger sync
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(mockSyncUserData).toHaveBeenCalledTimes(1);

    vi.useRealTimers();
    delete window.BroadcastChannel;
  });

  test("DEC-466: deduplicates SIGNED_IN event fired right after getSession on mount", async () => {
    const mockUser = { id: "user-dedupe", email: "student@gateqa.in" };
    const mockSession = { user: mockUser, access_token: "fake-jwt" };
    let authCallback = null;

    const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({
      success: true,
    });
    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: mockSession } }),
        onAuthStateChange: vi.fn((cb) => {
          authCallback = cb;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }),
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await waitFor(() => expect(mockSyncUserData).toHaveBeenCalledTimes(1));

    await act(async () => {
      authCallback?.("SIGNED_IN", mockSession);
    });

    expect(mockSyncUserData).toHaveBeenCalledTimes(1);
  });

  test("DEC-466: does not retry or loop after non-retryable sync errors (23514/42501)", async () => {
    vi.useFakeTimers();
    expect(isNonRetryableSyncError({ code: "23514" })).toBe(true);
    expect(isNonRetryableSyncError({ code: "42501" })).toBe(true);
    expect(isNonRetryableSyncError({ code: "PGRST303" })).toBe(false);
    expect(isNonRetryableSyncError(new TypeError("Failed to fetch"))).toBe(false);

    const mockUser = { id: "user-23514", email: "power@gateqa.in" };
    const mockSession = { user: mockUser, access_token: "fake-jwt" };
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mockSyncUserData = vi.spyOn(cloudSyncManager, "syncUserData").mockResolvedValue({
      success: false,
      error: { code: "23514", message: "check constraint violated" },
    });
    vi.spyOn(cloudSyncManager, "isProgressDirty").mockReturnValue(true);

    vi.spyOn(supabaseService, "supabase", "get").mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: mockSession } }),
        onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      },
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mockSyncUserData).toHaveBeenCalledTimes(1);

    // Wait through full exponential retry window (2s+4s+8s+16s) and fire sync-request
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    window.dispatchEvent(new CustomEvent("gateqa:sync-request"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(125_000);
    });

    expect(mockSyncUserData).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();

    vi.useRealTimers();
  });
});
