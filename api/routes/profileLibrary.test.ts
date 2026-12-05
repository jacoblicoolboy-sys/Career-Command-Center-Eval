import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProfileAttachment, ProfileItem, ProfileType } from "@contracts/profileLibrary";
import type { ProfileRepository, ProfileSecurityState } from "../lib/profileStore";

const modelMocks = vi.hoisted(() => ({
  loadModelSettings: vi.fn(async () => undefined),
  getFeatureConfig: vi.fn(() => ({ baseUrl: "https://model.test/v1", model: "fixture-model", apiKey: "fixture-key" })),
}));
vi.mock("../lib/modelSettingsStore", () => modelMocks);

import { createProfileLibraryRoutes } from "./profileLibrary";

type StoredItem = ProfileItem & { requestId: string };
type StoredAttachment = ProfileAttachment & { storageKey: string };

class MemoryRepository implements ProfileRepository {
  security = new Map<string, ProfileSecurityState>();
  items = new Map<string, StoredItem[]>();
  attachments = new Map<string, StoredAttachment>();
  counter = 0;

  async getSecurity(userId: string) { return this.security.get(userId) || null; }
  async saveSecurity(userId: string, state: ProfileSecurityState) { this.security.set(userId, { ...state }); }
  async listItems(userId: string, type?: ProfileType) { return (this.items.get(userId) || []).filter(item => !type || item.type === type); }
  async getItem(userId: string, id: string) { return (this.items.get(userId) || []).find(item => item.id === id) || null; }
  async findByRequest(userId: string, requestId: string) { return (this.items.get(userId) || []).find(item => item.requestId === requestId) || null; }
  async createItem(userId: string, type: ProfileType, payload: Record<string, unknown>, requestId: string) {
    const duplicate = await this.findByRequest(userId, requestId);
    if (duplicate) return duplicate;
    const item: StoredItem = { id: `item-${++this.counter}`, type, payload, requestId, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.items.set(userId, [item, ...(this.items.get(userId) || [])]);
    return item;
  }
  async updateItem(userId: string, id: string, payload: Record<string, unknown>) {
    const item = await this.getItem(userId, id);
    if (!item) return null;
    item.payload = payload;
    item.updatedAt = new Date().toISOString();
    return item;
  }
  async deleteItem(userId: string, id: string) {
    this.items.set(userId, (this.items.get(userId) || []).filter(item => item.id !== id));
    return true;
  }
  async listAttachments(userId: string, itemId: string) {
    return [...this.attachments.values()].filter(attachment => attachment.itemId === itemId && (this.items.get(userId) || []).some(item => item.id === itemId));
  }
  async getAttachment(userId: string, id: string) {
    const attachment = this.attachments.get(id);
    return attachment && (this.items.get(userId) || []).some(item => item.id === attachment.itemId) ? attachment : null;
  }
  async addAttachment(_userId: string, itemId: string, input: { name: string; storageKey: string; contentType: string; size: number }) {
    const attachment: StoredAttachment = { id: `attachment-${this.attachments.size + 1}`, itemId, createdAt: new Date().toISOString(), ...input };
    this.attachments.set(attachment.id, attachment);
    return attachment;
  }
  async deleteAttachment(_userId: string, id: string) { this.attachments.delete(id); return true; }
}

class MemoryObjectStore {
  files = new Map<string, Uint8Array>();
  deleted: string[] = [];
  failUpload = false;
  async uploadFile(input: { fileName: string; fileContent: Uint8Array; contentType: string }) {
    if (this.failUpload) throw Object.assign(new Error("对象存储不可用"), { status: 503 });
    this.files.set(input.fileName, input.fileContent);
    return { key: input.fileName };
  }
  async getPresignedUrl(input: { key: string }) {
    if (!this.files.has(input.key)) throw new Error("附件不存在");
    return { url: `https://storage.test/signed/${encodeURIComponent(input.key)}?expires=60`, expireTime: "2026-12-05T12:01:00Z" };
  }
  async deleteFile(input: { fileKey: string }) { this.deleted.push(input.fileKey); this.files.delete(input.fileKey); return true; }
}

const payloads: Record<ProfileType, Record<string, unknown>> = {
  education: { school: "仿真大学", major: "计算机科学", degree: "本科", diploma: "学士", startDate: "2020-09-01", endDate: "2024-06-30", note: "初始" },
  body: { heightCm: 172, weightKg: 65, measuredAt: "2026-12-01", note: "初始" },
  medical: { name: "年度体检", checkedAt: "2026-11-01", organization: "仿真体检中心", note: "手机号13800138000", metrics: [{ name: "收缩压", value: "120", unit: "mmHg", reference: "90-120" }] },
  vehicle: { name: "仿真车型", purchasedAt: "2024-01-01", insuredAt: "2026-01-01", inspectionAt: "2026-06-01", note: "初始" },
  other: { title: "仿真资料", category: "测试", detail: "初始" },
};

describe("profile library routes with contract doubles", () => {
  let repository: MemoryRepository;
  let objectStore: MemoryObjectStore;
  let app: ReturnType<typeof createProfileLibraryRoutes>;
  let now: number;
  let cookie: string;
  let aiFetch: ReturnType<typeof vi.fn>;
  const originalKey = process.env.PROFILE_DATA_KEY;
  const originalSecret = process.env.PROFILE_SESSION_SECRET;

  beforeEach(() => {
    process.env.PROFILE_DATA_KEY = Buffer.alloc(32, 5).toString("base64");
    process.env.PROFILE_SESSION_SECRET = "profile-route-test-secret";
    repository = new MemoryRepository();
    objectStore = new MemoryObjectStore();
    now = Date.parse("2026-12-05T12:00:00Z");
    cookie = "";
    aiFetch = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify({ summary: "一般性建议", advice: ["咨询专业人员"] }) } }] }));
    app = createProfileLibraryRoutes({
      repository,
      objectStore,
      accountResolver: async c => c.req.header("x-test-account") || null,
      now: () => now,
      fetchImpl: aiFetch as unknown as typeof fetch,
    });
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.PROFILE_DATA_KEY; else process.env.PROFILE_DATA_KEY = originalKey;
    if (originalSecret === undefined) delete process.env.PROFILE_SESSION_SECRET; else process.env.PROFILE_SESSION_SECRET = originalSecret;
  });

  async function call(path: string, options: { method?: string; body?: unknown; account?: string; form?: FormData } = {}) {
    const headers = new Headers();
    if (options.account !== "") headers.set("x-test-account", options.account || "A");
    if (cookie) headers.set("cookie", cookie);
    let body: string | FormData | undefined;
    if (options.form) body = options.form;
    else if (options.body !== undefined) { headers.set("content-type", "application/json"); body = JSON.stringify(options.body); }
    const response = await app.request(path, { method: options.method || (options.body !== undefined || options.form ? "POST" : "GET"), headers, body });
    const setCookie = response.headers.get("set-cookie") || "";
    if (setCookie.includes("career_profile_unlock=") && !setCookie.includes("Max-Age=0")) cookie = setCookie.split(";", 1)[0];
    if (setCookie.includes("career_profile_unlock=") && setCookie.includes("Max-Age=0")) cookie = "";
    return response;
  }

  async function setup(account = "A") {
    const response = await call("/setup", { body: { password: "profile-password-123" }, account });
    expect(response.status).toBe(200);
    const setCookie = response.headers.get("set-cookie") || "";
    cookie = setCookie.split(";", 1)[0];
    expect(cookie).toContain("career_profile_unlock=");
    expect(setCookie).toContain("HttpOnly");
    return response;
  }

  it("requires a main account and unlocked session for every data route", async () => {
    expect((await call("/items/education", { account: "" })).status).toBe(401);
    expect((await call("/items/education")).status).toBe(403);
    expect((await call("/attachments/any/url")).status).toBe(403);
    expect((await call("/ai/advice", { body: { type: "body", itemIds: ["any"] } })).status).toBe(403);
    expect(aiFetch).not.toHaveBeenCalled();
  });

  it("sets a bcrypt password and restores all five profile types through CRUD", async () => {
    await setup();
    expect(repository.security.get("A")?.passwordHash).not.toContain("profile-password-123");
    expect(repository.security.get("A")?.passwordHash.startsWith("$2")).toBe(true);
    for (const type of Object.keys(payloads) as ProfileType[]) {
      const created = await call(`/items/${type}`, { body: { payload: payloads[type], requestId: `request-${type}-1` } });
      expect(created.status).toBe(201);
      const createdData = await created.json() as { item: ProfileItem };
      const duplicate = await call(`/items/${type}`, { body: { payload: payloads[type], requestId: `request-${type}-1` } });
      expect((await duplicate.json() as { deduplicated: boolean }).deduplicated).toBe(true);
      expect((await call(`/items/${type}`)).status).toBe(200);
      expect(repository.items.get("A")?.filter(item => item.type === type)).toHaveLength(1);
      const updatedPayload = type === "other" ? { ...payloads[type], detail: "更新后" } : { ...payloads[type], note: "更新后" };
      expect((await call(`/items/${type}/${createdData.item.id}`, { method: "PATCH", body: { payload: updatedPayload } })).status).toBe(200);
      expect((await call(`/items/${type}/${createdData.item.id}`, { method: "DELETE" })).status).toBe(200);
      expect(repository.items.get("A")?.filter(item => item.type === type)).toHaveLength(0);
    }
  });

  it("rate limits wrong passwords, expires sessions and supports active lock", async () => {
    await setup();
    cookie = "";
    for (let attempt = 1; attempt <= 4; attempt += 1) expect((await call("/unlock", { body: { password: "wrong-password-123" } })).status).toBe(401);
    expect((await call("/unlock", { body: { password: "wrong-password-123" } })).status).toBe(429);
    expect((await call("/unlock", { body: { password: "profile-password-123" } })).status).toBe(429);
    now += 5 * 60_000 + 1;
    await call("/unlock", { body: { password: "profile-password-123" } });
    expect((await call("/items/body")).status).toBe(200);
    now += 16 * 60_000;
    expect((await call("/items/body")).status).toBe(403);
    await call("/unlock", { body: { password: "profile-password-123" } });
    expect((await call("/lock", { method: "POST" })).status).toBe(200);
    expect((await call("/items/body")).status).toBe(403);
  });

  it("prevents user B from reading user A items or attachments", async () => {
    await setup("A");
    const created = await call("/items/medical", { body: { payload: payloads.medical, requestId: "request-medical-owner" }, account: "A" });
    const { item } = await created.json() as { item: ProfileItem };
    const form = new FormData();
    form.append("file", new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "fixture.pdf", { type: "application/pdf" }));
    const uploaded = await call(`/items/medical/${item.id}/attachments`, { form, account: "A" });
    const { attachment } = await uploaded.json() as { attachment: ProfileAttachment };
    const cookieA = cookie;
    await setup("B");
    expect((await call("/items/medical", { account: "B" })).status).toBe(200);
    expect((await call(`/items/medical/${item.id}`, { method: "PATCH", body: { payload: payloads.medical }, account: "B" })).status).toBe(404);
    expect((await call(`/attachments/${attachment.id}/url`, { account: "B" })).status).toBe(404);
    expect(aiFetch).not.toHaveBeenCalled();
    cookie = cookieA;
    expect((await call(`/attachments/${attachment.id}/url`, { account: "A" })).status).toBe(200);
  });

  it("validates attachment bytes, returns only signed URLs and deletes objects with items", async () => {
    await setup();
    const created = await call("/items/education", { body: { payload: payloads.education, requestId: "request-education-file" } });
    const { item } = await created.json() as { item: ProfileItem };
    const invalid = new FormData();
    invalid.append("file", new File(["not a pdf"], "fake.pdf", { type: "application/pdf" }));
    expect((await call(`/items/education/${item.id}/attachments`, { form: invalid })).status).toBe(400);
    const valid = new FormData();
    valid.append("file", new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "fixture.pdf", { type: "application/pdf" }));
    const uploaded = await call(`/items/education/${item.id}/attachments`, { form: valid });
    expect(uploaded.status).toBe(201);
    const data = await uploaded.json() as { attachment: ProfileAttachment & { storageKey?: string } };
    expect(data.attachment.storageKey).toBeUndefined();
    const urlResponse = await call(`/attachments/${data.attachment.id}/url`);
    const signed = await urlResponse.json() as { url: string; expireTime: string };
    expect(signed.url).toContain("expires=60");
    expect(signed.expireTime).toBeTruthy();
    expect((await call(`/items/education/${item.id}`, { method: "DELETE" })).status).toBe(200);
    expect(objectStore.deleted.length).toBe(1);
  });

  it("fails closed for storage failures and missing encryption keys", async () => {
    await setup();
    const created = await call("/items/other", { body: { payload: payloads.other, requestId: "request-other-file" } });
    const { item } = await created.json() as { item: ProfileItem };
    objectStore.failUpload = true;
    const form = new FormData();
    form.append("file", new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], "fixture.pdf", { type: "application/pdf" }));
    expect((await call(`/items/other/${item.id}/attachments`, { form })).status).toBe(503);
    expect(repository.attachments.size).toBe(0);
    process.env.PROFILE_DATA_KEY = "invalid";
    const response = await call("/items/other");
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("仿真资料");
  });

  it("sends only selected minimized records to AI and preserves items on AI failure", async () => {
    await setup();
    const first = await call("/items/body", { body: { payload: payloads.body, requestId: "request-body-1" } });
    const second = await call("/items/body", { body: { payload: { ...payloads.body, measuredAt: "2026-12-02", note: "详细地址不应发送" }, requestId: "request-body-2" } });
    const firstItem = (await first.json() as { item: ProfileItem }).item;
    const secondItem = (await second.json() as { item: ProfileItem }).item;
    await call("/items/education", { body: { payload: payloads.education, requestId: "request-education-ai" } });
    const response = await call("/ai/advice", { body: { type: "body", itemIds: [firstItem.id, secondItem.id] } });
    expect(response.status).toBe(200);
    const requestBody = JSON.parse(String(aiFetch.mock.calls[0][1].body));
    const serialized = JSON.stringify(requestBody);
    expect(serialized).toContain("heightCm");
    expect(serialized).not.toContain("详细地址");
    expect(serialized).not.toContain("仿真大学");
    expect(repository.items.get("A")).toHaveLength(3);
    aiFetch.mockResolvedValueOnce(new Response("upstream error", { status: 503 }));
    expect((await call("/ai/advice", { body: { type: "body", itemIds: [firstItem.id] } })).status).toBe(502);
    expect(repository.items.get("A")).toHaveLength(3);
  });

  it("removes medical notes, organizations and unrelated identifiers from AI input", async () => {
    await setup();
    const created = await call("/items/medical", { body: { payload: payloads.medical, requestId: "request-medical-ai" } });
    const { item } = await created.json() as { item: ProfileItem };
    const response = await call("/ai/advice", { body: { type: "medical", itemIds: [item.id] } });
    expect(response.status).toBe(200);
    const requestBody = JSON.parse(String(aiFetch.mock.calls[0][1].body));
    const serialized = JSON.stringify(requestBody);
    expect(serialized).toContain("收缩压");
    expect(serialized).not.toContain("仿真体检中心");
    expect(serialized).not.toContain("13800138000");
    expect(serialized).toContain("不作确定性诊断");
  });
});
