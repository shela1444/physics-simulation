/* Teacher question manager: custom questions and built-in question overrides. */
(function () {
  "use strict";

  const app = document.getElementById("app");
  const toastEl = document.getElementById("toast");
  const whoEl = document.getElementById("accountName");
  const signOutEl = document.getElementById("signOutBtn");
  const previewModal = document.getElementById("previewModal");
  const previewTitle = document.getElementById("previewTitle");
  const previewBody = document.getElementById("previewBody");

  const TOPICS = [
    ["A1", "Kinematics"],
    ["A2", "Forces and momentum"],
    ["A3", "Work, energy and power"],
    ["A4", "Rigid body mechanics"],
    ["A5", "Galilean and special relativity"],
    ["B1", "Thermal energy transfers"],
    ["B2", "Greenhouse effect"],
    ["B3", "Gas laws"],
    ["B4", "Thermodynamics"],
    ["B5", "Current and circuits"],
    ["C1", "Simple harmonic motion"],
    ["C2", "Wave model"],
    ["C3", "Wave phenomena"],
    ["C4", "Standing waves and resonance"],
    ["C5", "Doppler effect"],
    ["D1", "Gravitational fields"],
    ["D2", "Electric and magnetic fields"],
    ["D3", "Motion in electromagnetic fields"],
    ["D4", "Induction"],
    ["E1", "Structure of the atom"],
    ["E2", "Quantum physics"],
    ["E3", "Radioactive decay"],
    ["E4", "Fission"],
    ["E5", "Fusion and stars"],
    ["T3", "Mathematics (units and measurement)"]
  ];
  const TOPIC_CODES = new Set(TOPICS.map(([code]) => code));
  const LEVELS = new Set(["SL", "HL", "BOTH"]);
  const STATUSES = new Set(["draft", "published", "archived"]);
  const OVERRIDE_FIELDS = ["prompt", "options", "correct_index", "marks", "mark_groups", "full_answer", "distractors", "explanation"];
  const LETTERS = ["A", "B", "C", "D"];

  const state = {
    auth: null,
    tab: "mine",
    custom: [],
    overrides: new Map(),
    staticQuestions: [],
    staticTopics: [],
    staticBankError: "",
    loadWarning: "",
    mineStatus: "active",
    bankSearch: "",
    bankTopic: "",
    bankType: "",
    bankState: "",
    bankLimit: 60,
    editing: null,
    overrideEditing: null,
    formErrors: {},
    overrideErrors: {},
    busy: false
  };

  let searchTimer = null;

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function jsq(value) {
    return esc(JSON.stringify(String(value == null ? "" : value)));
  }

  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toastEl.classList.remove("show"), 2800);
  }

  function setAccount(auth) {
    const name = auth && ((auth.profile && auth.profile.display_name) || (auth.user && auth.user.email));
    if (whoEl) {
      whoEl.textContent = name || "";
      whoEl.classList.toggle("hidden", !name);
    }
    if (signOutEl) {
      signOutEl.classList.toggle("hidden", !auth || auth.status !== "teacher");
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  }

  function snippet(value, length) {
    const text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
    const max = length || 120;
    return text.length > max ? text.slice(0, max - 1) + "…" : text;
  }

  function splitLines(value) {
    return String(value == null ? "" : value)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function clampMarks(value) {
    const marks = Math.round(Number(value));
    if (!Number.isFinite(marks)) return 1;
    return Math.min(4, Math.max(1, marks));
  }

  function normalizeGroups(value) {
    if (!Array.isArray(value)) return [];
    return value.map((group, index) => {
      if (!group || typeof group !== "object") return null;
      const mark = Number(group.mark);
      const options = Array.isArray(group.options)
        ? group.options.map((item) => String(item == null ? "" : item).trim()).filter(Boolean)
        : [];
      if (!options.length) return null;
      return { mark: Number.isFinite(mark) && mark > 0 ? mark : index + 1, options };
    }).filter(Boolean);
  }

  function normalizeOptions(value) {
    if (!Array.isArray(value) || value.length !== 4) return null;
    const options = value.map((item) => String(item == null ? "" : item).trim());
    if (options.some((item) => !item)) return null;
    if (new Set(options.map((item) => item.toLowerCase())).size !== 4) return null;
    return options;
  }

  function topicTitle(code) {
    const source = state.staticTopics.length ? state.staticTopics : TOPICS;
    const found = source.find((item) => Array.isArray(item) && item[0] === code);
    if (found) return found[1];
    const fallback = TOPICS.find((item) => item[0] === code);
    return fallback ? fallback[1] : code;
  }

  function isStaticMc(question) {
    return question && question.kind === "mc";
  }

  function statusBadge(status) {
    const value = String(status || "draft");
    return `<span class="badge ${esc(value)}">${esc(value)}</span>`;
  }

  function typeBadge(kind) {
    return kind === "mc"
      ? '<span class="badge mc">MC</span>'
      : '<span class="badge recall">Recall</span>';
  }

  function hasOverrideData(override) {
    if (!override) return false;
    return OVERRIDE_FIELDS.some((field) => override[field] != null);
  }

  function getOverride(questionId) {
    return state.overrides.get(questionId) || null;
  }

  function effectivePrompt(question, override) {
    if (override && override.prompt != null && String(override.prompt).trim()) return String(override.prompt);
    if (question.question) return String(question.question);
    if (question.reason) return String(question.reason);
    if (question.alt) return String(question.alt);
    return isStaticMc(question) ? "Image-based multiple-choice question" : "";
  }

  function showLoading() {
    setAccount(null);
    app.innerHTML = `
      <div class="hero">
        <h1>Manage questions</h1>
        <p>Loading the question bank and teacher questions…</p>
      </div>
      <div class="authcard"><p><span class="spinner"></span>One moment.</p></div>`;
  }

  function renderSetup(message) {
    setAccount(null);
    app.innerHTML = `
      <div class="hero"><h1>Manage questions</h1><p>Account setup is not complete.</p></div>
      <div class="authcard">
        <h1>Supabase setup required</h1>
        <p>${esc(message || "The browser configuration is empty.")}</p>
        <div class="auth-note">Add the Supabase URL, publishable key and school email domain to
        <code>supabase-config.js</code>, then reload this page.</div>
      </div>`;
  }

  function renderSignIn() {
    setAccount(null);
    app.innerHTML = `
      <div class="hero"><h1>Manage questions</h1><p>Teacher access only.</p></div>
      <div class="authcard">
        <h1>Teacher sign-in required</h1>
        <p>Sign in with the teacher account to create questions and manage the built-in bank.</p>
        <div class="auth-actions">
          <a class="btn primary" href="teacher.html">Teacher sign-in</a>
          <a class="btn ghost" href="practice.html">Student practice</a>
        </div>
        <div class="auth-note">Students cannot open this page or write question data.</div>
      </div>`;
  }

  function renderBlocked(auth) {
    setAccount(auth);
    const student = auth && (auth.status === "student" || auth.status === "unlinked");
    app.innerHTML = `
      <div class="hero"><h1>Manage questions</h1><p>Teacher access required.</p></div>
      <div class="authcard">
        <h1>${student ? "This account is a student" : "This account cannot manage questions"}</h1>
        <p>${esc(student
          ? "Question management is available to teachers only. Use daily practice for quizzes."
          : (auth && auth.message) || "Sign in with a teacher account to continue.")}</p>
        <div class="auth-actions">
          <a class="btn primary" href="practice.html">Go to daily practice</a>
          <a class="btn ghost" href="teacher.html">Teacher dashboard</a>
          <button class="btn ghost" type="button" onclick="tqSignOut()">Sign out</button>
        </div>
      </div>`;
  }

  function renderError(message) {
    setAccount(state.auth);
    app.innerHTML = `
      <div class="hero"><h1>Manage questions</h1><p>Could not open the page.</p></div>
      <div class="authcard">
        <h1>Account error</h1>
        <p>${esc(message || "An unexpected error occurred.")}</p>
        <div class="auth-actions">
          <button class="btn primary" type="button" onclick="tqBoot()">Try again</button>
          <a class="btn ghost" href="teacher.html">Teacher dashboard</a>
          <button class="btn ghost" type="button" onclick="tqSignOut()">Sign out</button>
        </div>
      </div>`;
  }

  async function boot() {
    if (!window.QuizAuth) {
      renderSetup("The account script did not load.");
      return;
    }
    if (!QuizAuth.configured) {
      renderSetup();
      return;
    }

    showLoading();
    let auth;
    try {
      auth = await QuizAuth.getState();
    } catch (error) {
      renderError(error && error.message);
      return;
    }

    state.auth = auth;
    setAccount(auth);

    if (auth.status === "signed_out") {
      renderSignIn();
      return;
    }
    if (auth.status !== "teacher") {
      if (auth.status === "error") renderError(auth.message);
      else renderBlocked(auth);
      return;
    }

    await loadData();
  }

  async function loadData() {
    const sb = QuizAuth.getClient();
    if (!sb) {
      renderError("The Supabase client is not available.");
      return;
    }

    state.loadWarning = "";
    const [customResult, overridesResult] = await Promise.all([
      sb.from("teacher_questions")
        .select("*")
        .eq("teacher_id", state.auth.user.id)
        .order("updated_at", { ascending: false }),
      sb.from("question_overrides")
        .select("*")
        .order("updated_at", { ascending: false })
    ]);

    if (customResult.error) {
      state.custom = [];
      state.loadWarning = "Could not load your questions: " + (customResult.error.message || "database error") +
        ". Run the teacher questions migration if it has not been applied.";
    } else {
      state.custom = Array.isArray(customResult.data) ? customResult.data : [];
    }

    if (overridesResult.error) {
      state.overrides = new Map();
      state.loadWarning = (state.loadWarning ? state.loadWarning + " " : "") +
        "Could not load built-in overrides: " + (overridesResult.error.message || "database error") + ".";
    } else {
      state.overrides = new Map((overridesResult.data || []).map((row) => [row.question_id, row]));
    }

    await loadStaticBank();
    renderManager();

    if (state.loadWarning) toast(state.loadWarning);
  }

  async function loadStaticBank() {
    try {
      const response = await fetch("practice.html", { cache: "no-store" });
      if (!response.ok) throw new Error("practice.html returned HTTP " + response.status);
      const html = await response.text();
      const marker = "const DATA = ";
      const start = html.indexOf(marker);
      if (start < 0) throw new Error("The DATA block was not found in practice.html.");
      const end = html.indexOf("\nconst THEMES", start);
      if (end < 0) throw new Error("The end of the DATA block was not found in practice.html.");
      let raw = html.slice(start + marker.length, end).trim();
      if (raw.endsWith(";")) raw = raw.slice(0, -1);
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.questions) || !Array.isArray(data.topics)) {
        throw new Error("The DATA block has an unexpected shape.");
      }
      state.staticQuestions = data.questions;
      state.staticTopics = data.topics;
      state.staticBankError = "";
    } catch (error) {
      state.staticQuestions = [];
      state.staticTopics = TOPICS.map(([code, title]) => [code, title]);
      state.staticBankError = (error && error.message) || "Could not parse the built-in question bank.";
    }
  }

  async function loadCustomOnly() {
    const sb = QuizAuth.getClient();
    if (!sb) return false;
    const { data, error } = await sb.from("teacher_questions")
      .select("*")
      .eq("teacher_id", state.auth.user.id)
      .order("updated_at", { ascending: false });
    if (error) {
      toast("Could not refresh your questions: " + (error.message || "database error"));
      return false;
    }
    state.custom = Array.isArray(data) ? data : [];
    return true;
  }

  async function loadOverridesOnly() {
    const sb = QuizAuth.getClient();
    if (!sb) return false;
    const { data, error } = await sb.from("question_overrides")
      .select("*")
      .order("updated_at", { ascending: false });
    if (error) {
      toast("Could not refresh overrides: " + (error.message || "database error"));
      return false;
    }
    state.overrides = new Map((data || []).map((row) => [row.question_id, row]));
    return true;
  }

  function renderManager() {
    if (!state.auth || state.auth.status !== "teacher") return;
    setAccount(state.auth);

    const published = state.custom.filter((row) => row.status === "published").length;
    const drafts = state.custom.filter((row) => row.status === "draft").length;
    const archived = state.custom.filter((row) => row.status === "archived").length;

    app.innerHTML = `
      <div class="dashboard-head">
        <div>
          <h1>Manage questions</h1>
          <p>Signed in as ${esc((state.auth.profile && state.auth.profile.display_name) || "teacher")}.
          Custom questions are shared with every signed-in student when published.</p>
        </div>
        <div class="head-actions">
          <button class="btn ghost" type="button" onclick="tqRefresh()">Refresh</button>
          <button class="btn primary" type="button" onclick="tqSwitchTab('create')">New question</button>
        </div>
      </div>

      ${state.loadWarning ? `<div class="form-summary">${esc(state.loadWarning)}</div>` : ""}

      <div class="stats">
        <div class="stat"><b>${state.custom.length}</b><span>My questions</span></div>
        <div class="stat"><b>${published}</b><span>Published</span></div>
        <div class="stat"><b>${drafts}</b><span>Drafts</span></div>
        <div class="stat"><b>${archived}</b><span>Archived</span></div>
      </div>

      <div class="tabs" role="tablist" aria-label="Question management sections">
        <button class="tab ${state.tab === "mine" ? "active" : ""}" type="button" onclick="tqSwitchTab('mine')">My questions</button>
        <button class="tab ${state.tab === "bank" ? "active" : ""}" type="button" onclick="tqSwitchTab('bank')">Built-in question bank</button>
        <button class="tab ${state.tab === "create" ? "active" : ""}" type="button" onclick="tqSwitchTab('create')">Create question</button>
      </div>

      <div id="tabContent">
        ${state.tab === "mine" ? renderMineTab() : state.tab === "bank" ? renderBankTab() : renderCreateTab()}
      </div>`;

    if (state.tab === "create") {
      formKindChanged();
      formMarksChanged();
      applyFormErrors();
    }
    if (state.tab === "bank" && state.overrideEditing) {
      overrideFormMarksChanged();
      applyOverrideErrors();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* My questions                                                            */
  /* ---------------------------------------------------------------------- */

  function renderMineTab() {
    return `
      <section class="panel">
        <h2>My questions</h2>
        <p class="sub">Draft, published and archived teacher-created questions. Archived rows are available in the filter.</p>
        <div class="filters" style="grid-template-columns:minmax(180px,260px)">
          <div class="field">
            <label for="mineStatus">Status</label>
            <select id="mineStatus" onchange="tqMineStatus(this.value)">
              <option value="active" ${state.mineStatus === "active" ? "selected" : ""}>Active (draft + published)</option>
              <option value="all" ${state.mineStatus === "all" ? "selected" : ""}>All statuses</option>
              <option value="draft" ${state.mineStatus === "draft" ? "selected" : ""}>Draft</option>
              <option value="published" ${state.mineStatus === "published" ? "selected" : ""}>Published</option>
              <option value="archived" ${state.mineStatus === "archived" ? "selected" : ""}>Archived</option>
            </select>
          </div>
        </div>
        <div id="mineResults">${renderMineResults()}</div>
      </section>`;
  }

  function customRowsForFilter() {
    let rows = state.custom.slice();
    if (state.mineStatus === "active") rows = rows.filter((row) => row.status !== "archived");
    else if (state.mineStatus !== "all") rows = rows.filter((row) => row.status === state.mineStatus);
    return rows;
  }

  function renderMineResults() {
    const rows = customRowsForFilter();
    if (!rows.length) {
      return `<div class="empty">No questions match this filter. Create one with the Create question tab.</div>`;
    }

    const body = rows.map((row) => {
      const status = STATUSES.has(row.status) ? row.status : "draft";
      let actions = `
        <button class="btn small ghost" type="button" onclick="tqEditCustom(${jsq(row.id)})">Edit</button>
        <button class="btn small ghost" type="button" onclick="tqPreviewCustom(${jsq(row.id)})">Preview</button>`;
      if (status === "draft") {
        actions += `<button class="btn small primary" type="button" onclick="tqCustomAction(${jsq(row.id)}, 'publish')">Publish</button>`;
      } else if (status === "published") {
        actions += `<button class="btn small ghost" type="button" onclick="tqCustomAction(${jsq(row.id)}, 'unpublish')">Unpublish</button>`;
      }
      if (status === "archived") {
        actions += `<button class="btn small ghost" type="button" onclick="tqCustomAction(${jsq(row.id)}, 'restore')">Restore</button>`;
      } else {
        actions += `<button class="btn small danger" type="button" onclick="tqCustomAction(${jsq(row.id)}, 'archive')">Archive</button>`;
      }
      return `<tr>
        <td>${typeBadge(row.kind)}</td>
        <td><span class="mono">${esc(row.topic)}</span><div class="muted">${esc(topicTitle(row.topic))}</div></td>
        <td>${esc(row.level)}</td>
        <td class="prompt-cell">${esc(snippet(row.prompt, 150))}</td>
        <td>${statusBadge(status)}</td>
        <td class="muted">${esc(formatDate(row.updated_at))}</td>
        <td><div class="actions">${actions}</div></td>
      </tr>`;
    }).join("");

    return `<div class="table-wrap"><table>
      <thead><tr><th>Type</th><th>Topic</th><th>Level</th><th>Prompt</th><th>Status</th><th>Updated</th><th>Actions</th></tr></thead>
      <tbody>${body}</tbody>
    </table></div>`;
  }

  function editCustom(id) {
    const row = state.custom.find((item) => item.id === id);
    if (!row) {
      toast("That question was not found.");
      return;
    }
    state.editing = { mode: "edit", row, draft: formFromRow(row) };
    state.formErrors = {};
    state.tab = "create";
    renderManager();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function previewCustom(id) {
    const row = state.custom.find((item) => item.id === id);
    if (!row) {
      toast("That question was not found.");
      return;
    }
    openPreview(row.prompt || "Question preview", renderCustomPreview(row));
  }

  async function customAction(id, action) {
    const row = state.custom.find((item) => item.id === id);
    if (!row) {
      toast("That question was not found.");
      return;
    }

    if (action === "publish") {
      const data = formFromRow(row);
      const errors = validateCustom(data, true);
      if (Object.keys(errors).length) {
        state.editing = { mode: "edit", row, draft: data };
        state.formErrors = errors;
        state.tab = "create";
        renderManager();
        toast("Fix the highlighted fields before publishing.");
        return;
      }
    }

    let patch = null;
    let message = "";
    if (action === "publish") {
      patch = { status: "published", published_at: row.published_at || new Date().toISOString() };
      message = "Question published.";
    } else if (action === "unpublish") {
      patch = { status: "draft", published_at: null };
      message = "Question moved back to draft.";
    } else if (action === "archive") {
      patch = { status: "archived" };
      message = "Question archived.";
    } else if (action === "restore") {
      patch = { status: "draft", published_at: null };
      message = "Question restored as a draft.";
    }
    if (!patch) return;

    const sb = QuizAuth.getClient();
    const { error } = await sb.from("teacher_questions")
      .update(patch)
      .eq("id", id)
      .eq("teacher_id", state.auth.user.id);
    if (error) {
      toast(error.message || "Could not update the question.");
      return;
    }

    await loadCustomOnly();
    renderManager();
    toast(message);
  }

  /* ---------------------------------------------------------------------- */
  /* Custom question form                                                    */
  /* ---------------------------------------------------------------------- */

  function emptyForm() {
    return {
      kind: "mc",
      topic: "A1",
      level: "BOTH",
      prompt: "",
      explanation: "",
      status: "draft",
      options: ["", "", "", ""],
      correct_index: 0,
      marks: 1,
      markTexts: ["", "", "", ""],
      fullAnswer: "",
      distractors: ""
    };
  }

  function formFromRow(row) {
    const groups = normalizeGroups(row.mark_groups);
    const markTexts = [1, 2, 3, 4].map((number) => {
      const group = groups.find((item) => Number(item.mark) === number);
      return group ? group.options.join("\n") : "";
    });
    return {
      kind: row.kind === "recall" ? "recall" : "mc",
      topic: TOPIC_CODES.has(row.topic) ? row.topic : "A1",
      level: LEVELS.has(row.level) ? row.level : "BOTH",
      prompt: row.prompt || "",
      explanation: row.explanation || "",
      status: STATUSES.has(row.status) ? row.status : "draft",
      options: Array.isArray(row.options) && row.options.length === 4
        ? row.options.map((item) => String(item == null ? "" : item))
        : ["", "", "", ""],
      correct_index: Number.isInteger(row.correct_index) && row.correct_index >= 0 && row.correct_index <= 3
        ? row.correct_index
        : 0,
      marks: clampMarks(row.marks),
      markTexts,
      fullAnswer: row.full_answer || "",
      distractors: Array.isArray(row.distractors) && row.distractors.length
        ? row.distractors.map((item) => String(item == null ? "" : item)).join("\n")
        : ""
    };
  }

  function ensureEditor() {
    if (!state.editing) {
      state.editing = { mode: "create", row: null, draft: emptyForm() };
    }
    if (!state.editing.draft) {
      state.editing.draft = state.editing.row ? formFromRow(state.editing.row) : emptyForm();
    }
    return state.editing;
  }

  function renderCreateTab() {
    const editor = ensureEditor();
    const data = editor.draft || emptyForm();
    const kind = data.kind === "recall" ? "recall" : "mc";
    const isEdit = editor.mode === "edit" && editor.row;

    return `
      <section class="panel editor">
        <h2>${isEdit ? "Edit question" : "Create question"}</h2>
        <p class="sub">${isEdit
          ? "Editing preserves this question's id. Saving a draft does not publish it."
          : "A draft only needs a type, topic and prompt. Publishing requires the complete question and mark scheme."}</p>
        <form id="customForm" onsubmit="tqSaveCustom(event)" novalidate>
          <div class="form-summary hidden" id="formSummary"></div>
          <div class="form-grid">
            <div class="field">
              <label for="fKind">Type</label>
              <select id="fKind" onchange="tqFormKindChanged()">
                <option value="mc" ${kind === "mc" ? "selected" : ""}>Multiple choice</option>
                <option value="recall" ${kind === "recall" ? "selected" : ""}>Recall</option>
              </select>
              <div class="field-error" data-error-for="kind"></div>
            </div>
            <div class="field">
              <label for="fStatus">Status</label>
              <select id="fStatus">
                <option value="draft" ${data.status === "draft" ? "selected" : ""}>Draft</option>
                <option value="published" ${data.status === "published" ? "selected" : ""}>Published</option>
              </select>
              <div class="field-error" data-error-for="status"></div>
            </div>
            <div class="field">
              <label for="fTopic">Topic</label>
              <select id="fTopic">
                ${TOPICS.map(([code, title]) => `<option value="${esc(code)}" ${data.topic === code ? "selected" : ""}>${esc(code)} — ${esc(title)}</option>`).join("")}
              </select>
              <div class="field-error" data-error-for="topic"></div>
            </div>
            <div class="field">
              <label for="fLevel">Level</label>
              <select id="fLevel">
                <option value="BOTH" ${data.level === "BOTH" ? "selected" : ""}>SL + HL</option>
                <option value="SL" ${data.level === "SL" ? "selected" : ""}>SL only</option>
                <option value="HL" ${data.level === "HL" ? "selected" : ""}>HL only</option>
              </select>
              <div class="field-error" data-error-for="level"></div>
            </div>
            <div class="field wide">
              <label for="fPrompt">Prompt</label>
              <textarea id="fPrompt" rows="3" placeholder="Enter the question prompt.">${esc(data.prompt)}</textarea>
              <div class="field-error" data-error-for="prompt"></div>
            </div>
          </div>

          <div id="mcSection" class="${kind === "mc" ? "" : "hidden"}">
            <div class="section-title">Multiple-choice options</div>
            <div class="mc-options">
              ${LETTERS.map((letter, index) => `
                <div class="mc-option">
                  <span class="letter">${letter}</span>
                  <div class="field" style="flex:1">
                    <label for="fMcOption${index}">Option ${letter}</label>
                    <input class="input" id="fMcOption${index}" value="${esc(data.options[index] || "")}" autocomplete="off">
                  </div>
                </div>`).join("")}
            </div>
            <div class="form-grid" style="margin-top:10px">
              <div class="field">
                <label for="fCorrectIndex">Correct option</label>
                <select id="fCorrectIndex">
                  ${LETTERS.map((letter, index) => `<option value="${index}" ${Number(data.correct_index) === index ? "selected" : ""}>${letter}</option>`).join("")}
                </select>
                <div class="field-error" data-error-for="correct_index"></div>
              </div>
              <div class="field">
                <div class="form-note">MC questions are worth 1 mark.</div>
              </div>
            </div>
            <div class="field-error" data-error-for="options"></div>
          </div>

          <div id="recallSection" class="${kind === "recall" ? "" : "hidden"}">
            <div class="section-title">Recall mark scheme</div>
            <div class="form-grid">
              <div class="field">
                <label for="fMarks">Marks</label>
                <select id="fMarks" onchange="tqFormMarksChanged()">
                  ${[1, 2, 3, 4].map((number) => `<option value="${number}" ${clampMarks(data.marks) === number ? "selected" : ""}>${number}</option>`).join("")}
                </select>
                <div class="field-error" data-error-for="marks"></div>
              </div>
              <div class="field">
                <div class="form-note">Enter one accepted answer per line for each mark.</div>
              </div>
            </div>
            <div id="markBlocks">
              ${[1, 2, 3, 4].map((number) => `
                <div class="mark-group ${number <= clampMarks(data.marks) ? "" : "hidden"}" id="markBlock${number}">
                  <label for="fMark${number}">Accepted answers for mark ${number}</label>
                  <textarea id="fMark${number}" rows="2" placeholder="One accepted answer per line">${esc(data.markTexts[number - 1] || "")}</textarea>
                  <div class="field-error" data-error-for="mark${number}"></div>
                </div>`).join("")}
            </div>
            <div class="field">
              <label for="fFullAnswer">Full mark-scheme answer</label>
              <textarea id="fFullAnswer" rows="3" placeholder="Full answer shown after submitting.">${esc(data.fullAnswer)}</textarea>
              <div class="field-error" data-error-for="full_answer"></div>
            </div>
            <div class="field">
              <label for="fDistractors">Optional distractors</label>
              <textarea id="fDistractors" rows="2" placeholder="One distractor per line.">${esc(data.distractors)}</textarea>
              <div class="field-error" data-error-for="distractors"></div>
            </div>
          </div>

          <div class="field" style="margin-top:14px">
            <label for="fExplanation">Explanation</label>
            <textarea id="fExplanation" rows="2" placeholder="Optional explanation shown with the answer.">${esc(data.explanation)}</textarea>
            <div class="field-error" data-error-for="explanation"></div>
          </div>

          <div class="form-actions">
            <button class="btn primary" type="submit" id="saveCustomBtn">${isEdit ? "Save changes" : "Save question"}</button>
            <button class="btn ghost" type="button" onclick="tqCancelCustom()">Cancel</button>
            <span class="hint">Draft saves tolerate incomplete MC options and mark schemes.</span>
          </div>
        </form>
      </section>`;
  }

  function readCustomForm() {
    const value = (id) => {
      const element = document.getElementById(id);
      return element ? element.value : "";
    };
    return {
      kind: value("fKind") === "recall" ? "recall" : "mc",
      topic: value("fTopic"),
      level: value("fLevel"),
      prompt: value("fPrompt").trim(),
      explanation: value("fExplanation").trim(),
      status: value("fStatus"),
      options: [0, 1, 2, 3].map((index) => value("fMcOption" + index).trim()),
      correct_index: Number(value("fCorrectIndex")),
      marks: clampMarks(value("fMarks")),
      markTexts: [1, 2, 3, 4].map((number) => value("fMark" + number)),
      fullAnswer: value("fFullAnswer").trim(),
      distractors: value("fDistractors").trim()
    };
  }

  function validateCustom(data, publishing) {
    const errors = {};
    if (!data.prompt) errors.prompt = "Enter the question prompt.";
    if (data.kind !== "mc" && data.kind !== "recall") errors.kind = "Choose a question type.";
    if (!TOPIC_CODES.has(data.topic)) errors.topic = "Choose a valid topic.";
    if (!LEVELS.has(data.level)) errors.level = "Choose SL, HL or SL + HL.";
    if (!STATUSES.has(data.status)) errors.status = "Choose a status.";

    if (publishing && data.kind === "mc") {
      const options = data.options;
      if (options.length !== 4 || options.some((item) => !item)) {
        errors.options = "Publishing an MC question needs four non-empty options.";
      } else if (new Set(options.map((item) => item.toLowerCase())).size !== 4) {
        errors.options = "The four options must be unique.";
      }
      if (!Number.isInteger(data.correct_index) || data.correct_index < 0 || data.correct_index > 3) {
        errors.correct_index = "Choose the correct option.";
      }
    }

    if (publishing && data.kind === "recall") {
      if (!Number.isInteger(data.marks) || data.marks < 1 || data.marks > 4) {
        errors.marks = "Choose between 1 and 4 marks.";
      } else {
        for (let number = 1; number <= data.marks; number += 1) {
          if (!splitLines(data.markTexts[number - 1]).length) {
            errors["mark" + number] = `Enter at least one accepted answer for mark ${number}.`;
          }
        }
      }
      if (!data.fullAnswer) errors.full_answer = "Enter the full mark-scheme answer.";
    }

    return errors;
  }

  function buildCustomPayload(data, publishing) {
    const payload = {
      teacher_id: state.auth.user.id,
      kind: data.kind,
      topic: data.topic,
      level: LEVELS.has(data.level) ? data.level : "BOTH",
      prompt: data.prompt,
      explanation: data.explanation || null,
      status: STATUSES.has(data.status) ? data.status : "draft"
    };

    if (data.kind === "mc") {
      const options = normalizeOptions(data.options);
      const hasCorrect = Number.isInteger(data.correct_index) && data.correct_index >= 0 && data.correct_index <= 3;
      payload.options = options;
      payload.correct_index = options && hasCorrect ? data.correct_index : null;
      payload.marks = 1;
      payload.mark_groups = null;
      payload.full_answer = null;
      payload.distractors = null;
    } else {
      const marks = clampMarks(data.marks);
      const groups = [];
      for (let number = 1; number <= marks; number += 1) {
        const options = splitLines(data.markTexts[number - 1]);
        if (options.length) groups.push({ mark: number, options });
      }
      const distractors = splitLines(data.distractors);
      payload.options = null;
      payload.correct_index = null;
      payload.marks = marks;
      payload.mark_groups = groups.length ? groups : null;
      payload.full_answer = data.fullAnswer || null;
      payload.distractors = distractors.length ? distractors : null;
    }

    if (publishing) {
      const existing = state.editing && state.editing.row && state.editing.row.published_at;
      payload.published_at = existing || new Date().toISOString();
    } else {
      payload.published_at = null;
    }

    return payload;
  }

  async function saveCustom(event) {
    event.preventDefault();
    if (state.busy) return;
    const editor = ensureEditor();
    const data = readCustomForm();
    editor.draft = data;
    const publishing = data.status === "published";
    const errors = validateCustom(data, publishing);
    state.formErrors = errors;

    if (Object.keys(errors).length) {
      renderManager();
      toast("Please fix the highlighted fields.");
      return;
    }

    const sb = QuizAuth.getClient();
    if (!sb) {
      state.formErrors = { form: "The Supabase client is not available." };
      renderManager();
      return;
    }

    const payload = buildCustomPayload(data, publishing);
    state.busy = true;
    const button = document.getElementById("saveCustomBtn");
    if (button) {
      button.disabled = true;
      button.textContent = "Saving…";
    }

    let error = null;
    if (editor.mode === "edit" && editor.row) {
      const result = await sb.from("teacher_questions")
        .update(payload)
        .eq("id", editor.row.id)
        .eq("teacher_id", state.auth.user.id);
      error = result.error;
    } else {
      const result = await sb.from("teacher_questions").insert(payload);
      error = result.error;
    }

    state.busy = false;
    if (error) {
      state.formErrors = { form: error.message || "Could not save the question." };
      renderManager();
      toast(error.message || "Could not save the question.");
      return;
    }

    state.editing = null;
    state.formErrors = {};
    state.tab = "mine";
    await loadCustomOnly();
    renderManager();
    toast(publishing ? "Question published." : "Question saved as a draft.");
  }

  function cancelCustom() {
    state.editing = null;
    state.formErrors = {};
    state.tab = "mine";
    renderManager();
  }

  function formKindChanged() {
    const select = document.getElementById("fKind");
    if (!select) return;
    const mc = select.value !== "recall";
    const mcSection = document.getElementById("mcSection");
    const recallSection = document.getElementById("recallSection");
    if (mcSection) mcSection.classList.toggle("hidden", !mc);
    if (recallSection) recallSection.classList.toggle("hidden", mc);
  }

  function formMarksChanged() {
    const select = document.getElementById("fMarks");
    if (!select) return;
    const marks = clampMarks(select.value);
    for (let number = 1; number <= 4; number += 1) {
      const block = document.getElementById("markBlock" + number);
      if (block) block.classList.toggle("hidden", number > marks);
    }
  }

  function applyFormErrors() {
    document.querySelectorAll("#customForm [data-error-for]").forEach((element) => {
      const key = element.getAttribute("data-error-for");
      element.textContent = state.formErrors[key] || "";
    });
    const summary = document.getElementById("formSummary");
    if (!summary) return;
    const messages = Object.keys(state.formErrors)
      .filter((key) => key !== "form" && state.formErrors[key])
      .map((key) => state.formErrors[key]);
    if (state.formErrors.form) messages.unshift(state.formErrors.form);
    if (messages.length) {
      summary.textContent = messages.join(" ");
      summary.classList.remove("hidden");
    } else {
      summary.textContent = "";
      summary.classList.add("hidden");
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Built-in bank and overrides                                             */
  /* ---------------------------------------------------------------------- */

  function renderBankTab() {
    const bankTopics = state.staticTopics.length ? state.staticTopics : TOPICS;
    return `
      <section class="panel">
        <h2>Built-in question bank</h2>
        <p class="sub">Search and override the static practice bank. Overrides never rewrite practice.html.</p>
        ${state.staticBankError ? `<div class="form-summary">Could not load the built-in bank: ${esc(state.staticBankError)}</div>` : ""}
        <div class="filters">
          <div class="field">
            <label for="bankSearch">Search</label>
            <input class="input" id="bankSearch" value="${esc(state.bankSearch)}" placeholder="ID, prompt, topic or source" oninput="tqBankSearch(this.value)">
          </div>
          <div class="field">
            <label for="bankTopic">Topic</label>
            <select id="bankTopic" onchange="tqBankTopic(this.value)">
              <option value="">All topics</option>
              ${bankTopics.map(([code, title]) => `<option value="${esc(code)}" ${state.bankTopic === code ? "selected" : ""}>${esc(code)} — ${esc(title)}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label for="bankType">Type</label>
            <select id="bankType" onchange="tqBankType(this.value)">
              <option value="">All types</option>
              <option value="mc" ${state.bankType === "mc" ? "selected" : ""}>MC</option>
              <option value="recall" ${state.bankType === "recall" ? "selected" : ""}>Recall</option>
            </select>
          </div>
          <div class="field">
            <label for="bankState">Visibility</label>
            <select id="bankState" onchange="tqBankState(this.value)">
              <option value="">All states</option>
              <option value="visible" ${state.bankState === "visible" ? "selected" : ""}>Visible</option>
              <option value="hidden" ${state.bankState === "hidden" ? "selected" : ""}>Hidden</option>
              <option value="overridden" ${state.bankState === "overridden" ? "selected" : ""}>Overridden</option>
            </select>
          </div>
          <div class="field">
            <label>&nbsp;</label>
            <button class="btn ghost" type="button" onclick="tqResetBankFilters()">Clear filters</button>
          </div>
        </div>
      </section>

      ${state.overrideEditing ? renderOverrideForm() : ""}

      <div id="bankResults">${renderBankResults()}</div>`;
  }

  function filteredStaticQuestions() {
    const term = state.bankSearch.trim().toLowerCase();
    return state.staticQuestions.filter((question) => {
      if (state.bankTopic && question.topic !== state.bankTopic) return false;
      if (state.bankType === "mc" && !isStaticMc(question)) return false;
      if (state.bankType === "recall" && isStaticMc(question)) return false;

      const override = getOverride(question.id);
      const hidden = Boolean(override && override.hidden);
      if (state.bankState === "hidden" && !hidden) return false;
      if (state.bankState === "visible" && hidden) return false;
      if (state.bankState === "overridden" && !(override && !hidden && hasOverrideData(override))) return false;

      if (term) {
        const haystack = [
          question.id,
          question.question,
          question.reason,
          question.alt,
          question.topic,
          question.topic_title,
          question.source,
          question.occurrences,
          question.type,
          override && override.prompt
        ].map((item) => String(item == null ? "" : item).toLowerCase()).join(" ");
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }

  function renderBankResults() {
    if (state.staticBankError) {
      return `<div class="panel"><div class="empty">The built-in bank could not be parsed. Teacher-created questions are still available in My questions.</div></div>`;
    }

    const filtered = filteredStaticQuestions();
    if (!filtered.length) {
      return `<div class="panel"><div class="empty">No built-in questions match these filters.</div></div>`;
    }

    const shown = filtered.slice(0, state.bankLimit);
    const rows = shown.map((question) => {
      const override = getOverride(question.id);
      const hidden = Boolean(override && override.hidden);
      const overridden = Boolean(override && !hidden && hasOverrideData(override));
      const stateHtml = hidden
        ? '<span class="badge is-hidden">Hidden</span>'
        : overridden
          ? '<span class="badge overridden">Overridden</span>'
          : '<span class="muted">Visible</span>';

      let actions = `<button class="btn small ghost" type="button" onclick="tqEditOverride(${jsq(question.id)})">Edit override</button>`;
      if (hidden) {
        actions += `<button class="btn small ghost" type="button" onclick="tqOverrideAction(${jsq(question.id)}, 'restore')">Restore visibility</button>`;
      } else {
        actions += `<button class="btn small danger" type="button" onclick="tqOverrideAction(${jsq(question.id)}, 'hide')">Hide</button>`;
      }
      if (override) {
        actions += `<button class="btn small ghost" type="button" onclick="tqOverrideAction(${jsq(question.id)}, 'reset')">Reset override</button>`;
      }

      return `<tr>
        <td><span class="mono">${esc(question.id)}</span></td>
        <td>${typeBadge(isStaticMc(question) ? "mc" : "recall")}</td>
        <td><span class="mono">${esc(question.topic)}</span><div class="muted">${esc(question.topic_title || topicTitle(question.topic))}</div></td>
        <td class="prompt-cell">${esc(snippet(effectivePrompt(question, override), 160))}</td>
        <td>${stateHtml}</td>
        <td><div class="actions">${actions}</div></td>
      </tr>`;
    }).join("");

    const pager = `<div class="pager">
      <span>Showing ${shown.length} of ${filtered.length} questions.</span>
      ${shown.length < filtered.length ? `<button class="btn ghost" type="button" onclick="tqBankMore()">Load more</button>` : ""}
    </div>`;

    return `<section class="panel">
      <div class="table-wrap"><table>
        <thead><tr><th>ID</th><th>Type</th><th>Topic</th><th>Prompt</th><th>State</th><th>Actions</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${pager}
    </section>`;
  }

  function refreshBankResults() {
    const container = document.getElementById("bankResults");
    if (container) container.innerHTML = renderBankResults();
  }

  function refreshMineResults() {
    const container = document.getElementById("mineResults");
    if (container) container.innerHTML = renderMineResults();
  }

  function overrideDraft(question, override) {
    if (isStaticMc(question)) {
      return {
        prompt: override && override.prompt != null ? String(override.prompt) : "",
        options: override && Array.isArray(override.options) && override.options.length === 4
          ? override.options.map((item) => String(item == null ? "" : item))
          : ["", "", "", ""],
        correct_index: override && Number.isInteger(override.correct_index)
          ? String(override.correct_index)
          : "",
        explanation: override && override.explanation != null ? String(override.explanation) : "",
        hidden: Boolean(override && override.hidden),
        marks: 1,
        markTexts: ["", "", "", ""],
        fullAnswer: "",
        distractors: ""
      };
    }

    const groups = normalizeGroups(
      override && Array.isArray(override.mark_groups) && override.mark_groups.length
        ? override.mark_groups
        : question.markGroups
    );
    const marks = clampMarks(
      override && override.marks != null ? override.marks : question.marks
    );
    const markTexts = [1, 2, 3, 4].map((number) => {
      const group = groups.find((item) => Number(item.mark) === number);
      return group ? group.options.join("\n") : "";
    });
    return {
      prompt: override && override.prompt != null
        ? String(override.prompt)
        : String(question.question || ""),
      options: ["", "", "", ""],
      correct_index: "",
      explanation: override && override.explanation != null
        ? String(override.explanation)
        : String(question.reason || ""),
      hidden: Boolean(override && override.hidden),
      marks,
      markTexts,
      fullAnswer: override && override.full_answer != null
        ? String(override.full_answer)
        : String(question.fullAnswer || ""),
      distractors: override && Array.isArray(override.distractors)
        ? override.distractors.map((item) => String(item == null ? "" : item)).join("\n")
        : (Array.isArray(question.distractors) ? question.distractors.join("\n") : "")
    };
  }

  function editOverride(questionId) {
    const question = state.staticQuestions.find((item) => item.id === questionId);
    if (!question) {
      toast("That built-in question was not found.");
      return;
    }
    const override = getOverride(questionId);
    state.overrideEditing = {
      question,
      override,
      draft: overrideDraft(question, override)
    };
    state.overrideErrors = {};
    state.tab = "bank";
    renderManager();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderOverrideForm() {
    const editor = state.overrideEditing;
    const question = editor.question;
    const data = editor.draft || overrideDraft(question, editor.override);
    const mc = isStaticMc(question);
    const correctValue = data.correct_index === "" ? "" : String(data.correct_index);
    const staticAnswer = question.answer || "A";

    return `
      <section class="panel editor">
        <h2>Edit built-in question ${esc(question.id)}</h2>
        <p class="sub">${esc(question.topic)} — ${esc(question.topic_title || topicTitle(question.topic))}.
        Blank fields fall back to the static question.</p>
        <form id="overrideForm" onsubmit="tqSaveOverride(event)" novalidate>
          <div class="form-summary hidden" id="overrideSummary"></div>
          <div class="form-grid">
            <div class="field wide">
              <label for="oPrompt">Prompt</label>
              <textarea id="oPrompt" rows="3" placeholder="${mc ? "Leave blank to keep the image question." : "Question prompt"}">${esc(data.prompt)}</textarea>
              <div class="field-error" data-error-for="oprompt"></div>
            </div>
          </div>

          ${mc ? `
            <div class="section-title">Replace the image with text (optional)</div>
            <p class="form-note">Fill the prompt and all four options together to render a text MC; leave both blank to keep the original image.</p>
            <div class="mc-options">
              ${LETTERS.map((letter, index) => `
                <div class="mc-option">
                  <span class="letter">${letter}</span>
                  <div class="field" style="flex:1">
                    <label for="oOption${index}">Option ${letter}</label>
                    <input class="input" id="oOption${index}" value="${esc(data.options[index] || "")}" autocomplete="off">
                  </div>
                </div>`).join("")}
            </div>
            <div class="form-grid" style="margin-top:10px">
              <div class="field">
                <label for="oCorrectIndex">Correct option</label>
                <select id="oCorrectIndex">
                  <option value="" ${correctValue === "" ? "selected" : ""}>Keep static answer (${esc(staticAnswer)})</option>
                  ${LETTERS.map((letter, index) => `<option value="${index}" ${correctValue === String(index) ? "selected" : ""}>${letter}</option>`).join("")}
                </select>
                <div class="field-error" data-error-for="ocorrect"></div>
              </div>
            </div>
            <div class="field-error" data-error-for="ooptions"></div>
          ` : `
            <div class="section-title">Recall mark scheme</div>
            <div class="form-grid">
              <div class="field">
                <label for="oMarks">Marks</label>
                <select id="oMarks" onchange="tqOverrideFormMarksChanged()">
                  ${[1, 2, 3, 4].map((number) => `<option value="${number}" ${clampMarks(data.marks) === number ? "selected" : ""}>${number}</option>`).join("")}
                </select>
                <div class="field-error" data-error-for="omarks"></div>
              </div>
              <div class="field">
                <div class="form-note">One accepted answer per line for each mark.</div>
              </div>
            </div>
            <div id="oMarkBlocks">
              ${[1, 2, 3, 4].map((number) => `
                <div class="mark-group ${number <= clampMarks(data.marks) ? "" : "hidden"}" id="oMarkBlock${number}">
                  <label for="oMark${number}">Accepted answers for mark ${number}</label>
                  <textarea id="oMark${number}" rows="2">${esc(data.markTexts[number - 1] || "")}</textarea>
                  <div class="field-error" data-error-for="omark${number}"></div>
                </div>`).join("")}
            </div>
            <div class="field">
              <label for="oFullAnswer">Full mark-scheme answer</label>
              <textarea id="oFullAnswer" rows="3">${esc(data.fullAnswer)}</textarea>
              <div class="field-error" data-error-for="ofull"></div>
            </div>
            <div class="field">
              <label for="oDistractors">Optional distractors</label>
              <textarea id="oDistractors" rows="2" placeholder="One distractor per line">${esc(data.distractors)}</textarea>
            </div>
          `}

          <div class="field" style="margin-top:14px">
            <label for="oExplanation">Explanation</label>
            <textarea id="oExplanation" rows="2" placeholder="${mc && question.reason ? "Leave blank to keep: " + esc(question.reason) : "Optional explanation"}">${esc(data.explanation)}</textarea>
            <div class="field-error" data-error-for="oexplanation"></div>
          </div>

          <label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-size:13px;font-weight:700">
            <input type="checkbox" id="oHidden" ${data.hidden ? "checked" : ""} style="width:18px;height:18px;accent-color:var(--brand)">
            Hidden from practice
          </label>

          <div class="form-actions">
            <button class="btn primary" type="submit" id="saveOverrideBtn">Save override</button>
            <button class="btn ghost" type="button" onclick="tqCancelOverride()">Cancel</button>
          </div>
        </form>
      </section>`;
  }

  function readOverrideForm() {
    const value = (id) => {
      const element = document.getElementById(id);
      return element ? element.value : "";
    };
    const checked = (id) => {
      const element = document.getElementById(id);
      return Boolean(element && element.checked);
    };
    return {
      prompt: value("oPrompt").trim(),
      options: [0, 1, 2, 3].map((index) => value("oOption" + index).trim()),
      correct_index: value("oCorrectIndex"),
      explanation: value("oExplanation").trim(),
      hidden: checked("oHidden"),
      marks: clampMarks(value("oMarks")),
      markTexts: [1, 2, 3, 4].map((number) => value("oMark" + number)),
      fullAnswer: value("oFullAnswer").trim(),
      distractors: value("oDistractors").trim()
    };
  }

  function validateOverride(data, mc) {
    const errors = {};
    if (mc) {
      const anyOptions = data.options.some((item) => item);
      if (data.prompt || anyOptions) {
        if (!data.prompt) errors.oprompt = "Enter the prompt when replacing the image.";
        if (!anyOptions) {
          errors.ooptions = "Enter all four options when replacing the image.";
        } else if (data.options.some((item) => !item)) {
          errors.ooptions = "Enter all four options.";
        } else if (new Set(data.options.map((item) => item.toLowerCase())).size !== 4) {
          errors.ooptions = "The four options must be unique.";
        }
      }
      if (data.correct_index !== "") {
        const index = Number(data.correct_index);
        if (!Number.isInteger(index) || index < 0 || index > 3) {
          errors.ocorrect = "Choose a valid correct option.";
        }
      }
    } else {
      if (!data.prompt) errors.oprompt = "Enter the question prompt.";
      if (!Number.isInteger(data.marks) || data.marks < 1 || data.marks > 4) {
        errors.omarks = "Choose between 1 and 4 marks.";
      } else {
        for (let number = 1; number <= data.marks; number += 1) {
          if (!splitLines(data.markTexts[number - 1]).length) {
            errors["omark" + number] = `Enter at least one accepted answer for mark ${number}.`;
          }
        }
      }
      if (!data.fullAnswer) errors.ofull = "Enter the full mark-scheme answer.";
    }
    return errors;
  }

  function buildOverridePayload(data, question) {
    const mc = isStaticMc(question);
    const payload = {
      question_id: question.id,
      teacher_id: state.auth.user.id,
      hidden: Boolean(data.hidden)
    };

    if (mc) {
      const anyOptions = data.options.some((item) => item);
      const replaceImage = Boolean(data.prompt) || anyOptions;
      payload.prompt = replaceImage ? data.prompt : null;
      payload.options = replaceImage ? normalizeOptions(data.options) : null;
      payload.correct_index = data.correct_index === "" ? null : Number(data.correct_index);
      payload.explanation = data.explanation || null;
      payload.marks = null;
      payload.mark_groups = null;
      payload.full_answer = null;
      payload.distractors = null;
    } else {
      const marks = clampMarks(data.marks);
      const groups = [];
      for (let number = 1; number <= marks; number += 1) {
        const options = splitLines(data.markTexts[number - 1]);
        if (options.length) groups.push({ mark: number, options });
      }
      const distractors = splitLines(data.distractors);
      payload.prompt = data.prompt || null;
      payload.options = null;
      payload.correct_index = null;
      payload.marks = marks;
      payload.mark_groups = groups.length ? groups : null;
      payload.full_answer = data.fullAnswer || null;
      payload.distractors = distractors.length ? distractors : null;
      payload.explanation = data.explanation || null;
    }

    return payload;
  }

  async function saveOverride(event) {
    event.preventDefault();
    if (state.busy) return;
    const editor = state.overrideEditing;
    if (!editor) return;
    const data = readOverrideForm();
    editor.draft = data;
    const mc = isStaticMc(editor.question);
    const errors = validateOverride(data, mc);
    state.overrideErrors = errors;

    if (Object.keys(errors).length) {
      renderManager();
      toast("Please fix the highlighted fields.");
      return;
    }

    const sb = QuizAuth.getClient();
    if (!sb) {
      state.overrideErrors = { form: "The Supabase client is not available." };
      renderManager();
      return;
    }

    const payload = buildOverridePayload(data, editor.question);
    state.busy = true;
    const button = document.getElementById("saveOverrideBtn");
    if (button) {
      button.disabled = true;
      button.textContent = "Saving…";
    }

    const { error } = await sb.from("question_overrides")
      .upsert(payload, { onConflict: "question_id" });

    state.busy = false;
    if (error) {
      state.overrideErrors = { form: error.message || "Could not save the override." };
      renderManager();
      toast(error.message || "Could not save the override.");
      return;
    }

    state.overrideEditing = null;
    state.overrideErrors = {};
    await loadOverridesOnly();
    renderManager();
    toast("Override saved.");
  }

  function cancelOverride() {
    state.overrideEditing = null;
    state.overrideErrors = {};
    state.tab = "bank";
    renderManager();
  }

  function overrideFormMarksChanged() {
    const select = document.getElementById("oMarks");
    if (!select) return;
    const marks = clampMarks(select.value);
    for (let number = 1; number <= 4; number += 1) {
      const block = document.getElementById("oMarkBlock" + number);
      if (block) block.classList.toggle("hidden", number > marks);
    }
  }

  function applyOverrideErrors() {
    document.querySelectorAll("#overrideForm [data-error-for]").forEach((element) => {
      const key = element.getAttribute("data-error-for");
      element.textContent = state.overrideErrors[key] || "";
    });
    const summary = document.getElementById("overrideSummary");
    if (!summary) return;
    const messages = Object.keys(state.overrideErrors)
      .filter((key) => key !== "form" && state.overrideErrors[key])
      .map((key) => state.overrideErrors[key]);
    if (state.overrideErrors.form) messages.unshift(state.overrideErrors.form);
    if (messages.length) {
      summary.textContent = messages.join(" ");
      summary.classList.remove("hidden");
    } else {
      summary.textContent = "";
      summary.classList.add("hidden");
    }
  }

  async function overrideAction(questionId, action) {
    const question = state.staticQuestions.find((item) => item.id === questionId);
    if (!question) {
      toast("That built-in question was not found.");
      return;
    }
    const override = getOverride(questionId);
    const sb = QuizAuth.getClient();
    if (!sb) {
      toast("The Supabase client is not available.");
      return;
    }

    let error = null;
    if (action === "hide") {
      const result = await sb.from("question_overrides").upsert({
        question_id: questionId,
        teacher_id: state.auth.user.id,
        hidden: true
      }, { onConflict: "question_id" });
      error = result.error;
    } else if (action === "restore") {
      if (!override) return;
      if (hasOverrideData(override)) {
        const result = await sb.from("question_overrides")
          .update({ hidden: false, teacher_id: state.auth.user.id })
          .eq("question_id", questionId);
        error = result.error;
      } else {
        const result = await sb.from("question_overrides")
          .delete()
          .eq("question_id", questionId);
        error = result.error;
      }
    } else if (action === "reset") {
      const result = await sb.from("question_overrides")
        .delete()
        .eq("question_id", questionId);
      error = result.error;
    }

    if (error) {
      toast(error.message || "Could not update the override.");
      return;
    }

    await loadOverridesOnly();
    renderManager();
    if (action === "hide") toast("Question hidden from practice.");
    else if (action === "restore") toast("Question visibility restored.");
    else if (action === "reset") toast("Override reset.");
  }

  /* ---------------------------------------------------------------------- */
  /* Preview                                                                 */
  /* ---------------------------------------------------------------------- */

  function renderCustomPreview(row) {
    const kind = row.kind === "mc" ? "mc" : "recall";
    const meta = `<div class="preview-meta">
      ${typeBadge(kind)}
      ${statusBadge(row.status)}
      <span class="badge">${esc(row.topic)} — ${esc(topicTitle(row.topic))}</span>
      <span class="badge">${esc(row.level)}</span>
    </div>`;
    const prompt = `<p class="preview-question">${esc(row.prompt || "")}</p>`;

    if (kind === "mc") {
      const options = Array.isArray(row.options) ? row.options : [];
      const correct = Number.isInteger(row.correct_index) ? row.correct_index : -1;
      const optionHtml = options.map((option, index) => {
        const letter = LETTERS[index] || "?";
        return `<li class="${index === correct ? "correct" : ""}"><b>${letter}</b> ${esc(option)}</li>`;
      }).join("");
      return `${meta}${prompt}<ul class="preview-options">${optionHtml}</ul>
        <div class="preview-answer"><b>Correct option</b>${esc(LETTERS[correct] || "—")}</div>
        ${row.explanation ? `<div class="preview-answer"><b>Explanation</b>${esc(row.explanation)}</div>` : ""}`;
    }

    const groups = normalizeGroups(row.mark_groups);
    const groupHtml = groups.map((group) => `<div class="preview-answer"><b>Mark ${esc(group.mark)}</b>${group.options.map(esc).join("<br>")}</div>`).join("");
    const distractors = Array.isArray(row.distractors) ? row.distractors : [];
    return `${meta}${prompt}
      <div class="preview-answer"><b>Marks</b>${esc(row.marks || "")}</div>
      ${groupHtml}
      ${row.full_answer ? `<div class="preview-answer"><b>Full answer</b>${esc(row.full_answer)}</div>` : ""}
      ${distractors.length ? `<div class="preview-answer"><b>Distractors</b>${distractors.map(esc).join("<br>")}</div>` : ""}
      ${row.explanation ? `<div class="preview-answer"><b>Explanation</b>${esc(row.explanation)}</div>` : ""}`;
  }

  function openPreview(title, html) {
    if (!previewModal || !previewBody) return;
    if (previewTitle) previewTitle.textContent = title;
    previewBody.innerHTML = html;
    previewModal.classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closePreview() {
    if (!previewModal || !previewBody) return;
    previewModal.classList.add("hidden");
    previewBody.innerHTML = "";
    document.body.style.overflow = "";
  }

  function previewBackdrop(event) {
    if (event && event.target === previewModal) closePreview();
  }

  /* ---------------------------------------------------------------------- */
  /* Global controls                                                         */
  /* ---------------------------------------------------------------------- */

  function switchTab(tab) {
    if (tab !== "mine" && tab !== "bank" && tab !== "create") return;
    state.tab = tab;
    if (tab === "create" && !state.editing) {
      state.editing = { mode: "create", row: null, draft: emptyForm() };
    }
    renderManager();
  }

  function mineStatus(value) {
    state.mineStatus = ["active", "all", "draft", "published", "archived"].includes(value) ? value : "active";
    refreshMineResults();
  }

  function bankSearch(value) {
    state.bankSearch = String(value || "");
    state.bankLimit = 60;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(refreshBankResults, 120);
  }

  function bankTopic(value) {
    state.bankTopic = String(value || "");
    state.bankLimit = 60;
    refreshBankResults();
  }

  function bankType(value) {
    state.bankType = ["mc", "recall"].includes(value) ? value : "";
    state.bankLimit = 60;
    refreshBankResults();
  }

  function bankState(value) {
    state.bankState = ["visible", "hidden", "overridden"].includes(value) ? value : "";
    state.bankLimit = 60;
    refreshBankResults();
  }

  function bankMore() {
    state.bankLimit += 60;
    refreshBankResults();
  }

  function resetBankFilters() {
    state.bankSearch = "";
    state.bankTopic = "";
    state.bankType = "";
    state.bankState = "";
    state.bankLimit = 60;
    renderManager();
  }

  async function refresh() {
    if (!state.auth || state.auth.status !== "teacher") {
      await boot();
      return;
    }
    await loadData();
    toast("Questions refreshed.");
  }

  async function signOut() {
    try {
      await QuizAuth.signOut();
    } catch (error) {
      toast((error && error.message) || "Could not sign out.");
      return;
    }
    await boot();
  }

  window.tqBoot = boot;
  window.tqSignOut = signOut;
  window.tqRefresh = refresh;
  window.tqSwitchTab = switchTab;
  window.tqMineStatus = mineStatus;
  window.tqEditCustom = editCustom;
  window.tqPreviewCustom = previewCustom;
  window.tqCustomAction = customAction;
  window.tqSaveCustom = saveCustom;
  window.tqCancelCustom = cancelCustom;
  window.tqFormKindChanged = formKindChanged;
  window.tqFormMarksChanged = formMarksChanged;
  window.tqBankSearch = bankSearch;
  window.tqBankTopic = bankTopic;
  window.tqBankType = bankType;
  window.tqBankState = bankState;
  window.tqBankMore = bankMore;
  window.tqResetBankFilters = resetBankFilters;
  window.tqEditOverride = editOverride;
  window.tqSaveOverride = saveOverride;
  window.tqCancelOverride = cancelOverride;
  window.tqOverrideFormMarksChanged = overrideFormMarksChanged;
  window.tqOverrideAction = overrideAction;
  window.tqClosePreview = closePreview;
  window.tqPreviewBackdrop = previewBackdrop;
  window.tqPreviewCustom = previewCustom;

  boot();
})();
