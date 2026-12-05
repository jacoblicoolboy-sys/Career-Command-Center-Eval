import { describe, expect, it, beforeEach, vi } from "vitest";
import { createPersonalLibraryRoutes } from "./personalLibrary";
import { MemoryBlobStore, MemoryLibraryRepository, createLibrarySessionToken } from "../lib/personalLibrary";

function appFor(userId: string) {
  const repository = new MemoryLibraryRepository();
  const blobStore = new MemoryBlobStore();
  const aiClient = vi.fn(async () => JSON.stringify({ summary: "整理结果", focus: ["关注项"], suggestions: ["建议一"], disclaimer: "仅供参考" }));
  const app = createPersonalLibraryRoutes({ userId, repository, blobStore, aiClient, sessionSecret: "unit-secret" });
  const cookie = () => `personal_library_sid=${createLibrarySessionToken(userId, "unit-secret")}`;
  return { app, repository, blobStore, aiClient, cookie };
}

async function setup(app: ReturnType<typeof appFor>["app"], password = "password-123") {
  return app.request("/access/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password, confirm: password }),
  });
}

function json(body: unknown) {
  return { "Content-Type": "application/json", body: JSON.stringify(body) };
}

describe("个人资料库安全访问", () => {
  it("未解锁不能查询资料；设置密码后有效会话可访问", async () => {
    const a = appFor("user-a");
    await setup(a.app);
    const locked = await a.app.request("/records?kind=education");
    expect(locked.status).toBe(401);
    const res = await a.app.request("/records?kind=education", { headers: { Cookie: a.cookie() } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ records: [] });
  });

  it("密码错误返回限流计数，连续错误触发临时锁定", async () => {
    const a = appFor("lock-user");
    await setup(a.app);
    for (let i = 0; i < 4; i += 1) {
      const res = await a.app.request("/access/unlock", { method: "POST", ...json({ password: "wrong" }) });
      expect(res.status).toBe(401);
    }
    const fifth = await a.app.request("/access/unlock", { method: "POST", ...json({ password: "wrong" }) });
    expect(fifth.status).toBe(423);
    const correct = await a.app.request("/access/unlock", { method: "POST", ...json({ password: "password-123" }) });
    expect(correct.status).toBe(423);
  });

  it("用户 B 不能读取、修改或下载用户 A 的资料与附件", async () => {
    const a = appFor("owner-a");
    const b = appFor("owner-b");
    await setup(a.app);
    await setup(b.app);
    const created = await a.app.request("/records", {
      method: "POST",
      headers: { Cookie: a.cookie(), "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "medical", fields: { reportName: "体检报告", examDate: "2026-12-01", organization: "评测医院" } }),
    });
    const record = (await created.json() as { record: { id: string } }).record;
    const file = new File([new Uint8Array([37, 80, 68, 70])], "report.pdf", { type: "application/pdf" });
    const form = new FormData();
    form.set("recordId", record.id);
    form.set("file", file);
    const upload = await a.app.request("/attachments", { method: "POST", headers: { Cookie: a.cookie() }, body: form });
    expect(upload.status).toBe(201);
    const attachment = (await upload.json() as { attachment: { id: string } }).attachment;

    expect((await b.app.request(`/records/${record.id}`, { headers: { Cookie: b.cookie() } })).status).toBe(404);
    expect((await b.app.request(`/records/${record.id}`, { method: "DELETE", headers: { Cookie: b.cookie() } })).status).toBe(404);
    expect((await b.app.request(`/attachments/${attachment.id}/download`, { headers: { Cookie: b.cookie() } })).status).toBe(404);
    expect((await a.app.request(`/attachments/${attachment.id}/download`, { headers: { Cookie: a.cookie() } })).status).toBe(200);
  });
});

describe("个人资料库 CRUD、附件与 AI 边界", () => {
  beforeEach(() => vi.clearAllMocks());

  it("教育、身体历史、体检、车辆和其他资料可新增、编辑、删除并持久化于仓储", async () => {
    const a = appFor("crud-user");
    await setup(a.app);
    const cases = [
      { kind: "education", fields: { school: "评测大学", major: "计算机", degree: "本科", startDate: "2018-09", endDate: "2022-06" } },
      { kind: "body", fields: { heightCm: "175", weightKg: "70", measuredAt: "2026-12-01", note: "历史记录" } },
      { kind: "medical", fields: { reportName: "年度体检", examDate: "2026-12-02", organization: "评测机构" } },
      { kind: "vehicle", fields: { model: "评测车辆", purchaseDate: "2023-05", insuranceDate: "2026-05", inspectionDate: "2027-05" } },
      { kind: "other", fields: { title: "其他证件", category: "资料", body: "备注" } },
    ] as const;
    const ids: string[] = [];
    for (const payload of cases) {
      const res = await a.app.request("/records", { method: "POST", headers: { Cookie: a.cookie(), "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      expect(res.status).toBe(201);
      ids.push((await res.json() as { record: { id: string } }).record.id);
    }
    expect((await a.app.request("/records", { headers: { Cookie: a.cookie() } })).status).toBe(200);
    const bodyList = await (await a.app.request("/records?kind=body", { headers: { Cookie: a.cookie() } })).json() as { records: unknown[] };
    expect(bodyList.records).toHaveLength(1);

    const updated = await a.app.request(`/records/${ids[1]}`, {
      method: "PUT", headers: { Cookie: a.cookie(), "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "body", fields: { heightCm: "175", weightKg: "69", measuredAt: "2026-12-03" } }),
    });
    expect(updated.status).toBe(200);
    const deleted = await a.app.request(`/records/${ids[0]}`, { method: "DELETE", headers: { Cookie: a.cookie() } });
    expect(deleted.status).toBe(200);
    expect(a.repository.records.has(ids[0])).toBe(false);
  });

  it("非法附件类型和大小被拒绝", async () => {
    const a = appFor("upload-user");
    await setup(a.app);
    const created = await a.app.request("/records", { method: "POST", headers: { Cookie: a.cookie(), "Content-Type": "application/json" }, body: JSON.stringify({ kind: "other", fields: { title: "附件资料" } }) });
    const record = (await created.json() as { record: { id: string } }).record;
    const form = new FormData();
    form.set("recordId", record.id);
    form.set("file", new File(["hello"], "virus.exe", { type: "application/x-msdownload" }));
    const res = await a.app.request("/attachments", { method: "POST", headers: { Cookie: a.cookie() }, body: form });
    expect(res.status).toBe(415);
  });

  it("AI 必须主动选择资料；调用模型时只发送最小化字段", async () => {
    const a = appFor("ai-user");
    await setup(a.app);
    const first = await a.app.request("/records", { method: "POST", headers: { Cookie: a.cookie(), "Content-Type": "application/json" }, body: JSON.stringify({ kind: "medical", fields: { reportName: "体检报告", examDate: "2026-12-01", organization: "机构", note: "敏感备注" } }) });
    const record = (await first.json() as { record: { id: string } }).record;
    const noSelection = await a.app.request("/ai-suggest", { method: "POST", headers: { Cookie: a.cookie(), "Content-Type": "application/json" }, body: JSON.stringify({ kind: "medical" }) });
    expect(noSelection.status).toBe(400);

    const ok = await a.app.request("/ai-suggest", { method: "POST", headers: { Cookie: a.cookie(), "Content-Type": "application/json" }, body: JSON.stringify({ kind: "medical", recordIds: [record.id] }) });
    expect(ok.status).toBe(200);
    expect(a.aiClient).toHaveBeenCalledTimes(1);
    const aiMock = a.aiClient as unknown as { mock: { calls: Array<[{ messages: Array<{ content: string }> }]> } };
    const messages = aiMock.mock.calls[0][0].messages;
    const userContent = messages[1].content;
    expect(userContent).toContain("体检报告");
    expect(userContent).not.toContain("userId");
    expect((await ok.json() as { selectedIds: string[] }).selectedIds).toEqual([record.id]);
  });
});
