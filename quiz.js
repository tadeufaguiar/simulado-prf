"use strict";

const size = 20;
const get = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat("pt-BR", {dateStyle: "short", timeStyle: "short"});
const formatPercent = new Intl.NumberFormat("pt-BR", {style: "percent", maximumFractionDigits: 1});
const percent = (value, total) => formatPercent.format(value / total);
const representation = {Prefer: "return=representation"};
let questionBank = [], subjects = [], byId = new Map();
let profile = null, attempt = null, records = [];
let running = false;

function show(panel, focus) {
  for (const name of ["login", "setup", "home", "quiz", "summary"]) get(name).hidden = name !== panel;
  get(focus)?.focus();
}

function notice(message = "") {
  get("notice").textContent = message;
  get("notice").hidden = !message;
}

async function act(task, control) {
  if (running) return;
  running = true;
  if (control) control.disabled = true;
  notice();
  try {
    await task();
  } catch (error) {
    if (error.status === 401 && profile) {
      await api.signOut().catch(() => {});
      clearProfile();
      notice("Sua sessão expirou. Entre novamente para continuar.");
    } else {
      const message = error.code === "otp_expired"
        ? "O link de senha expirou ou já foi usado. Solicite um novo e-mail de acesso."
        : error.code === "invalid_credentials"
        ? "Confira o e-mail e a senha."
        : error.status && error.status >= 500
          ? "O banco está indisponível no momento. Tente novamente."
          : error.name === "TimeoutError" || error instanceof TypeError
            ? "A conexão falhou. Tente novamente."
            : error.message;
      notice(message);
    }
  } finally {
    running = false;
    if (control) control.disabled = false;
  }
}

function clearProfile() {
  profile = null;
  attempt = null;
  questionBank = [];
  byId = new Map();
  subjects = [];
  records = [];
  get("answers").replaceChildren();
  get("feedback").replaceChildren();
  get("question").textContent = "";
  get("history-rows").replaceChildren();
  get("history-meta").textContent = "";
  get("history-title").textContent = "Histórico";
  get("home-title").textContent = "Seu simulado";
  get("attempt-profile").textContent = "";
  get("summary-score").textContent = "";
  get("password").value = "";
  get("new-password").value = "";
  show("login", "login-title");
}

async function loadBank() {
  questionBank = await api.allRows("quiz_questions", {
    select: "id,category,prompt,options,correct,explanation,errors,source",
    order: "id.asc",
  });
  subjects = [...new Set(questionBank.map(question => question.category))];
  byId = new Map(questionBank.map(question => [question.id, question]));
}

async function refreshAttempts() {
  const [open, done] = await Promise.all([
    api.rows("quiz_attempts", {completed_at: "is.null", limit: 1}),
    api.allRows("quiz_attempts", {
      select: "id,completed_at,correct_count,question_ids",
      completed_at: "not.is.null", order: "completed_at.asc,id.asc",
    }),
  ]);
  attempt = open[0] ?? null;
  records = done.map(row => ({
    date: row.completed_at, correct: row.correct_count, total: size, ids: row.question_ids,
  }));
}

async function openProfile() {
  const [account] = await api.rows("quiz_profiles", {select: "display_name", limit: 1});
  if (!account) {
    await api.signOut().catch(() => {});
    clearProfile();
    throw new Error("Este e-mail ainda não foi vinculado a um perfil do quiz.");
  }
  if (api.needsPassword()) {
    show("setup", "setup-title");
    return;
  }
  profile = account.display_name;
  await Promise.all([loadBank(), refreshAttempts()]);
  renderHome();
}

function renderHome() {
  get("home-title").textContent = profile;
  get("bank-info").textContent = questionBank.length + " questões em " + subjects.length + " matérias.";
  get("start").disabled = false;
  get("start").textContent = attempt ? "Continuar tentativa" : "Iniciar tentativa";
  const seen = new Set(records.flatMap(record => record.ids)).size;
  const correct = records.reduce((sum, record) => sum + record.correct, 0);
  get("history").hidden = false;
  get("history-title").textContent = "Histórico de " + profile;
  get("history-meta").textContent = records.length
    ? percent(correct, records.length * size) + " de acertos no total · " + seen + " questões diferentes respondidas"
    : "As tentativas concluídas aparecerão aqui.";
  get("history-table").hidden = !records.length;
  get("history-rows").replaceChildren();
  for (const record of [...records].reverse()) {
    const row = document.createElement("tr");
    for (const value of [dateFormat.format(new Date(record.date)), record.correct + "/" + size, percent(record.correct, size)]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    get("history-rows").append(row);
  }
  show("home", "home-title");
}

async function start() {
  await Promise.all([loadBank(), refreshAttempts()]);
  if (!attempt) {
    if (questionBank.length < size) throw new Error("O banco precisa de pelo menos 20 questões ativas para iniciar uma tentativa.");
    const questions = drawQuestions(records).map(id => byId.get(id));
    try {
      [attempt] = await api.rows("quiz_attempts", {}, {
        method: "POST", headers: representation, body: {id: crypto.randomUUID(), questions},
      });
    } catch (error) {
      if (error.code !== "23505") throw error;
      await refreshAttempts();
      if (!attempt) throw new Error("Outra tentativa foi atualizada. Clique em iniciar novamente.");
    }
  }
  show("quiz");
  renderQuestion();
}

async function save(change) {
  const [updated] = await api.rows("quiz_attempts", {id: "eq." + attempt.id, revision: "eq." + attempt.revision}, {
    method: "PATCH", headers: representation, body: {...change, revision: attempt.revision + 1},
  });
  if (updated) {
    attempt = updated;
    return true;
  }
  await refreshAttempts();
  if (attempt) renderQuestion();
  else renderHome();
  notice("A tentativa mudou em outro dispositivo. Atualizamos a tela com os dados mais recentes.");
  return false;
}

function countCorrect(responses = attempt.responses) {
  return responses.reduce((sum, answer, index) => sum + Number(answer === attempt.questions[index].correct), 0);
}

function renderQuestion(focus = true) {
  const {cursor, questions, responses} = attempt;
  const item = questions[cursor];
  const selected = responses[cursor];
  get("attempt-profile").textContent = profile;
  get("position").textContent = "Questão " + (cursor + 1) + " de " + size;
  get("score").textContent = "Acertos: " + countCorrect();
  get("progress").value = responses.length;
  get("subject").textContent = item.category;
  get("question").textContent = item.prompt;
  get("feedback").hidden = true;
  get("feedback").replaceChildren();
  get("actions").hidden = true;
  get("answers").replaceChildren();
  item.options.forEach((label, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "option";
    button.disabled = selected !== undefined;
    const letter = document.createElement("span");
    letter.className = "letter";
    letter.textContent = String.fromCharCode(65 + index);
    const text = document.createElement("span");
    text.textContent = label;
    button.append(letter, text);
    if (selected !== undefined && (index === selected || index === item.correct)) {
      const correct = index === item.correct;
      button.classList.add(correct ? "correct" : "wrong");
      const status = document.createElement("span");
      status.className = "status";
      status.textContent = correct ? (index === selected ? "Seu acerto" : "Correta") : "Sua escolha";
      button.append(status);
    }
    button.addEventListener("click", () => act(async () => {
      if (await save({responses: [...attempt.responses, index]})) {
        renderQuestion(false);
        get("feedback").focus();
      }
    }, button));
    get("answers").append(button);
  });
  if (selected !== undefined) reveal(item, selected);
  if (focus) get("question").focus();
}

function reveal(item, selected) {
  const feedback = get("feedback");
  const correct = selected === item.correct;
  feedback.className = "feedback " + (correct ? "correct" : "wrong");
  const title = document.createElement("strong");
  title.textContent = correct ? "Você acertou!" : "Você errou.";
  feedback.append(title);
  const comments = correct ? [] : [
    item.errors?.[selected],
    "Alternativa correta: " + String.fromCharCode(65 + item.correct) + " · " + item.options[item.correct],
  ];
  for (const comment of [...comments, item.explanation, item.source].filter(Boolean)) {
    const p = document.createElement("p");
    p.textContent = comment;
    feedback.append(p);
  }
  feedback.hidden = false;
  get("actions").hidden = false;
  get("next").textContent = attempt.cursor + 1 === size ? "Ver resultado" : "Próxima questão";
}

async function next() {
  if (attempt.responses[attempt.cursor] === undefined) return;
  if (attempt.cursor + 1 < size) {
    if (await save({cursor: attempt.cursor + 1})) renderQuestion();
    return;
  }
  const correct = countCorrect();
  if (!await save({completed_at: new Date().toISOString(), correct_count: correct})) return;
  get("summary-score").textContent = profile + " acertou " + correct + " de " + size + " questões (" + percent(correct, size) + ").";
  get("summary-status").textContent = "Tentativa salva no histórico.";
  show("summary", "summary-title");
}

get("progress").max = size;
get("login-form").addEventListener("submit", event => {
  event.preventDefault();
  void act(async () => {
    const password = get("password").value;
    get("password").value = "";
    await api.signIn(get("email").value.trim(), password);
    await openProfile();
  }, get("login-button"));
});
get("setup-form").addEventListener("submit", event => {
  event.preventDefault();
  void act(async () => {
    const password = get("new-password").value;
    get("new-password").value = "";
    await api.setPassword(password);
    await openProfile();
  }, get("setup-button"));
});
get("logout").addEventListener("click", () => void act(async () => {
  try { await api.signOut(); } finally { clearProfile(); }
}, get("logout")));
get("start").addEventListener("click", () => void act(start, get("start")));
get("pause").addEventListener("click", () => void act(async () => {
  await refreshAttempts();
  renderHome();
}, get("pause")));
get("history-link").addEventListener("click", () => void act(async () => {
  await refreshAttempts();
  renderHome();
}, get("history-link")));
get("next").addEventListener("click", () => void act(next, get("next")));

const invitation = api.invitation();
if (invitation === "pending") {
  show("setup", "setup-title");
} else if (invitation === "invalid") {
  notice("O link de senha expirou ou é inválido. Solicite um novo e-mail de acesso.");
} else if (invitation === "session" || api.cached()) {
  void act(openProfile);
}
