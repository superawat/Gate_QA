import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { parseArgs, patchQuestionAnswer } from "./patch-question-answer.mjs";

describe("patch-question-answer CLI and utility", () => {
  test("parseArgs parses all flags correctly", () => {
    const args = [
      "--uid", "isro:cs:2025:q5",
      "--answer", "D",
      "--type", "MCQ",
      "--tolerance", '{"abs": 0.01}',
      "--exam-uid", "isro-2025-q5",
      "--note", "test_note",
      "--solution", "### Derivation",
      "--concept", "Planar Graphs",
      "--rebuild",
      "--dry-run",
    ];

    const parsed = parseArgs(args);
    expect(parsed.uid).toBe("isro:cs:2025:q5");
    expect(parsed.answer).toBe("D");
    expect(parsed.type).toBe("MCQ");
    expect(parsed.tolerance).toEqual({ abs: 0.01 });
    expect(parsed.examUid).toBe("isro-2025-q5");
    expect(parsed.note).toBe("test_note");
    expect(parsed.solution).toBe("### Derivation");
    expect(parsed.concept).toBe("Planar Graphs");
    expect(parsed.rebuild).toBe(true);
    expect(parsed.dryRun).toBe(true);
  });

  test("parseArgs handles MSQ array, numeric NAT, and defective null", () => {
    const msq = parseArgs(["--uid", "go:123", "--type", "MSQ", "--answer", '["A", "C"]']);
    expect(msq.answer).toEqual(["A", "C"]);

    const nat = parseArgs(["--uid", "go:456", "--type", "NAT", "--answer", "69.5"]);
    expect(nat.answer).toBe(69.5);

    const defective = parseArgs(["--uid", "go:789", "--answer", "null", "--defective-reason", "broken"]);
    expect(defective.answer).toBeNull();
    expect(defective.defectiveReason).toBe("broken");
  });

  test("patchQuestionAnswer dry-run executes cleanly and detects ISRO files", () => {
    const result = patchQuestionAnswer({
      uid: "isro:cs:2025:q5",
      answer: "D",
      type: "MCQ",
      dryRun: true,
    });

    expect(result.uid).toBe("isro:cs:2025:q5");
    expect(result.answer).toBe("D");
    expect(result.type).toBe("MCQ");
    expect(result.examUid).toBe("isro-2025-q5");
    expect(result.modifiedFiles).toContain("data/answers/manual-answers-patch-v1.json");
    expect(result.modifiedFiles).toContain("data/answers/answers_by_question_uid_v1.json");
    expect(result.modifiedFiles).toContain("public/data/answers/answers_by_question_uid_v1.json");
    expect(result.modifiedFiles).toContain("data/isro/answers-isro.json");
    expect(result.modifiedFiles).toContain("data/isro/isro-2025.json");
    expect(result.modifiedFiles).toContain("data/isro/isro-all.json");
  });

  test("patchQuestionAnswer dry-run executes cleanly for GATE CSE questions", () => {
    const result = patchQuestionAnswer({
      uid: "go:422811",
      answer: "D",
      type: "MCQ",
      solution: "Test derivation",
      dryRun: true,
    });

    expect(result.uid).toBe("go:422811");
    expect(result.answer).toBe("D");
    expect(result.type).toBe("MCQ");
    expect(result.modifiedFiles).toContain("data/answers/manual-answers-patch-v1.json");
    expect(result.modifiedFiles).toContain("public/questions-with-answers.json");
    expect(result.modifiedFiles).toContain("data/solutions/cse-v1.json");
  });

  test("patchQuestionAnswer dry-run detects multi-branch audit and solution files", () => {
    // audit/ is gitignored in CI, so use an isolated temp fixture rootDir.
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "gateqa-patch-test-"));
    try {
      const writeFixture = (relPath, data) => {
        const fullPath = path.join(tempRoot, relPath);
        fs.mkdirSync(path.dirname(fullPath), { recursive: true });
        fs.writeFileSync(fullPath, JSON.stringify(data), "utf8");
      };

      writeFixture("data/answers/manual-answers-patch-v1.json", { version: "1.0.0", records_by_question_uid: {} });
      writeFixture("data/answers/answers_by_question_uid_v1.json", { records_by_question_uid: {} });
      writeFixture("public/data/answers/answers_by_question_uid_v1.json", { records_by_question_uid: {} });
      writeFixture("audit/ec/raw-ec-2014-s3.json", {
        questions: [{ qNum: 21, type: "NAT", rawAnswer: "1" }],
      });
      writeFixture("data/solutions/ec-v1.json", { solutions: {} });

      const result = patchQuestionAnswer(
        {
          uid: "ec:2014:q21-s3",
          answer: "0",
          type: "NAT",
          tolerance: { lower: -0.01, upper: 0.01 },
          solution: "Updated Laplace derivation",
          dryRun: true,
        },
        tempRoot
      );

      expect(result.uid).toBe("ec:2014:q21-s3");
      expect(result.modifiedFiles).toContain("audit/ec/raw-ec-2014-s3.json");
      expect(result.modifiedFiles).toContain("data/solutions/ec-v1.json");
      expect(result.modifiedFiles).toContain("data/answers/answers_by_question_uid_v1.json");
      expect(result.modifiedFiles).toContain("public/data/answers/answers_by_question_uid_v1.json");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
