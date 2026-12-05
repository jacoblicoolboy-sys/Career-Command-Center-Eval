import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const items = new Map<string, { id: string; ownerId: string; type: string; dataEncrypted: string; createdAt: string; updatedAt: string }>();
  const attachments = new Map<string, { id: string; ownerId: string; itemId: string; storageKey: string; fileName: string; contentType: string; size: number; kind: string; createdAt: string }>();
  const access = new Map<string, { ownerId: string; passwordHash: string; failedAttempts: number; lockedUntil: string | null }>();
  const sessions = new Map<string, { ownerId: string; sessionHash: string; expiresAt: string }>();
  return { items, attachments, access, sessions };
});

vi.mock("../lib/profileLibraryAccess", () => {
  class ProfileAccessError extends Error {
    status: number;
    code: string;
    constructor(code: string, message: string, status = 401) {
      super(message);
      this.code = code;
      this.status = status;
    }
  }
  return {
  ProfileAccessError,
  resolveProfileOwner: vi.fn(async (c: { req: { header: (name: string) => string | undefined } }) => ({ ownerId: c.req.header("x-test-owner") || "platform:single", userId: null })),
  requireUnlockedProfile: vi.fn(async (c: { req: { header: (name: string) => string | undefined } }) => {
    if (c.req.header("x-test-unlocked") !== "1") throw new ProfileAccessError("PROFILE_LOCKED", "未解锁", 401);
    return { ownerId: c.req.header("x-test-owner") || "platform:single", userId: null, sessionHash: "session" };
  }),
  hashProfilePassword: vi.fn(async (password: string) => `mock-hash:${password}`),
  checkProfilePasswordAttempt: vi.fn(async () => ({ ok: true })),
  issueProfileSession: vi.fn(async () => ({ expiresAt: "2026-12-05T12:15:00.000Z" })),
  revokeCurrentProfileSession: vi.fn(async () => undefined),
  clearProfileSessionCookie: vi.fn(),
  profileTokenHash: (token: string) => token,
  };
});

vi.mock("../queries/profileLibrary", () => ({
  getProfileAccess: vi.fn(async (ownerId: string) => state.access.get(ownerId) || null),
  saveProfilePassword: vi.fn(async (ownerId: string, hash: string) => { state.access.set(ownerId, { ownerId, passwordHash: hash, failedAttempts: 0, lockedUntil: null }); }),
  recordProfileFailure: vi.fn(async () => undefined),
  resetProfileFailures: vi.fn(async () => undefined),
  createProfileSession: vi.fn(async (ownerId: string, sessionHash: string, expiresAt: Date) => { state.sessions.set(`${ownerId}:${sessionHash}`, { ownerId, sessionHash, expiresAt: expiresAt.toISOString() }); }),
  findProfileSession: vi.fn(async (ownerId: string, sessionHash: string) => state.sessions.get(`${ownerId}:${sessionHash}`) || null),
  revokeProfileSession: vi.fn(async () => undefined),
  listProfileItems: vi.fn(async (ownerId: string, type?: string) => [...state.items.values()].filter((row) => row.ownerId === ownerId && (!type || row.type === type))),
  getProfileItem: vi.fn(async (ownerId: string, id: string) => [...state.items.values()].find((row) => row.ownerId === ownerId && row.id === id) || null),
  insertProfileItem: vi.fn(async (ownerId: string, item: { id: string; type: string; encrypted: string }) => { state.items.set(item.id, { id: item.id, ownerId, type: item.type, dataEncrypted: item.encrypted, createdAt: "2026-12-05T12:00:00.000Z", updatedAt: "2026-12-05T12:00:00.000Z" }); }),
  updateProfileItem: vi.fn(async (ownerId: string, id: string, type: string, encrypted: string) => { const row = [...state.items.values()].find((entry) => entry.ownerId === ownerId && entry.id === id); if (!row) return false; row.type = type; row.dataEncrypted = encrypted; return true; }),
  deleteProfileItem: vi.fn(async (ownerId: string, id: string) => { const row = [...state.items.values()].find((entry) => entry.ownerId === ownerId && entry.id === id); if (!row) return false; state.items.delete(id); return true; }),
  listProfileAttachments: vi.fn(async (ownerId: string, itemId?: string) => [...state.attachments.values()].filter((row) => row.ownerId === ownerId && (!itemId || row.itemId === itemId))),
  getProfileAttachment: vi.fn(async (ownerId: string, id: string) => [...state.attachments.values()].find((row) => row.ownerId === ownerId && row.id === id) || null),
  insertProfileAttachment: vi.fn(async (ownerId: string, row: Omit<{ id: string; ownerId: string; itemId: string; storageKey: string; fileName: string; contentType: string; size: number; kind: string; createdAt: string }, "ownerId" | "createdAt">) => { state.attachments.set(row.id, { ...row, ownerId, createdAt: "2026-12-05T12:00:00.000Z" }); }),
  deleteProfileAttachmentRow: vi.fn(async (ownerId: string, id: string) => { const row = [...state.attachments.values()].find((entry) => entry.ownerId === ownerId && entry.id === id); if (!row) return false; state.attachments.delete(id); return true; }),
}));

vi.mock("../lib/storage", () => ({
  StorageError: class StorageError extends Error { code = "STORAGE_UPSTREAM_ERROR"; },
  storage: {
    uploadFile: vi.fn(async () => ({ key: "profile/test/uploaded.pdf", fileName: "uploaded.pdf", size: 3, contentType: "application/pdf", reviewStatus: "active" })),
    deleteFile: vi.fn(async () => true),
    getPresignedUrl: vi.fn(async () => ({ url: "https://signed.example/attachment", expireTime: "2026-12-05T12:10:00Z" })),
    readFile: vi.fn(async () => new Uint8Array([1, 2, 3])),
  },
}));

vi.mock("./ai", () => ({
  aiConfig: vi.fn(() => ({ baseUrl: "https://ai.example/v1", apiKey: "mock-key", model: "mock-model" })),
}));

import { profileLibraryRoutes } from "./profileLibrary";

const oldKey = process.env.PROFILE_LIBRARY_ENCRYPTION_KEY;

beforeAll(() => { process.env.PROFILE_LIBRARY_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef".repeat(2); });
afterAll(() => { if (oldKey === undefined) delete process.env.PROFILE_LIBRARY_ENCRYPTION_KEY; else process.env.PROFILE_LIBRARY_ENCRYPTION_KEY = oldKey; });

beforeEach(() => {
  state.items.clear();
  state.attachments.clear();
  state.access.clear();
  state.sessions.clear();
});

const unlocked = { "x-test-owner": "user:A", "x-test-unlocked": "1", "Content-Type": "application/json" };

function request(path: string, init?: RequestInit) {
  return profileLibraryRoutes.request(path, init);
}

describe("personal profile library API security and CRUD", () => {
  it("returns 401 for any data route without unlock and supports status/password setup", async () => {
    const locked = await request("/items?type=education", { headers: { "x-test-owner": "user:A" } });
    expect(locked.status).toBe(401);
    const lockedAi = await request("/ai/advice", {
      method: "POST", headers: { "x-test-owner": "user:A", "Content-Type": "application/json" },
      body: JSON.stringify({ itemIds: ["none"] }),
    });
    expect(lockedAi.status).toBe(401);
    const status = await request("/status", { headers: { "x-test-owner": "user:A" } });
    expect(status.status).toBe(200);
    expect((await status.json() as { hasPassword: boolean }).hasPassword).toBe(false);
    const setup = await request("/password", {
      method: "POST", headers: { "x-test-owner": "user:A", "Content-Type": "application/json" },
      body: JSON.stringify({ password: "long-password" }),
    });
    expect(setup.status).toBe(200);
    expect((await setup.json() as { unlocked: boolean }).unlocked).toBe(true);
    const after = await request("/status", { headers: { "x-test-owner": "user:A" } });
    expect((await after.json() as { hasPassword: boolean }).hasPassword).toBe(true);
  });

  it("isolates owners and enforces ownership on edit, delete, attachment and AI", async () => {
    const create = await request("/items", {
      method: "POST", headers: unlocked,
      body: JSON.stringify({ type: "education", data: { school: "示例大学", major: "产品设计" } }),
    });
    expect(create.status).toBe(201);
    const created = await create.json() as { item: { id: string } };
    const listA = await request("/items?type=education", { headers: { "x-test-owner": "user:A", "x-test-unlocked": "1" } });
    expect((await listA.json() as { items: unknown[] }).items).toHaveLength(1);
    const listB = await request("/items?type=education", { headers: { "x-test-owner": "user:B", "x-test-unlocked": "1" } });
    expect((await listB.json() as { items: unknown[] }).items).toHaveLength(0);
    const editB = await request(`/items/${created.item.id}`, {
      method: "PATCH", headers: { "x-test-owner": "user:B", "x-test-unlocked": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ type: "education", data: { school: "越权修改" } }),
    });
    expect(editB.status).toBe(404);
    const deleteB = await request(`/items/${created.item.id}`, { method: "DELETE", headers: { "x-test-owner": "user:B", "x-test-unlocked": "1" } });
    expect(deleteB.status).toBe(404);
    const editA = await request(`/items/${created.item.id}`, {
      method: "PATCH", headers: unlocked,
      body: JSON.stringify({ type: "education", data: { school: "更新后的大学" } }),
    });
    expect(editA.status).toBe(200);
    expect((await editA.json() as { item: { title: string } }).item.title).toContain("更新后的大学");
  });

  it("validates fields and encrypts records at rest", async () => {
    const invalid = await request("/items", {
      method: "POST", headers: unlocked,
      body: JSON.stringify({ type: "body", data: { measuredAt: "2026/12/05" } }),
    });
    expect(invalid.status).toBe(400);
    const created = await request("/items", {
      method: "POST", headers: unlocked,
      body: JSON.stringify({ type: "body", data: { measuredAt: "2026-12-05", heightCm: "175", weightKg: "68.5", notes: "仿真备注" } }),
    });
    expect(created.status).toBe(201);
    const stored = [...state.items.values()][0];
    expect(stored.dataEncrypted.startsWith("v1.")).toBe(true);
    expect(stored.dataEncrypted).not.toContain("68.5");
  });

  it("uploads only private, validated attachments and enforces owner on signed URL", async () => {
    const created = await request("/items", {
      method: "POST", headers: unlocked,
      body: JSON.stringify({ type: "checkup", data: { reportName: "年度体检", checkDate: "2026-12-01", notes: "仿真" } }),
    });
    const item = (await created.json() as { item: { id: string } }).item;
    const form = new FormData();
    form.append("file", new File([new Uint8Array([1, 2, 3])], "报告.pdf", { type: "application/pdf" }));
    const upload = await request(`/items/${item.id}/attachments`, { method: "POST", headers: { "x-test-owner": "user:A", "x-test-unlocked": "1" }, body: form });
    expect(upload.status).toBe(201);
    const attachment = (await upload.json() as { attachment: { id: string } }).attachment;
    const urlA = await request(`/attachments/${attachment.id}/url`, { headers: { "x-test-owner": "user:A", "x-test-unlocked": "1" } });
    expect(urlA.status).toBe(200);
    expect((await urlA.json() as { url: string }).url).toContain("https://");
    const urlB = await request(`/attachments/${attachment.id}/url`, { headers: { "x-test-owner": "user:B", "x-test-unlocked": "1" } });
    expect(urlB.status).toBe(404);
    const invalidForm = new FormData();
    invalidForm.append("file", new File(["executable"], "bad.exe", { type: "application/x-msdownload" }));
    const invalid = await request(`/items/${item.id}/attachments`, { method: "POST", headers: { "x-test-owner": "user:A", "x-test-unlocked": "1" }, body: invalidForm });
    expect(invalid.status).toBe(415);
    const deleted = await request(`/items/${item.id}`, { method: "DELETE", headers: { "x-test-owner": "user:A", "x-test-unlocked": "1" } });
    expect(deleted.status).toBe(200);
    const afterDelete = await request("/items?type=checkup", { headers: { "x-test-owner": "user:A", "x-test-unlocked": "1" } });
    expect((await afterDelete.json() as { items: unknown[] }).items).toHaveLength(0);
  });

  it("sends only selected, redacted fields to AI and keeps advice read-only", async () => {
    const first = await request("/items", {
      method: "POST", headers: unlocked,
      body: JSON.stringify({ type: "body", data: { measuredAt: "2026-12-01", heightCm: "175", weightKg: "68", notes: "手机号 13812345678" } }),
    });
    const item = (await first.json() as { item: { id: string } }).item;
    const unselected = await request("/items", {
      method: "POST", headers: unlocked,
      body: JSON.stringify({ type: "body", data: { measuredAt: "2026-11-01", heightCm: "170", notes: "未选择资料" } }),
    });
    await unselected.json();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ summary: "记录稳定", keyPoints: ["体重记录"], suggestions: ["继续记录"], disclaimer: "信息整理建议" }) } }],
    }), { status: 200 }));
    try {
      const response = await request("/ai/advice", { method: "POST", headers: unlocked, body: JSON.stringify({ itemIds: [item.id] }) });
      expect(response.status).toBe(200);
      const data = await response.json() as { advice: { summary: string; disclaimer: string } };
      expect(data.advice.summary).toBe("记录稳定");
      const sent = String((fetchMock.mock.calls[0]?.[1]?.body || ""));
      expect(sent).not.toContain("13812345678");
      expect(sent).not.toContain("未选择资料");
      expect(sent).toContain("175");
    } finally { fetchMock.mockRestore(); }
  });

  it("fails safely when the encryption key is missing", async () => {
    process.env.PROFILE_LIBRARY_ENCRYPTION_KEY = "";
    const response = await request("/items", {
      method: "POST", headers: unlocked,
      body: JSON.stringify({ type: "other", data: { category: "测试", body: "不会明文保存" } }),
    });
    expect(response.status).toBe(503);
    expect((await response.json() as { code: string }).code).toContain("PROFILE_KEY");
  });
});
