"use strict";

const api = (() => {
  const accountKey = "simulado-prf-session-v1";
  let session = null;
  let refreshing = null;
  const origin = quizConfig.url;

  try { session = JSON.parse(sessionStorage.getItem(accountKey)); } catch {}

  function keep(value) {
    session = value;
    try {
      if (value) sessionStorage.setItem(accountKey, JSON.stringify(value));
      else sessionStorage.removeItem(accountKey);
    } catch {}
    return value;
  }

  class ApiError extends Error {
    constructor(status, body) {
      super(body?.message || body?.msg || body?.error_description || "Falha ao consultar o servidor.");
      this.status = status;
      this.code = body?.code;
    }
  }

  async function send(path, {method = "GET", body, token, headers = {}} = {}) {
    const response = await fetch(origin + path, {
      method, cache: "no-store",
      headers: {
        apikey: quizConfig.key,
        ...(token ? {Authorization: "Bearer " + token} : {}),
        ...(body === undefined ? {} : {"Content-Type": "application/json"}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const value = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw new ApiError(response.status, value);
    return value;
  }

  async function signIn(email, password) {
    const value = await send("/auth/v1/token?grant_type=password", {method: "POST", body: {email, password}});
    if (!value?.access_token || !value.refresh_token) throw new Error("O servidor não retornou uma sessão válida.");
    keep(value);
  }

  function invitation() {
    const fragment = new URLSearchParams(location.hash.slice(1));
    if (!["invite", "recovery"].includes(fragment.get("type"))) return false;
    const access_token = fragment.get("access_token");
    const refresh_token = fragment.get("refresh_token");
    const expires_at = Number(fragment.get("expires_at")) || Math.floor(Date.now() / 1000) + Number(fragment.get("expires_in"));
    history.replaceState(null, "", location.pathname + location.search);
    if (!access_token || !refresh_token || !expires_at) return false;
    keep({access_token, refresh_token, expires_at, needsPassword: true});
    return true;
  }

  async function setPassword(password) {
    await send("/auth/v1/user", {method: "PUT", body: {password}, token: await token()});
    keep({...session, needsPassword: false});
  }

  async function token() {
    if (!session) throw new ApiError(401);
    if (session.expires_at * 1000 > Date.now() + 45000) return session.access_token;
    refreshing ??= send("/auth/v1/token?grant_type=refresh_token", {
      method: "POST", body: {refresh_token: session.refresh_token},
    }).then(value => keep({...value, needsPassword: session?.needsPassword})).catch(error => {
      if ([400, 401, 403].includes(error.status)) keep(null);
      throw error;
    }).finally(() => { refreshing = null; });
    return (await refreshing).access_token;
  }

  async function signOut() {
    try {
      await send("/auth/v1/logout?scope=local", {method: "POST", token: await token()});
    } finally {
      keep(null);
    }
  }

  async function rows(table, query = {}, options = {}) {
    const encoded = new URLSearchParams(query);
    return send("/rest/v1/" + table + "?" + encoded, {...options, token: await token()});
  }

  async function allRows(table, query) {
    const records = [];
    const limit = 150;
    for (let offset = 0; ; offset += limit) {
      const batch = await rows(table, {...query, limit, offset});
      records.push(...batch);
      if (batch.length < limit) return records;
    }
  }

  return {signIn, signOut, rows, allRows, invitation, setPassword,
    cached: () => Boolean(session), needsPassword: () => Boolean(session?.needsPassword)};
})();
