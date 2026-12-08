import assert from "node:assert/strict";
import test from "node:test";
import {
  answeredCount,
  DECLINED,
  formatAnswers,
  isAnswered,
  normalizeAnswers,
  normalizeAnswerPayload,
  normalizeExternalAnswers,
  questionsProblem,
  RESERVED_LABELS,
  toAnswerDetails,
} from "../answers.ts";

const ONE = [{
  question: "Which database?",
  header: "Database",
  options: [
    { label: "SQLite", description: "One file, no server" },
    { label: "Postgres", description: "A server", preview: "docker run postgres" },
  ],
}];

const TWO = [
  ONE[0],
  {
    question: "Which extras?",
    header: "Extras",
    multiSelect: true,
    options: [
      { label: "Search", description: "Full-text search" },
      { label: "Export", description: "CSV export" },
      { label: "Audit", description: "An audit log" },
    ],
  },
];

const problem = (questions) => questionsProblem(questions)?.message;

test("a well-formed questionnaire has no problem", () => {
  assert.equal(questionsProblem(ONE), undefined);
  assert.equal(questionsProblem(TWO), undefined);
});

test("validation names the question or option to fix, with a code", () => {
  assert.equal(questionsProblem([])?.code, "no_questions");
  assert.match(problem([]), /at least one/);
  assert.equal(questionsProblem([...TWO, ...TWO, ...TWO])?.code, "too_many_questions");
  assert.match(problem([...TWO, ...TWO, ...TWO]), /at most 4/);
  assert.equal(questionsProblem([{ ...ONE[0], header: "x".repeat(17) }])?.code, "invalid_header");
  assert.match(problem([{ ...ONE[0], header: "x".repeat(17) }]), /header/);
  assert.equal(questionsProblem([{ ...ONE[0], options: [ONE[0].options[0]] }])?.code, "empty_options");
  assert.match(problem([{ ...ONE[0], options: [ONE[0].options[0]] }]), /at least 2 options/);
  assert.equal(
    questionsProblem([{ ...ONE[0], options: [
      { label: "Same", description: "One" },
      { label: "Same", description: "Two" },
    ] }])?.code,
    "duplicate_option_label",
  );
  assert.equal(
    questionsProblem([{ ...ONE[0], options: [
      { label: "Other", description: "The UI adds this" },
      { label: "Fine", description: "Okay" },
    ] }])?.code,
    "reserved_label",
  );
  assert.equal(
    questionsProblem([{ ...ONE[0], options: [
      { label: "One", description: "" },
      { label: "Two", description: "Okay" },
    ] }])?.code,
    "invalid_description",
  );
  assert.equal(
    questionsProblem([{ ...ONE[0], options: [
      { label: "One", description: "Okay", preview: 1 },
      { label: "Two", description: "Okay" },
    ] }])?.code,
    "invalid_preview",
  );
});

test("duplicate questions and every UI-added label are rejected", () => {
  assert.equal(
    questionsProblem([ONE[0], { ...ONE[0], header: "Again" }])?.code,
    "duplicate_question",
  );
  for (const reserved of RESERVED_LABELS) {
    const label = reserved === "other" ? "Other" : reserved === "next" ? "Next" : "Type something.";
    assert.equal(
      questionsProblem([{
        ...ONE[0],
        options: [
          { label: "Fine", description: "Okay" },
          { label, description: "Collides with the UI" },
        ],
      }])?.code,
      "reserved_label",
    );
  }
});

test("a single-select answer takes one option, or one custom answer", () => {
  assert.deepEqual(normalizeAnswers(ONE, [{ selected: ["SQLite"] }]), [{ selected: ["SQLite"] }]);
  assert.deepEqual(normalizeAnswers(ONE, [{ selected: [], other: "  DuckDB  " }]), [
    { selected: [], other: "DuckDB" },
  ]);
  assert.equal(normalizeAnswers(ONE, [{ selected: ["SQLite", "Postgres"] }]), undefined);
  assert.equal(normalizeAnswers(ONE, [{ selected: ["SQLite"], other: "also" }]), undefined);
  assert.equal(normalizeAnswers(ONE, [{ selected: ["MongoDB"] }]), undefined);
  assert.equal(normalizeAnswers(ONE, [{ selected: ["SQLite", "SQLite"] }]), undefined);
  assert.equal(normalizeAnswers(ONE, [{ selected: "SQLite" }]), undefined);
});

test("answers keep the question's option order and accept a multi-select plus text", () => {
  assert.deepEqual(
    normalizeAnswers(TWO, [
      { selected: ["Postgres"] },
      { selected: ["Export", "Search"], other: "  and dark mode  " },
    ]),
    [
      { selected: ["Postgres"], preview: "docker run postgres" },
      { selected: ["Search", "Export"], other: "and dark mode" },
    ],
  );
  assert.deepEqual(
    normalizeAnswers(TWO, [
      { selected: [] },
      { selected: [], other: "Only my own words" },
    ]),
    [
      { selected: [] },
      { selected: [], other: "Only my own words" },
    ],
  );
});

test("notes attach to an answer without making it count as answered", () => {
  assert.deepEqual(normalizeAnswers(ONE, [{ selected: [], notes: "  remember this  " }]), [
    { selected: [], notes: "remember this" },
  ]);
  assert.equal(isAnswered({ selected: [], notes: "only a note" }), false);
  assert.deepEqual(
    normalizeAnswers(TWO, [
      { selected: ["SQLite"], notes: " keep it simple " },
      { selected: ["Search"], notes: " later " },
    ])[0],
    { selected: ["SQLite"], notes: "keep it simple" },
  );
});

test("a blank answer is allowed for a partial review, but a malformed one is not", () => {
  assert.deepEqual(normalizeAnswers(ONE, [{ selected: [] }]), [{ selected: [] }]);
  assert.equal(normalizeAnswers(ONE, []), undefined, "one answer per question");
  assert.equal(normalizeAnswers(ONE, null), undefined);
  assert.equal(normalizeAnswers(ONE, [null]), undefined);
  assert.equal(normalizeAnswers(ONE, [{ other: 3 }]), undefined);
  assert.equal(normalizeAnswers(ONE, [{ selected: [1] }]), undefined);
  assert.equal(normalizeAnswers(ONE, [{ selected: [], notes: 3 }]), undefined);
});

test("the UI payload may carry a global note", () => {
  assert.deepEqual(normalizeAnswerPayload(ONE, [{ selected: ["SQLite"] }]), {
    answers: [{ selected: ["SQLite"] }],
  });
  assert.deepEqual(normalizeAnswerPayload(ONE, {
    answers: [{ selected: ["SQLite"] }],
    globalNote: "  ship it  ",
  }), {
    answers: [{ selected: ["SQLite"] }],
    globalNote: "ship it",
  });
  assert.equal(normalizeAnswerPayload(ONE, { answers: [], globalNote: "x" }), undefined);
  assert.equal(normalizeAnswerPayload(ONE, { answers: [{ selected: ["SQLite"] }], globalNote: 3 }), undefined);
  assert.deepEqual(normalizeAnswerPayload(ONE, { answers: [], cancelled: true, globalNote: "later" }), {
    answers: [],
    cancelled: true,
    globalNote: "later",
  });
});

test("answers are counted and formatted for the model", () => {
  assert.equal(isAnswered({ selected: [] }), false);
  assert.equal(isAnswered({ selected: [], other: "x" }), true);
  assert.equal(answeredCount([{ selected: [] }, { selected: ["Search"] }]), 1);
  assert.equal(
    formatAnswers(ONE, [{ selected: ["SQLite"] }]),
    "The user answered:\n- Which database? → SQLite",
  );
  assert.equal(
    formatAnswers(TWO, [{ selected: [] }, { selected: ["Search"], other: 'say "hi"' }]),
    'The user answered:\n- Which database? → (not answered)\n'
      + '- Which extras? → Search; (own words) "say \\"hi\\""\n'
      + 'Unanswered: "Which database?".',
  );
  assert.equal(formatAnswers(ONE, [{ selected: [] }]), DECLINED);
  assert.match(
    formatAnswers(ONE, [{ selected: ["Postgres"], preview: "docker run postgres", notes: "use 17" }]),
    /user notes: "use 17".*selected preview: docker run postgres/s,
  );
  assert.match(
    formatAnswers(ONE, [{ selected: [] }], "Ship on Friday"),
    /global note: "Ship on Friday"/,
  );
});

test("details give each answer its kind, label, and notes", () => {
  const details = toAnswerDetails(ONE, [
    { selected: ["Postgres"], preview: "docker run postgres", notes: "use 17" },
  ]);
  assert.deepEqual(details, [{
    questionIndex: 0,
    question: "Which database?",
    kind: "option",
    answer: "Postgres",
    selected: ["Postgres"],
    notes: "use 17",
    preview: "docker run postgres",
  }]);
  assert.equal(toAnswerDetails(ONE, [{ selected: [] }])[0].kind, "blank");
  assert.equal(
    toAnswerDetails(TWO, [{ selected: ["SQLite"] }, { selected: ["Search"], other: "dark" }])[1].kind,
    "multi",
  );
});

test("an external answer is all or nothing", () => {
  const ok = normalizeExternalAnswers(TWO, {
    toolCallId: "call-1",
    answers: [
      { questionIndex: 0, optionIndexes: [1], notes: " use 17 " },
      { questionIndex: 1, optionIndexes: [0, 2], text: " and dark mode " },
    ],
    globalNote: " ship ",
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.answers, [
    { selected: ["Postgres"], notes: "use 17", preview: "docker run postgres" },
    { selected: ["Search", "Audit"], other: "and dark mode" },
  ]);
  assert.equal(ok.globalNote, "ship");

  assert.equal(normalizeExternalAnswers(TWO, { toolCallId: "x", answers: [] }).code, "invalid_answer");
  assert.equal(normalizeExternalAnswers(TWO, {
    toolCallId: "x",
    answers: [
      { questionIndex: 0, optionIndexes: [1] },
      { questionIndex: 0, optionIndexes: [0] },
    ],
  }).code, "invalid_answer", "a question answered twice");
  assert.equal(normalizeExternalAnswers(TWO, {
    toolCallId: "x",
    answers: [
      { questionIndex: 0, optionIndexes: [9] },
      { questionIndex: 1, optionIndexes: [0] },
    ],
  }).code, "invalid_answer", "out of range");
  assert.equal(normalizeExternalAnswers(ONE, {
    toolCallId: "x",
    answers: [{ questionIndex: 0, optionIndexes: [0], text: "also" }],
  }).code, "invalid_answer", "single-select takes one");
  assert.equal(normalizeExternalAnswers(ONE, {
    toolCallId: "x",
    answers: [{ questionIndex: 0, optionIndexes: [] }],
  }).code, "invalid_answer", "no option and no text");
  assert.deepEqual(
    normalizeExternalAnswers(ONE, { toolCallId: "x", cancel: true, globalNote: " later " }),
    { ok: true, answers: [], globalNote: "later", cancelled: true },
  );
});
