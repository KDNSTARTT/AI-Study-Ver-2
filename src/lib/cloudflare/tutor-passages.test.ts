import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createD1DataProvider } from "./provider";
import { D1Client } from "./d1-client";
import { createTestDb, sqliteTransport } from "./sqlite-testing";
import { tutorSearchQuery } from "../tutor-retrieval";

// Record the answer-bearing passage before querying. The summary deliberately
// lacks this formula, and a second K-means document is a lexical distractor.
const FORMULA = "Hàm mục tiêu của K-means là J = Σᵢ ‖xᵢ − μc(i)‖², tổng bình phương khoảng cách đến tâm cụm.";
const RESTART = "K-means dễ mắc ở cực tiểu cục bộ. Chạy nhiều lần với tâm khởi tạo khác nhau và chọn J thấp nhất.";
const TOPIC_CHANGE = "SQL JOIN kết hợp các hàng từ hai bảng theo khóa liên quan.";
const LEGACY = "Đạo hàm của sin(x) là cos(x), theo công thức đạo hàm lượng giác.";

let db: ReturnType<typeof createTestDb>;
let provider: ReturnType<typeof createD1DataProvider>;
let other: ReturnType<typeof createD1DataProvider>;

beforeEach(() => {
  db = createTestDb();
  const client = new D1Client({ accountId: "a", databaseId: "d", apiToken: "test" }, sqliteTransport(db));
  const session = (userId: string) => async () => ({ userId, displayName: userId });
  provider = createD1DataProvider({
    client,
    resolveUser: session("student"),
    privateStorage: {
      begin: async (key) => key, upload: async () => {}, abort: async () => {},
      delete: async () => {}, size: async () => null,
    },
  });
  other = createD1DataProvider({ client, resolveUser: session("other") });
  db.exec(`insert into courses (id,user_id,name,exam_date,created_at) values
    ('course','student','ML','','2026-11-27'), ('another','student','Another','','2026-11-27'),
    ('foreign','other','Foreign','','2026-11-27'), ('empty','student','Empty','','2026-11-27')`);
});

afterEach(() => db.close());

function paste(courseId: string, name: string, text: string) {
  return provider.createMaterial({ courseId, name, type: "paste", text });
}

describe("Tutor course passage retrieval through D1", () => {
  it("ranks original formula above a K-means distractor for accented and unaccented questions", async () => {
    const formula = await paste("course", "Formula notes", FORMULA);
    await paste("course", "Intro", "K-means K-means K-means là phương pháp phân cụm dữ liệu.");
    for (const prompt of ["Công thức hàm mục tiêu của K-means là gì?", "Cong thuc ham muc tieu cua K means la gi?"]) {
      const hits = await provider.searchTutorPassages("course", tutorSearchQuery(prompt, []));
      expect(hits[0]).toMatchObject({ materialId: formula.id, materialName: "Formula notes", text: FORMULA, page: null });
      expect(hits).toHaveLength(2);
    }
  });

  it("uses prior topic terms only for follow-ups and returns nothing for missing topics", async () => {
    const previous = [{ role: "user" as const, content: "Vì sao K-means mắc ở cực tiểu cục bộ?" }];
    await paste("course", "Restarts", RESTART);
    await paste("course", "SQL", TOPIC_CHANGE);
    await paste("course", "Other restarts", "Chạy nhiều lần khi thử một SQL JOIN.");
    const followUp = await provider.searchTutorPassages("course", tutorSearchQuery("Vậy chạy nhiều lần có giúp không?", previous));
    expect(followUp[0]?.text).toBe(RESTART);
    const newTopic = await provider.searchTutorPassages("course", tutorSearchQuery("SQL JOIN kết hợp các bảng thế nào?", previous));
    expect(newTopic[0]?.text).toBe(TOPIC_CHANGE);
    expect(newTopic.every(({ text }) => text !== RESTART)).toBe(true);
    expect(await provider.searchTutorPassages("course", tutorSearchQuery("Quang phổ neutrino?", previous))).toEqual([]);
    expect(await provider.searchTutorPassages("empty", tutorSearchQuery("K-means?", []))).toEqual([]);
  });

  it("inherits the topic for a short follow-up and remembers an explicit topic switch", async () => {
    const firstTopic = [{ role: "user" as const, content: "Vì sao K-means mắc ở cực tiểu cục bộ?" }];
    await paste("course", "Restarts", RESTART);
    await paste("course", "SQL", TOPIC_CHANGE);
    for (const message of ["Vì sao?", "Why?"]) {
      const query = tutorSearchQuery(message, firstTopic);
      expect(query).toMatchObject({ question: [], previous: expect.arrayContaining(["kmeans"]) });
      expect((await provider.searchTutorPassages("course", query)).map(({ text }) => text)).toEqual([RESTART]);
    }

    for (const message of ["What about SQL JOIN?", "Còn SQL JOIN thì sao?"]) {
      const pivot = tutorSearchQuery(message, firstTopic);
      expect(pivot).toEqual({ question: ["sql", "join"], previous: [] });
      expect((await provider.searchTutorPassages("course", pivot)).map(({ text }) => text)).toEqual([TOPIC_CHANGE]);
      const next = tutorSearchQuery("Why?", [
        ...firstTopic, { role: "user", content: message },
      ]);
      expect(next).toEqual({ question: [], previous: ["sql", "join"] });
      expect((await provider.searchTutorPassages("course", next)).map(({ text }) => text)).toEqual([TOPIC_CHANGE]);
    }
  });

  it("indexes legacy text once, ignores legacy page totals and replaces invalidated text", async () => {
    db.prepare(`insert into materials (id,user_id,course_id,name,type,status,raw_text,pages,uploaded_at)
      values ('legacy','student','course','Legacy PDF','pdf','pending',?,40,'2026-11-27')`).run(LEGACY);
    const query = tutorSearchQuery("Công thức đạo hàm lượng giác?", []);
    expect(await provider.searchTutorPassages("course", query)).toEqual([
      { materialId: "legacy", materialName: "Legacy PDF", text: LEGACY, page: null },
    ]);
    expect(await provider.searchTutorPassages("course", query)).toHaveLength(1);
    db.prepare("update materials set raw_text = ? where id = 'legacy'").run(TOPIC_CHANGE);
    expect(await provider.searchTutorPassages("course", query)).toEqual([]);
    expect((await provider.searchTutorPassages("course", tutorSearchQuery("SQL JOIN", [])))[0]?.text).toBe(TOPIC_CHANGE);
    await provider.deleteMaterial("legacy");
    expect(await provider.searchTutorPassages("course", tutorSearchQuery("SQL JOIN", []))).toEqual([]);
    expect(db.prepare("select count(*) as count from tutor_passages_fts").get()).toEqual({ count: 0 });
  });

  it("returns physical pages for new PDFs and isolates course, account and deletion", async () => {
    const pdf = await provider.createMaterial({
      courseId: "course", name: "New PDF", type: "pdf", pages: 3,
      text: RESTART + "\n\n" + FORMULA,
      pdfPageStarts: [0, RESTART.length, RESTART.length + 2],
    });
    await paste("another", "Other course", "K-means course sentinel formula");
    await other.createMaterial({ courseId: "foreign", name: "Other account", type: "paste", text: "K-means foreign sentinel formula" });
    const query = tutorSearchQuery("K-means hàm mục tiêu", []);
    const hits = await provider.searchTutorPassages("course", query);
    expect(hits[0]).toMatchObject({ materialId: pdf.id, page: 3, text: FORMULA });
    expect(hits.every(({ materialId }) => materialId === pdf.id)).toBe(true);
    expect(await provider.searchTutorPassages("foreign", query)).toEqual([]);
    expect(await other.searchTutorPassages("course", query)).toEqual([]);
    await provider.deleteCourse("course");
    expect(await provider.searchTutorPassages("course", query)).toEqual([]);
    expect((await provider.searchTutorPassages("another", query))[0]?.materialName).toBe("Other course");
  });

  it("retains identical offsets supplied with replacement text and ignores offsets from an older revision", async () => {
    const pdf = await provider.createMaterial({
      courseId: "course", name: "Replaced PDF", type: "pdf", pages: 2,
      text: "old\ninitial", pdfPageStarts: [0, 4],
    });
    const update = db.prepare("update materials set raw_text = ?, tutor_pdf_page_starts = ? where id = ?");
    update.run("new\nreplacement", "[0,4]", pdf.id);
    const search = (message: string) => provider.searchTutorPassages("course", tutorSearchQuery(message, []));
    expect(await search("initial")).toEqual([]);
    expect(await search("replacement")).toEqual([
      { materialId: pdf.id, materialName: "Replaced PDF", text: "replacement", page: 2 },
    ]);

    db.prepare("update materials set raw_text = ? where id = ?").run("one\ntermwithoutpage", pdf.id);
    expect(await search("termwithoutpage")).toEqual([
      { materialId: pdf.id, materialName: "Replaced PDF", text: "one\ntermwithoutpage", page: null },
    ]);
    db.prepare("update materials set tutor_pdf_page_starts = ? where id = ?").run("[0,4]", pdf.id);
    expect((await search("termwithoutpage"))[0]).toMatchObject({ text: "termwithoutpage", page: 2 });
  });

  it("eagerly indexes file uploads using page positions after the upload row is updated", async () => {
    const pdf = await provider.createMaterial({
      courseId: "course", name: "Uploaded PDF", type: "pdf",
      fileBytes: new Uint8Array([1]), pages: 2, text: "one\nreason", pdfPageStarts: [0, 4],
    });
    expect(db.prepare("select body, page from tutor_passages where material_id = ? order by page").all(pdf.id)).toEqual([
      { body: "one", page: 1 }, { body: "reason", page: 2 },
    ]);
  });

  it("applies the incremental schema to a legacy database and then backfills on the owned course's first search", async () => {
    const oldSchema = readFileSync(new URL("../../../cloudflare/d1/schema.sql", import.meta.url), "utf8")
      .replace(/-- BEGIN Task 6 tutor passages[\s\S]*?-- END Task 6 tutor passages/, "");
    const old = createTestDb(oldSchema);
    try {
      old.exec("insert into courses (id,user_id,name,exam_date,created_at) values ('course','student','ML','','2026-11-27')");
      old.prepare(`insert into materials (id,user_id,course_id,name,type,status,raw_text,uploaded_at)
        values ('before','student','course','Before','paste','pending',?,'2026-11-27')`).run(FORMULA);
      old.exec(readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task6.sql", import.meta.url), "utf8"));
      old.exec(readFileSync(new URL("../../../cloudflare/d1/upgrade-phase10-task6-page-revisions.sql", import.meta.url), "utf8"));
      const client = new D1Client({ accountId: "a", databaseId: "d", apiToken: "test" }, sqliteTransport(old));
      const current = createD1DataProvider({ client, resolveUser: async () => ({ userId: "student", displayName: "Student" }) });
      expect((await current.searchTutorPassages("course", tutorSearchQuery("K-means hàm mục tiêu", [])))[0]?.text).toBe(FORMULA);
      expect(old.prepare("select raw_text from materials where id = 'before'").get()).toEqual({ raw_text: FORMULA });
    } finally {
      old.close();
    }
  });
});
