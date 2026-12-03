/* Teacher-only student Error Book records page. */
(function () {
  "use strict";

  const app = document.getElementById("app");
  const toastEl = document.getElementById("toast");
  const whoEl = document.getElementById("accountName");
  const signOutEl = document.getElementById("signOutBtn");

  const state = {
    auth: null,
    student: null,
    classroom: null,
    records: [],
    filters: {
      status: "all",
      topic: "all",
      search: ""
    }
  };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[ch]));
  }

  function toast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toastEl.classList.remove("show"), 2400);
  }

  function setAccount(auth) {
    const name = auth && auth.profile && auth.profile.display_name;
    if (whoEl) {
      whoEl.textContent = name || "";
      whoEl.classList.toggle("hidden", !name);
    }
    if (signOutEl) {
      signOutEl.classList.toggle("hidden", !auth || auth.status !== "teacher");
    }
  }

  function timeValue(value) {
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? 0 : time;
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  }

  function formatCount(value) {
    const count = Number(value);
    return Number.isFinite(count) ? String(count) : "0";
  }

  function isUuid(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ""));
  }

  function readStudentId() {
    try {
      const params = new URLSearchParams(window.location.search);
      return String(params.get("student") || "").trim();
    } catch (_) {
      return "";
    }
  }

  function topicKey(record) {
    return `${record.topic == null ? "" : record.topic}|${record.topic_title == null ? "" : record.topic_title}`;
  }

  function topicLabel(record) {
    const code = record.topic == null ? "" : String(record.topic).trim();
    const title = record.topic_title == null ? "" : String(record.topic_title).trim();
    if (code && title) return `${code} — ${title}`;
    return code || title || "Unspecified topic";
  }

  function uniqueTopics() {
    const seen = new Set();
    const list = [];
    for (const record of state.records) {
      const key = topicKey(record);
      if (seen.has(key)) continue;
      seen.add(key);
      const code = record.topic == null ? "" : String(record.topic).trim();
      const title = record.topic_title == null ? "" : String(record.topic_title).trim();
      list.push({ key, label: topicLabel(record), sort: code || title });
    }
    return list.sort((a, b) => a.sort.localeCompare(b.sort) || a.label.localeCompare(b.label));
  }

  function summarize(records) {
    let active = 0;
    let mastered = 0;
    let lastActivity = "";
    let lastActivityStamp = 0;

    for (const record of records) {
      if (record.mastered) mastered += 1; else active += 1;
      const stamp = timeValue(record.last_logged_at);
      if (stamp > lastActivityStamp) {
        lastActivityStamp = stamp;
        lastActivity = record.last_logged_at;
      }
    }

    const total = records.length;
    return {
      total,
      active,
      mastered,
      masteryRate: total ? `${Math.round((mastered / total) * 100)}%` : "—",
      lastActivity
    };
  }

  function renderLoading() {
    setAccount(null);
    app.innerHTML = `
      <div class="hero"><h1>Student records</h1><p>Loading student details and Error Book records…</p></div>
      <div class="card authcard"><p>One moment.</p></div>`;
  }

  function renderSetup(message) {
    setAccount(null);
    app.innerHTML = `
      <div class="hero"><h1>Student records</h1><p>Account setup is not complete.</p></div>
      <div class="card authcard">
        <h1>Supabase setup required</h1>
        <p>${esc(message || "The browser configuration is empty.")}</p>
        <div class="auth-note">Add the Supabase project URL, publishable key and student email domain to <code>supabase-config.js</code>, then reload this page.</div>
        <div class="auth-actions"><a class="btn primary" href="teacher.html">Teacher dashboard</a></div>
      </div>`;
  }

  function renderSignIn() {
    setAccount(null);
    app.innerHTML = `
      <div class="hero"><h1>Student records</h1><p>This page is available to signed-in teachers only.</p></div>
      <div class="card authcard">
        <h1>Teacher sign-in required</h1>
        <p>Sign in on the teacher dashboard to view student Error Book records.</p>
        <div class="auth-actions">
          <a class="btn primary" href="teacher.html">Teacher sign-in</a>
          <a class="btn ghost" href="index.html">Home</a>
        </div>
        <div class="auth-note">Students should use <a href="practice.html">daily practice</a>.</div>
      </div>`;
  }

  function renderNotTeacher(auth) {
    setAccount(auth);
    app.innerHTML = `
      <div class="hero"><h1>Student records</h1><p>This page is available to teachers only.</p></div>
      <div class="card authcard">
        <h1>Teacher access required</h1>
        <p>This account does not have teacher access to student records.</p>
        <div class="auth-actions">
          <a class="btn primary" href="practice.html">Go to daily practice</a>
          <a class="btn ghost" href="index.html">Home</a>
          <button class="btn ghost" onclick="signOutTeacher()">Sign out</button>
        </div>
      </div>`;
  }

  function renderMissing(message) {
    setAccount(state.auth);
    app.innerHTML = `
      <div class="hero"><h1>Student not found or not available</h1><p>${esc(message)}</p></div>
      <div class="card">
        <div class="empty">The requested student record could not be opened. The link may be incorrect, or this account may not have access to that class.</div>
        <div class="auth-actions">
          <a class="btn primary" href="teacher.html">Back to teacher dashboard</a>
          <a class="btn ghost" href="index.html">Home</a>
        </div>
      </div>`;
  }

  function renderRecordsError() {
    setAccount(state.auth);
    const name = state.student && state.student.display_name ? state.student.display_name : "Student";
    const className = state.classroom && state.classroom.name ? state.classroom.name : "Class";
    const username = state.student && state.student.username ? state.student.username : "";
    app.innerHTML = `
      <div class="hero"><h1>${esc(name)}</h1><p>${esc(className)}${username ? ` · ${esc(username)}` : ""}</p></div>
      <div class="errorbox">Could not load records for this student. Please try again.</div>
      <div class="auth-actions">
        <button class="btn primary" onclick="bootStudentRecords()">Try again</button>
        <a class="btn ghost" href="teacher.html">Back to teacher dashboard</a>
      </div>`;
  }

  function filteredRecords() {
    return state.records.filter((record) => {
      if (state.filters.status === "active" && record.mastered) return false;
      if (state.filters.status === "mastered" && !record.mastered) return false;
      if (state.filters.topic !== "all" && topicKey(record) !== state.filters.topic) return false;

      const search = state.filters.search.trim().toLowerCase();
      if (search) {
        const haystack = `${record.mc_id == null ? "" : record.mc_id} ${record.source == null ? "" : record.source}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });
  }

  function renderTable() {
    const body = document.getElementById("recordBody");
    const countEl = document.getElementById("recordCount");
    if (!body) return;

    const rows = filteredRecords();
    if (countEl) {
      countEl.textContent = `${rows.length} record${rows.length === 1 ? "" : "s"} shown`;
    }

    if (!state.records.length) {
      body.innerHTML = `<tr><td colspan="7"><div class="empty">This student has no Error Book records yet.</div></td></tr>`;
      return;
    }

    if (!rows.length) {
      body.innerHTML = `<tr><td colspan="7"><div class="empty">No records match these filters.</div></td></tr>`;
      return;
    }

    body.innerHTML = rows.map((record) => {
      const mastered = Boolean(record.mastered);
      const practice = Number(record.practice_correct);
      const practiceScore = Number.isFinite(practice) ? `${practice} / 2` : "—";
      return `<tr>
        <td>
          <div class="topic-code">${esc(record.topic || "—")}</div>
          ${record.topic_title ? `<div class="topic-title">${esc(record.topic_title)}</div>` : ""}
        </td>
        <td>${esc(record.mc_id || "—")}</td>
        <td>${esc(record.source || "—")}</td>
        <td>${esc(formatCount(record.times_logged))}</td>
        <td>${esc(practiceScore)}</td>
        <td><span class="pill ${mastered ? "mastered" : "active"}">${mastered ? "Mastered" : "Active"}</span></td>
        <td>${record.last_logged_at ? esc(formatDate(record.last_logged_at)) : "—"}</td>
      </tr>`;
    }).join("");
  }

  function renderPage() {
    setAccount(state.auth);
    const summary = summarize(state.records);
    const topics = uniqueTopics();
    const topicOptions = topics.map((topic) =>
      `<option value="${esc(topic.key)}" ${topic.key === state.filters.topic ? "selected" : ""}>${esc(topic.label)}</option>`
    ).join("");
    const studentName = state.student.display_name || "Student";
    const className = state.classroom.name || "Class";
    const username = state.student.username || "";

    app.innerHTML = `
      <div class="dashboard-head">
        <div>
          <h1>${esc(studentName)}</h1>
          <p>${esc(className)}${username ? ` · ${esc(username)}` : ""}</p>
          <div class="record-links">
            <a class="btn ghost" href="teacher.html">Teacher dashboard</a>
            <a class="btn ghost" href="index.html">Home</a>
            <a class="btn ghost" href="practice.html">Daily practice</a>
            <a class="btn ghost" href="history.html">Quiz history</a>
            <button class="btn ghost" onclick="signOutTeacher()">Sign out</button>
          </div>
        </div>
        <button class="btn ghost" onclick="bootStudentRecords()">Refresh</button>
      </div>

      <div class="stats summary-stats">
        <div class="stat"><b>${summary.total}</b><span>Total</span></div>
        <div class="stat"><b>${summary.active}</b><span>Active</span></div>
        <div class="stat"><b>${summary.mastered}</b><span>Mastered</span></div>
        <div class="stat"><b>${summary.masteryRate}</b><span>Mastery rate</span></div>
        <div class="stat"><b class="date">${summary.lastActivity ? esc(formatDate(summary.lastActivity)) : "—"}</b><span>Last activity</span></div>
      </div>

      <section class="panel">
        <h2>Error Book records</h2>
        <p class="sub">Only this student's records are shown. Summary cards use all records, not the filtered rows.</p>
        <div class="filters">
          <div class="field">
            <label for="statusFilter">Status</label>
            <select class="input" id="statusFilter" onchange="setStatusFilter(this.value)">
              <option value="all" ${state.filters.status === "all" ? "selected" : ""}>All</option>
              <option value="active" ${state.filters.status === "active" ? "selected" : ""}>Active</option>
              <option value="mastered" ${state.filters.status === "mastered" ? "selected" : ""}>Mastered</option>
            </select>
          </div>
          <div class="field">
            <label for="topicFilter">Topic</label>
            <select class="input" id="topicFilter" onchange="setTopicFilter(this.value)">
              <option value="all">All topics</option>${topicOptions}
            </select>
          </div>
          <div class="field">
            <label for="searchFilter">Search</label>
            <input class="input" id="searchFilter" type="search" placeholder="MC ID or source" value="${esc(state.filters.search)}" oninput="setSearchFilter(this.value)">
          </div>
        </div>
        <div class="save-status" id="recordCount"></div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Topic</th>
                <th>MC ID</th>
                <th>Source</th>
                <th>Times logged</th>
                <th>Practice score</th>
                <th>Status</th>
                <th>Last logged</th>
              </tr>
            </thead>
            <tbody id="recordBody"></tbody>
          </table>
        </div>
      </section>`;

    renderTable();
  }

  async function loadStudent(studentId) {
    const sb = QuizAuth.getClient();
    if (!sb || !state.auth || state.auth.status !== "teacher") {
      renderSignIn();
      return;
    }

    const { data: student, error: studentError } = await sb.from("roster_students")
      .select("id, display_name, username, class_id, auth_user_id")
      .eq("id", studentId)
      .maybeSingle();

    if (studentError || !student) {
      renderMissing("This student could not be found in a class you own.");
      return;
    }
    state.student = student;

    const { data: classroom, error: classError } = await sb.from("classes")
      .select("id, name")
      .eq("id", student.class_id)
      .maybeSingle();

    if (classError || !classroom) {
      renderMissing("The class for this student is not available.");
      return;
    }
    state.classroom = classroom;

    const { data: records, error: recordsError } = await sb.from("error_records")
      .select("id, mc_id, year, month, tz, level, q_number, source, topic, topic_title, times_logged, practice_correct, mastered, added_at, last_logged_at")
      .eq("roster_student_id", student.id)
      .order("last_logged_at", { ascending: false })
      .limit(5000);

    if (recordsError) {
      renderRecordsError();
      return;
    }

    state.records = (records || []).slice().sort((a, b) => timeValue(b.last_logged_at) - timeValue(a.last_logged_at));
    state.filters = { status: "all", topic: "all", search: "" };
    renderPage();
  }

  async function bootStudentRecords() {
    if (!window.QuizAuth) {
      renderSetup("The account script did not load.");
      return;
    }
    if (!QuizAuth.configured) {
      renderSetup();
      return;
    }

    renderLoading();
    const auth = await QuizAuth.getState();
    state.auth = auth;

    if (auth.status === "signed_out") {
      renderSignIn();
      return;
    }
    if (auth.status !== "teacher") {
      if (auth.status === "student" || auth.status === "unlinked") {
        renderNotTeacher(auth);
      } else {
        renderSignIn();
      }
      return;
    }

    setAccount(auth);
    const studentId = readStudentId();
    if (!studentId) {
      renderMissing("No student was specified in this link.");
      return;
    }
    if (!isUuid(studentId)) {
      renderMissing("The student link is not valid.");
      return;
    }

    await loadStudent(studentId);
  }

  function setStatusFilter(value) {
    state.filters.status = ["all", "active", "mastered"].includes(value) ? value : "all";
    renderTable();
  }

  function setTopicFilter(value) {
    const exists = value === "all" || uniqueTopics().some((topic) => topic.key === value);
    state.filters.topic = exists ? value : "all";
    renderTable();
  }

  function setSearchFilter(value) {
    state.filters.search = String(value || "");
    renderTable();
  }

  async function signOutTeacher() {
    try {
      await QuizAuth.signOut();
    } catch (error) {
      toast(error.message || "Could not sign out.");
    }
    window.location.href = "teacher.html";
  }

  window.bootStudentRecords = bootStudentRecords;
  window.signOutTeacher = signOutTeacher;
  window.setStatusFilter = setStatusFilter;
  window.setTopicFilter = setTopicFilter;
  window.setSearchFilter = setSearchFilter;

  bootStudentRecords();
})();
