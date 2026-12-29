import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { countStructuredEmbeddedOptions, extractEmbeddedOptions, stripEmbeddedOptions } from "./stripEmbeddedOptions";

describe("stripEmbeddedOptions", () => {
  test("only counts explicitly alpha-marked lists as strong choice evidence", () => {
    const multipartPrompt = `
      <p>A. First subquestion?</p>
      <p>B. Second subquestion?</p>
      <p>C. Third subquestion?</p>
    `;
    const choiceList = `
      <ol style="list-style-type:upper-alpha"><li>One</li><li>Two</li><li>Three</li></ol>
    `;

    expect(extractEmbeddedOptions(multipartPrompt)).toHaveLength(3);
    expect(countStructuredEmbeddedOptions(multipartPrompt)).toBe(0);
    expect(countStructuredEmbeddedOptions(choiceList)).toBe(3);
  });

  test("does not treat alpha-labeled multipart NAT subquestions as answer choices", () => {
    const multipartPrompt = `
      <p>What is the elapsed time if:</p>
      <ol style="list-style-type:upper-alpha">
        <li>records are unblocked and no buffering is used?</li>
        <li>records are blocked and one buffer is used?</li>
      </ol>
      <p>The value is ______.</p>
    `;

    expect(extractEmbeddedOptions(multipartPrompt)).toHaveLength(2);
    expect(countStructuredEmbeddedOptions(multipartPrompt)).toBe(0);
  });

  test("removes wrapped alpha option lists", () => {
    const html = `
      <div itemprop="text">
        <p>The antonym of the word protagonist is $\\_\\_\\_\\_\\_\\_$.</p>
        <ol start="1" style="list-style-type: upper-alpha;">
          <li>agnostic</li>
          <li>antagonist</li>
          <li>arsonist</li>
          <li>anarchist</li>
        </ol>
      </div>
    `;

    const cleaned = stripEmbeddedOptions(html);

    expect(cleaned).toContain("The antonym of the word protagonist");
    expect(cleaned).not.toContain("<ol");
    expect(cleaned).not.toContain("agnostic");
  });

  test("extracts and strips paragraph-labeled options", () => {
    const html = `
      <p>Choose the largest floating-point number among the following options.</p>
      <p>A. $0\\ 01111111\\ 111$</p>
      <p>B. $0\\ 11111110\\ 111$</p>
      <p>C. $0\\ 11111111\\ 111$</p>
      <p>D. $0\\ 01111111\\ 000$</p>
    `;

    const options = extractEmbeddedOptions(html);
    const cleaned = stripEmbeddedOptions(html);

    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[1].text).toContain("11111110");
    expect(cleaned).toContain("Choose the largest floating-point number");
    expect(cleaned).not.toContain("A.");
    expect(cleaned).not.toContain("11111110");
  });

  test("extracts and strips preformatted SQL options", () => {
    const html = `
      <p>Which SQL query retrieves the requested rows?</p>
      <pre>A. SELECT S.name FROM Students S WHERE EXISTS (...);</pre>
      <pre>B. SELECT S.name FROM Students S WHERE SIZEOF (...) > 0;</pre>
      <pre>C. SELECT S.name FROM Students S WHERE 0 < (SELECT COUNT(*));</pre>
      <pre>D. SELECT S.name FROM Students S NATURAL JOIN Enrolled E;</pre>
    `;

    const options = extractEmbeddedOptions(html);
    const cleaned = stripEmbeddedOptions(html);

    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[0].text).toContain("SELECT S.name");
    expect(cleaned).toContain("Which SQL query");
    expect(cleaned).not.toContain("<pre");
    expect(cleaned).not.toContain("SIZEOF");
  });

  test("extracts trailing ordered statement choices before closing wrappers", () => {
    const html = `
      <div class="qa-q-view-content">
        <div itemprop="text">
          <p>Which of the following statements is/are TRUE?</p>
          <ol>
            <li>There is a RAW dependency.</li>
            <li>There is a WAR dependency.</li>
            <li>There is a WAW dependency.</li>
            <li>There is a structural dependency.</li>
          </ol>
        </div>
      </div>
    `;

    const options = extractEmbeddedOptions(html);
    const cleaned = stripEmbeddedOptions(html);

    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[2].text).toContain("WAW dependency");
    expect(cleaned).toContain("Which of the following statements");
    expect(cleaned).not.toContain("<ol");
    expect(cleaned).not.toContain("RAW dependency");
  });

  test("removes split alpha lists and option-adjacent media from the stem", () => {
    const html = `
      <p>Which statements are true?</p>
      <ol style="list-style-type:upper-alpha">
        <li>First statement.</li>
        <li>Second statement.</li>
        <li>The following graph is valid.</li>
      </ol>
      <p style="text-align:center"><img src="/Gate_QA/question-images/graph.webp" alt=""></p>
      <ol start="4" style="list-style-type:upper-alpha">
        <li>Fourth statement.</li>
      </ol>
    `;

    const options = extractEmbeddedOptions(html);
    const cleaned = stripEmbeddedOptions(html);

    expect(options).toHaveLength(4);
    expect(options[2].html).toContain("graph.webp");
    expect(cleaned).toContain("Which statements are true?");
    expect(cleaned).not.toContain("First statement");
    expect(cleaned).not.toContain("graph.webp");
    expect(cleaned).not.toContain("Fourth statement");
  });

  test("groups image-only overflow list items into visual options", () => {
    const html = `
      <p>Choose the figure.</p>
      <ol style="list-style-type:upper-alpha">
        <li><img src="/a-label.webp" alt=""></li>
        <li><img src="/a-figure.webp" alt=""></li>
        <li><img src="/b-label.webp" alt=""></li>
        <li><img src="/b-figure.webp" alt=""></li>
        <li><img src="/c-label.webp" alt=""></li>
        <li><img src="/c-figure.webp" alt=""></li>
        <li><img src="/d-label.webp" alt=""></li>
        <li><img src="/d-figure.webp" alt=""></li>
      </ol>
    `;

    const options = extractEmbeddedOptions(html);

    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[0].html).toContain("a-label.webp");
    expect(options[0].html).toContain("a-figure.webp");
    expect(options[3].html).toContain("d-figure.webp");
  });

  test("extracts and strips single-line inline options separated by nbsp", () => {
    const html = `
      <div itemprop="text">A RAM chip has a capacity of 1024 words of 8 bits each (1K × 8). The number of 2 × 4 decoders needed is<br><br>(A) 4 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;(B) 5 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;(C) 6 &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;(D) 7</div>
    `;

    const options = extractEmbeddedOptions(html);
    const cleaned = stripEmbeddedOptions(html);

    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options.map((option) => option.text)).toEqual(["4", "5", "6", "7"]);
    expect(cleaned).toContain("A RAM chip has a capacity");
    expect(cleaned).not.toContain("(A) 4");
    expect(cleaned).not.toContain("(B) 5");
  });

  test("extracts and strips single-space inline options (GATE CSE 2013 Q23 - go:1534)", () => {
    const html = `
      <div itemprop="text"><p>The value of $\\int_{0}^{3} f(x) \\text{d}x$ computed using the trapezoidal rule is<br>
(A) 8.983 (B) 9.003 (C) 9.017 (D) 9.045</p></div>
    `;

    const options = extractEmbeddedOptions(html);
    const cleaned = stripEmbeddedOptions(html);

    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options.map((option) => option.text)).toEqual(["8.983", "9.003", "9.017", "9.045"]);
    expect(cleaned).toContain("The value of");
    expect(cleaned).not.toContain("(A) 8.983");
  });

  test("extracts all four choices A-D for line-separated options followed by closing tag (GATE ME 2020 GA Q8 - go:359522)", () => {
    const html = `<a name="359522"></a><div itemprop="text">The sum of the first $n$ terms in the sequence $8,\\:88,\\:888,\\:8888,\\dots$ is ________.<br>
<br>
A. $\\dfrac{81}{80}\\left ( 10^{n}-1 \\right )+\\dfrac{9}{8}n$<br>
<br>
B. $\\dfrac{81}{80}\\left ( 10^{n}-1 \\right )-\\dfrac{9}{8}n$<br>
<br>
C. $\\dfrac{80}{81}\\left ( 10^{n}-1 \\right )+\\dfrac{8}{9}n$<br>
<br>
D. $\\dfrac{80}{81}\\left ( 10^{n}-1 \\right )-\\dfrac{8}{9}n$</div>`;

    const options = extractEmbeddedOptions(html);
    const cleaned = stripEmbeddedOptions(html);

    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[0].text).toContain("10^{n}-1");
    expect(options[3].label).toBe("D");
    expect(options[3].text).toContain("\\dfrac{80}{81}");
    expect(cleaned).toContain("The sum of the first");
    expect(cleaned).not.toContain("A. $\\dfrac{81}{80}");
    expect(cleaned).not.toContain("D. $\\dfrac{80}{81}");
  });

  test("extracts exactly 4 options A-D and keeps side-by-side HTML tables for go:523037 (DEC-482)", () => {
    const shardPath = path.resolve(process.cwd(), "public/question-detail-shards/2026-s1.json");
    const shard = JSON.parse(fs.readFileSync(shardPath, "utf8"));
    const questionHtml = shard.recordsByQuestionUid["go:523037"].question;

    expect(questionHtml).not.toMatch(/<img\b/i);
    expect(questionHtml).toContain('class="gateqa-side-by-side-tables"');
    expect(questionHtml.match(/<table\b/gi)).toHaveLength(2);
    expect(countStructuredEmbeddedOptions(questionHtml)).toBe(4);

    const options = extractEmbeddedOptions(questionHtml);
    expect(options.map((option) => option.label)).toEqual(["A", "B", "C", "D"]);
    expect(options[0].text).toContain("same");
    expect(options[3].text).toContain("symbol table");

    const cleaned = stripEmbeddedOptions(questionHtml);
    expect(cleaned).toContain('class="gateqa-side-by-side-tables"');
    expect(cleaned.match(/<table\b/gi)).toHaveLength(2);
    expect(cleaned).toContain("SDD1");
    expect(cleaned).toContain("SDD2");
    expect(cleaned).toContain('colspan="2"');
  });
});

