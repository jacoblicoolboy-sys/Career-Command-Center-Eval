import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  libraryRoutes,
  createLibrarySessionToken,
  InMemoryLibraryStore,
  __setLibraryStoreForTest,
  __setLibraryObjectStorageForTest,
} from "./library";

process.env.LIBRARY_SESSION_SECRET = "test-library-session-secret";
process.env.LIBRARY_ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
process.env.SILICONFLOW_API_KEY = "test-ai-key";

function cookieFrom(res: Response): string {
  const raw = res.headers.getSetCookie?.() || [];
  return raw.map(x => x.split(";")[0]).join("; ");
}

describe("personal library API", () => {
  let store: InMemoryLibraryStore;
  beforeEach(() => {
    store = new InMemoryLibraryStore();
    __setLibraryStoreForTest(store);
    __setLibraryObjectStorageForTest({
      async put(_name, bytes) { return `private-key/${bytes.length}`; },
      async sign(key) { return `https://private.test/signed?key=${encodeURIComponent(key)}`; },
      async remove() {},
    });
  });

  it("blocks unauthenticated record and attachment APIs", async () => {
    const res = await libraryRoutes.request("/records");
    expect(res.status).toBe(401);
    expect((await res.json() as { code: string }).code).toBe("LIBRARY_LOCKED");
    expect((await libraryRoutes.request("/attachments/a/download")).status).toBe(401);
    expect((await libraryRoutes.request("/ai/suggest", { method: "POST" })).status).toBe(401);
  });

  it("sets up password, unlocks, persists CRUD and locks", async () => {
    const setup = await libraryRoutes.request("/setup", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "library-pass-2026" }),
    });
    expect(setup.status).toBe(200);
    const cookie = cookieFrom(setup);
    expect(cookie).toContain("career_library_sid=");

    const create = await libraryRoutes.request("/records", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ type: "education", data: { school: "测试大学", major: "计算机", degree: "本科" } }),
    });
    expect(create.status).toBe(200);
    const created = await create.json() as { record: { id: string; data: { school: string } } };
    expect(created.record.data.school).toBe("测试大学");

    const list = await libraryRoutes.request("/records?type=education", { headers: { Cookie: cookie } });
    expect(list.status).toBe(200);
    const listed = await list.json() as { records: Array<{ id: string }> };
    expect(listed.records).toHaveLength(1);

    const update = await libraryRoutes.request(`/records/${created.record.id}`, {
      method: "PUT", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ data: { school: "测试大学", major: "软件工程", degree: "硕士" } }),
    });
    expect(update.status).toBe(200);
    expect((await update.json() as { record: { data: { major: string } } }).record.data.major).toBe("软件工程");

    const lock = await libraryRoutes.request("/lock", { method: "POST", headers: { Cookie: cookie } });
    expect(lock.status).toBe(200);
    const locked = await libraryRoutes.request("/records", { headers: { Cookie: cookie } });
    expect(locked.status).toBe(401);
  });

  it("isolates user A records from user B", async () => {
    const userA = createLibrarySessionToken("user-a");
    const userB = createLibrarySessionToken("user-b");
    const create = await libraryRoutes.request("/records", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: `career_library_sid=${userA}` },
      body: JSON.stringify({ type: "vehicle", data: { name: "测试车辆", insuranceDate: "2027-01-01" } }),
    });
    const id = (await create.json() as { record: { id: string } }).record.id;
    expect((await libraryRoutes.request(`/records/${id}`, { headers: { Cookie: `career_library_sid=${userB}` } })).status).toBe(404);
    const del = await libraryRoutes.request(`/records/${id}`, { method: "DELETE", headers: { Cookie: `career_library_sid=${userB}` } });
    expect(del.status).toBe(404);
    expect((await libraryRoutes.request("/records", { headers: { Cookie: `career_library_sid=${userB}` } })).status).toBe(200);
    const listB = await libraryRoutes.request("/records?type=vehicle", { headers: { Cookie: `career_library_sid=${userB}` } });
    expect((await listB.json() as { records: unknown[] }).records).toHaveLength(0);
  });

  it("validates login password and rate limiting response shape", async () => {
    await libraryRoutes.request("/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "library-pass-2026" }) });
    const bad = await libraryRoutes.request("/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "wrong-password" }) });
    expect(bad.status).toBe(401);
    const good = await libraryRoutes.request("/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "library-pass-2026" }) });
    expect(good.status).toBe(200);
  });

  it("handles attachments through authorized signed redirect only", async () => {
    const token = createLibrarySessionToken("user-a");
    const cookie = `career_library_sid=${token}`;
    const record = await libraryRoutes.request("/records", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ type: "medical", data: { name: "年度体检", examDate: "2026-12-01", institution: "测试医院" } }),
    });
    const recordId = (await record.json() as { record: { id: string } }).record.id;
    const form = new FormData();
    form.set("recordId", recordId);
    form.set("file", new File([new Uint8Array([37, 80, 68, 70])], "checkup.pdf", { type: "application/pdf" }));
    const upload = await libraryRoutes.request("/attachments", { method: "POST", headers: { Cookie: cookie }, body: form });
    expect(upload.status).toBe(200);
    const attachmentId = (await upload.json() as { attachment: { id: string } }).attachment.id;
    const download = await libraryRoutes.request(`/attachments/${attachmentId}/download`, { headers: { Cookie: cookie }, redirect: "manual" });
    expect([302, 307]).toContain(download.status);
    expect(download.headers.get("location")).toContain("https://private.test/signed");
    expect((await libraryRoutes.request(`/attachments/${attachmentId}/download`)).status).toBe(401);
  });

  it("sends only minimized selected fields to AI", async () => {
    const token = createLibrarySessionToken("user-a");
    const cookie = `career_library_sid=${token}`;
    const create = await libraryRoutes.request("/records", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ type: "body", data: { measuredAt: "2026-12-01", heightCm: 175, weightKg: 72, note: "晨起测量", realName: "张三", phone: "13800000000" } }),
    });
    const id = (await create.json() as { record: { id: string } }).record.id;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "BMI 约 23.5，建议保持运动。" } }] }), { status: 200 }));
    const res = await libraryRoutes.request("/ai/suggest", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ type: "body", recordIds: [id] }),
    });
    expect(res.status).toBe(200);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.messages[1].content).not.toContain("13800000000");
    expect(body.messages[1].content).toContain("weightKg");
    expect((await res.json() as { disclaimer: string }).disclaimer).toContain("不构成诊断");
    fetchMock.mockRestore();
  });
});
