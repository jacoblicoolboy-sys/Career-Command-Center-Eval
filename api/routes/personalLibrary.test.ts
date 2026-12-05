import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPersonalLibraryRoutes } from "./personalLibrary";
import { MemoryLibraryRepository } from "../lib/personalLibraryStore";

process.env.PERSONAL_LIBRARY_ENCRYPTION_KEY = "test-library-key";

function cookieFrom(response: Response): string {
  const setCookie = response.headers.get("set-cookie") || "";
  return setCookie.split(";")[0];
}

function jsonHeaders(cookie = "", ip = "test-ip") {
  return { "Content-Type": "application/json", "x-forwarded-for": ip, ...(cookie ? { Cookie: cookie } : {}) };
}

describe("personal library security and records", () => {
  const repository = new MemoryLibraryRepository();
  const storage = {
    uploadFile: vi.fn(async () => ({ key: "personal-library/owner/file.pdf" })),
    getPresignedUrl: vi.fn(async () => ({ url: "https://signed.example/private?sig=secret" })),
    deleteFile: vi.fn(async () => true),
  };
  const aiComplete = vi.fn(async () => "一般性整理建议，请咨询专业医生。");
  const app = createPersonalLibraryRoutes({ repository, storage, sessionSecret: "test-session-secret", aiComplete });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks all record endpoints before unlock", async () => {
    const get = await app.request("/records");
    expect(get.status).toBe(401);
    const post = await app.request("/records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category: "other", title: "x" }) });
    expect(post.status).toBe(401);
    const ai = await app.request("/ai-advice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ category: "checkup", recordIds: ["x"] }) });
    expect(ai.status).toBe(401);
  });

  it("sets up password, unlocks, creates lists edits and deletes records", async () => {
    const weak = await app.request("/auth/setup", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ password: "short" }) });
    expect(weak.status).toBe(400);
    const setup = await app.request("/auth/setup", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ password: "library-pass-123" }) });
    expect(setup.status).toBe(200);
    const cookie = cookieFrom(setup);
    expect(cookie).toContain("personal_library_sid=");

    const created = await app.request("/records", {
      method: "POST", headers: jsonHeaders(cookie),
      body: JSON.stringify({ category: "education", title: "计算机本科", fields: { school: "示例大学", degree: "本科", startDate: "2018-09" } }),
    });
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { record: { id: string } };
    const id = createdBody.record.id;

    const list = await app.request("/records?category=education", { headers: { Cookie: cookie } });
    expect(list.status).toBe(200);
    const listBody = await list.json() as { records: Array<{ title: string }> };
    expect(listBody.records).toHaveLength(1);
    expect(listBody.records[0].title).toBe("计算机本科");

    const patched = await app.request(`/records/${id}`, {
      method: "PATCH", headers: jsonHeaders(cookie), body: JSON.stringify({ fields: { school: "示例大学", major: "软件工程" } }),
    });
    expect(patched.status).toBe(200);
    const patchedBody = await patched.json() as { record: { fields: Record<string, unknown> } };
    expect(patchedBody.record.fields.major).toBe("软件工程");

    const deleted = await app.request(`/records/${id}`, { method: "DELETE", headers: { Cookie: cookie } });
    expect(deleted.status).toBe(200);
    const after = await app.request("/records", { headers: { Cookie: cookie } });
    expect((await after.json() as { records: unknown[] }).records).toHaveLength(0);
  });

  it("isolates users A and B", async () => {
    const repo = new MemoryLibraryRepository();
    const appA = createPersonalLibraryRoutes({ repository: repo, sessionSecret: "shared-secret", userId: "user-a" });
    const appB = createPersonalLibraryRoutes({ repository: repo, sessionSecret: "shared-secret", userId: "user-b" });
    const setupA = await appA.request("/auth/setup", { method: "POST", headers: jsonHeaders("", "a-ip"), body: JSON.stringify({ password: "password-a-123" }) });
    const cookieA = cookieFrom(setupA);
    const setupB = await appB.request("/auth/setup", { method: "POST", headers: jsonHeaders("", "b-ip"), body: JSON.stringify({ password: "password-b-123" }) });
    const cookieB = cookieFrom(setupB);
    await appA.request("/records", { method: "POST", headers: jsonHeaders(cookieA, "a-ip"), body: JSON.stringify({ category: "vehicle", title: "A 的车" }) });
    await appB.request("/records", { method: "POST", headers: jsonHeaders(cookieB, "b-ip"), body: JSON.stringify({ category: "vehicle", title: "B 的车" }) });
    const listA = await appA.request("/records", { headers: { Cookie: cookieA, "x-forwarded-for": "a-ip" } });
    const listB = await appB.request("/records", { headers: { Cookie: cookieB, "x-forwarded-for": "b-ip" } });
    expect((await listA.json() as { records: Array<{ title: string }> }).records.map((r) => r.title)).toEqual(["A 的车"]);
    expect((await listB.json() as { records: Array<{ title: string }> }).records.map((r) => r.title)).toEqual(["B 的车"]);
  });

  it("rate limits repeated wrong passwords and supports lock", async () => {
    const repo = new MemoryLibraryRepository();
    const rateApp = createPersonalLibraryRoutes({ repository: repo, sessionSecret: "rate-secret" });
    await rateApp.request("/auth/setup", { method: "POST", headers: jsonHeaders("", "rate-ip"), body: JSON.stringify({ password: "correct-pass" }) });
    for (let i = 0; i < 5; i += 1) {
      const bad = await rateApp.request("/auth/unlock", { method: "POST", headers: jsonHeaders("", "rate-ip"), body: JSON.stringify({ password: "wrong" }) });
      expect(bad.status).toBe(401);
    }
    const limited = await rateApp.request("/auth/unlock", { method: "POST", headers: jsonHeaders("", "rate-ip"), body: JSON.stringify({ password: "correct-pass" }) });
    expect(limited.status).toBe(429);
  });

  it("authorizes attachments and returns signed URL only after ownership lookup", async () => {
    const repo = new MemoryLibraryRepository();
    const mockStorage = {
      uploadFile: vi.fn(async () => ({ key: "private-key" })),
      getPresignedUrl: vi.fn(async () => ({ url: "https://signed.example/x?sig=secret" })),
      deleteFile: vi.fn(async () => true),
    };
    const attachmentApp = createPersonalLibraryRoutes({ repository: repo, storage: mockStorage, sessionSecret: "att-secret" });
    const setup = await attachmentApp.request("/auth/setup", { method: "POST", headers: jsonHeaders("", "att-ip"), body: JSON.stringify({ password: "attachment-pass" }) });
    const cookie = cookieFrom(setup);
    const record = await attachmentApp.request("/records", { method: "POST", headers: jsonHeaders(cookie, "att-ip"), body: JSON.stringify({ category: "checkup", title: "体检报告" }) });
    const recordBody = await record.json() as { record: { id: string } };
    const form = new FormData();
    form.set("file", new File([new Uint8Array([1, 2, 3])], "checkup.pdf", { type: "application/pdf" }));
    form.set("recordId", recordBody.record.id);
    const upload = await attachmentApp.request("/attachments", { method: "POST", headers: { Cookie: cookie, "x-forwarded-for": "att-ip" }, body: form });
    expect(upload.status).toBe(201);
    const attachment = await upload.json() as { attachment: { id: string } };
    const url = await attachmentApp.request(`/attachments/${attachment.attachment.id}/url`, { headers: { Cookie: cookie, "x-forwarded-for": "att-ip" } });
    expect(url.status).toBe(200);
    expect((await url.json() as { url: string }).url).toContain("sig=secret");
    const forbidden = await attachmentApp.request(`/attachments/${attachment.attachment.id}/url`);
    expect(forbidden.status).toBe(401);
  });

  it("runs AI only for selected unlocked records and minimizes identity fields", async () => {
    const repo = new MemoryLibraryRepository();
    const ai = vi.fn(async () => "建议咨询医生");
    const aiApp = createPersonalLibraryRoutes({ repository: repo, sessionSecret: "ai-secret", aiComplete: ai as never });
    const setup = await aiApp.request("/auth/setup", { method: "POST", headers: jsonHeaders("", "ai-ip"), body: JSON.stringify({ password: "ai-pass-123" }) });
    const cookie = cookieFrom(setup);
    const created = await aiApp.request("/records", {
      method: "POST", headers: jsonHeaders(cookie, "ai-ip"),
      body: JSON.stringify({ category: "checkup", title: "年度体检", fields: { name: "张三", phone: "13800000000", systolic: 118, diastolic: 76, note: "轻度脂肪肝" } }),
    });
    const record = await created.json() as { record: { id: string } };
    const noSelection = await aiApp.request("/ai-advice", { method: "POST", headers: jsonHeaders(cookie, "ai-ip"), body: JSON.stringify({ category: "checkup", recordIds: [] }) });
    expect(noSelection.status).toBe(400);
    const advice = await aiApp.request("/ai-advice", { method: "POST", headers: jsonHeaders(cookie, "ai-ip"), body: JSON.stringify({ category: "checkup", recordIds: [record.record.id] }) });
    expect(advice.status).toBe(200);
    expect(ai).toHaveBeenCalledTimes(1);
    const sent = ((ai.mock.calls[0] as unknown[][])[0] as unknown as { records: Array<{ fields: Record<string, unknown> }> }).records[0];
    expect(JSON.stringify(sent)).not.toContain("张三");
    expect(JSON.stringify(sent)).not.toContain("13800000000");
    expect(sent.fields.systolic).toBe(118);
  });

  it("expires a 15-minute unlock session", async () => {
    let current = 1_000_000;
    const repo = new MemoryLibraryRepository();
    const shortApp = createPersonalLibraryRoutes({ repository: repo, sessionSecret: "expiry-secret", now: () => current });
    const setup = await shortApp.request("/auth/setup", { method: "POST", headers: jsonHeaders(), body: JSON.stringify({ password: "expiry-pass" }) });
    const cookie = cookieFrom(setup);
    current += 16 * 60 * 1000;
    const response = await shortApp.request("/records", { headers: { Cookie: cookie } });
    expect(response.status).toBe(401);
  });
});
